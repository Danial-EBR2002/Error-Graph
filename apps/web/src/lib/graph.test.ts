import { describe, expect, it } from "vitest";
import type { ErrorGraph, RootCauseResult } from "@error-graph/shared";
import { LAYER_ORDER, X_GAP, Y_GAP, computeLevels, serviceHue, toFlowGraph } from "./graph";

const graph: ErrorGraph = {
  nodes: [
    {
      id: "db",
      type: "database_query",
      service: "users-api",
      layer: "database",
      timestamp: "2025-01-01T12:00:00.200Z",
      status: "failed",
      failureRole: "root_cause",
      metadata: { error: { code: "23505", message: "duplicate key" }, source: { file: "repo.ts" } },
    },
    {
      id: "exc",
      type: "exception",
      service: "users-api",
      layer: "backend",
      timestamp: "2025-01-01T12:00:00.210Z",
      status: "failed",
      failureRole: "propagation",
      metadata: { error: { type: "DatabaseError" } },
    },
  ],
  edges: [
    {
      id: "edge_1",
      source: "db",
      target: "exc",
      relation: "caused",
      correlationConfidence: 1,
      causalConfidence: 0.98,
      evidence: ["explicit link"],
      provenance: "explicit",
    },
  ],
};

const rootCause: RootCauseResult = {
  primaryRootCause: "db",
  confidence: 0.9,
  evidence: ["earliest failed event"],
  alternatives: [],
};

describe("toFlowGraph", () => {
  it("places nodes into layer lanes and causal columns", () => {
    const { nodes } = toFlowGraph(graph, rootCause);
    const db = nodes.find((node) => node.id === "db");
    const exc = nodes.find((node) => node.id === "exc");
    expect(db).toBeDefined();
    expect(exc).toBeDefined();
    expect(db?.position.x).toBe(0);
    expect(db?.position.y).toBe(LAYER_ORDER.indexOf("database") * Y_GAP);
    expect(exc?.position.x).toBe(X_GAP);
    expect(exc?.position.y).toBe(LAYER_ORDER.indexOf("backend") * Y_GAP);
  });

  it("marks every node with the incident type and carries role/service metadata", () => {
    const { nodes } = toFlowGraph(graph, rootCause);
    const db = nodes.find((node) => node.id === "db");
    expect(db?.type).toBe("incident");
    expect(db?.data.failureRole).toBe("root_cause");
    expect(db?.data.service).toBe("users-api");
    expect(db?.data.layer).toBe("database");
    expect(db?.data.rootCauseProbability).toBe(0.9);
  });

  it("maps edges with relation labels and animates strong causal links", () => {
    const { edges } = toFlowGraph(graph, rootCause);
    expect(edges).toHaveLength(1);
    expect(edges[0]?.label).toBe("caused");
    expect(edges[0]?.animated).toBe(true);
    expect(edges[0]?.data?.causalConfidence).toBe(0.98);
  });
});

describe("computeLevels", () => {
  it("assigns level 0 to causal roots and increments downstream", () => {
    const levels = computeLevels(graph);
    expect(levels.get("db")).toBe(0);
    expect(levels.get("exc")).toBe(1);
  });
});

describe("serviceHue", () => {
  it("is deterministic and in the 0..360 range", () => {
    expect(serviceHue("users-api")).toBe(serviceHue("users-api"));
    expect(serviceHue("users-api")).toBeGreaterThanOrEqual(0);
    expect(serviceHue("users-api")).toBeLessThan(360);
  });
});
