import { describe, expect, it } from "vitest";
import { databaseFailureEvents } from "../../../tests/fixtures/database-failure.js";
import {
  cascadingDeadlockEvents,
  externalTimeoutEvents,
  frontendFailureEvents,
  validationFailureEvents,
} from "../../../tests/fixtures/failure-scenarios.js";
import { analyzeCorrelatedFailures, analyzeFailure, correlateEvents } from "./index.js";

describe("failure graph analysis", () => {
  it("identifies the database constraint as root cause and labels consequences", () => {
    const result = analyzeFailure(databaseFailureEvents);
    expect(result.rootCause.primaryRootCause).toBe("evt_database");
    expect(result.rootCause.confidence).toBeGreaterThan(0.8);
    expect(result.classification.category).toBe("Database.Constraint");
    expect(result.graph.nodes.find((node) => node.id === "evt_database")?.failureRole).toBe(
      "root_cause",
    );
    expect(result.graph.nodes.find((node) => node.id === "evt_ui_error")?.failureRole).toBe(
      "symptom",
    );
  });

  it("keeps correlation confidence separate from causal confidence", () => {
    const result = analyzeFailure(databaseFailureEvents);
    const parentEdge = result.graph.edges.find((edge) =>
      edge.evidence.some((item) => item.includes("parent span")),
    );
    expect(parentEdge?.correlationConfidence).toBeGreaterThan(0.9);
    expect(parentEdge?.causalConfidence).toBeLessThanOrEqual(
      parentEdge?.correlationConfidence ?? 0,
    );
  });

  it("does not correlate unrelated events based only on nearby timestamps", () => {
    const unrelated = databaseFailureEvents.map((event, index) =>
      index === 7
        ? {
            ...event,
            traceId: "99999999999999999999999999999999",
            requestId: undefined,
            sessionId: undefined,
            links: undefined,
          }
        : event,
    );
    const result = analyzeFailure(unrelated);
    expect(result.graph.edges.some((edge) => edge.target === "evt_ui_error")).toBe(false);
  });

  it("partitions raw events by strong correlation evidence", () => {
    const unrelated = {
      ...databaseFailureEvents[0]!,
      eventId: "evt_other_trace",
      traceId: "99999999999999999999999999999999",
      spanId: "9999999999999999",
      requestId: undefined,
      sessionId: "session-a",
    };

    const groups = correlateEvents([...databaseFailureEvents, unrelated]);

    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.map((event) => event.eventId))).toContainEqual([
      "evt_other_trace",
    ]);
  });

  it("analyzes independent traces as separate failure graphs", () => {
    const results = analyzeCorrelatedFailures([...databaseFailureEvents, ...frontendFailureEvents]);

    expect(results).toHaveLength(2);
    expect(results.map((result) => result.analysis.rootCause.primaryRootCause)).toEqual([
      "evt_database",
      "frontend-typeerror",
    ]);
  });

  it("links an HTTP response to its request using request context when spans are absent", () => {
    const events = [
      {
        ...databaseFailureEvents[1]!,
        traceId: undefined,
        spanId: undefined,
        parentSpanId: undefined,
      },
      {
        ...databaseFailureEvents[5]!,
        traceId: undefined,
        spanId: undefined,
        parentSpanId: undefined,
        links: undefined,
      },
    ];

    const result = analyzeFailure(events);
    const edge = result.graph.edges.find(
      (candidate) =>
        candidate.source === "evt_http_request" && candidate.target === "evt_http_response",
    );

    expect(edge).toMatchObject({
      relation: "returned",
      provenance: "request_context",
      correlationConfidence: 0.95,
    });
    expect(edge?.causalConfidence).toBeLessThan(edge?.correlationConfidence ?? 0);
  });

  it.each([
    ["frontend", frontendFailureEvents, "frontend-typeerror", "Null/Undefined"],
    ["external dependency", externalTimeoutEvents, "payment-timeout", "Timeout"],
    ["backend validation", validationFailureEvents, "users-validation", "Validation"],
    ["cascading service", cascadingDeadlockEvents, "inventory-deadlock", "Database.Transaction"],
  ])("identifies the expected %s root cause", (_name, events, rootId, category) => {
    const result = analyzeFailure(events);

    expect(result.rootCause.primaryRootCause).toBe(rootId);
    expect(result.classification.category).toBe(category);
    expect(result.rootCause.evidence).not.toHaveLength(0);
  });

  it("creates stable fingerprints when dynamic values change", () => {
    const withStack = (id: string, address: string) =>
      databaseFailureEvents.map((event) =>
        event.eventId === "evt_database"
          ? {
              ...event,
              error: {
                ...event.error,
                stack: `PostgresError: duplicate key ${id}\n at insert (repository.ts:61:${address})`,
              },
            }
          : event,
      );

    expect(analyzeFailure(withStack("123456", "0xabcdef")).fingerprint).toBe(
      analyzeFailure(withStack("987654", "0x123abc")).fingerprint,
    );
  });
});
