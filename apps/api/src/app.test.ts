import { describe, expect, it } from "vitest";
import type { FastifyInstance } from "fastify";
import { REDACTED_VALUE } from "@error-graph/shared";
import { buildApp } from "./app.js";
import { sha256 } from "./crypto.js";
import {
  TEST_INGEST_KEY,
  TEST_READ_KEY,
  failingEvents,
  iso,
  testConfig,
  ThrowingStore,
  FlakyStore,
} from "./test-helpers.js";

const ingestHeader = { authorization: `Bearer ${TEST_INGEST_KEY}` };
const readHeader = { authorization: `Bearer ${TEST_READ_KEY}` };

async function postEvents(app: FastifyInstance, payload: unknown, headers = ingestHeader) {
  return app.inject({ method: "POST", url: "/v1/events", headers, payload });
}

describe("Error Graph API", () => {
  it("GET /health is public", async () => {
    const { app } = await buildApp({ config: testConfig() });
    const res = await app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: "ok", service: "error-graph-api" });
    await app.close();
  });

  it("allows configured dashboard preflight without opening every origin", async () => {
    const { app } = await buildApp({ config: testConfig() });
    const allowed = await app.inject({
      method: "OPTIONS",
      url: "/api/incidents",
      headers: {
        origin: "http://localhost:3000",
        "access-control-request-method": "GET",
        "access-control-request-headers": "authorization,traceparent",
      },
    });
    expect(allowed.statusCode).toBe(204);
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    expect(allowed.headers["access-control-allow-headers"]).toMatch(/authorization/i);
    expect(allowed.headers["access-control-allow-headers"]).toMatch(/traceparent/i);

    const denied = await app.inject({
      method: "OPTIONS",
      url: "/api/incidents",
      headers: { origin: "https://attacker.example", "access-control-request-method": "GET" },
    });
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
    await app.close();
  });

  describe("authentication", () => {
    it("rejects ingestion without a key", async () => {
      const { app } = await buildApp({ config: testConfig() });
      const res = await app.inject({
        method: "POST",
        url: "/v1/events",
        payload: { events: failingEvents() },
      });
      expect(res.statusCode).toBe(401);
      expect(res.json().error.code).toBe("unauthorized");
      await app.close();
    });

    it("rejects ingestion with an incorrect key", async () => {
      const { app } = await buildApp({ config: testConfig() });
      const res = await postEvents(
        app,
        { events: failingEvents() },
        { authorization: "Bearer wrong-key" },
      );
      expect(res.statusCode).toBe(401);
      await app.close();
    });

    it("keeps ingest write-only: the read key cannot ingest", async () => {
      const { app } = await buildApp({ config: testConfig() });
      const res = await postEvents(app, { events: failingEvents() }, readHeader);
      expect(res.statusCode).toBe(401);
      await app.close();
    });

    it("accepts ingestion with the ingest key", async () => {
      const { app } = await buildApp({ config: testConfig() });
      const res = await postEvents(app, { events: failingEvents() });
      expect(res.statusCode).toBe(202);
      await app.close();
    });

    it("rejects read endpoints without a key", async () => {
      const { app } = await buildApp({ config: testConfig() });
      const res = await app.inject({ method: "GET", url: "/api/incidents" });
      expect(res.statusCode).toBe(401);
      await app.close();
    });

    it("keeps reads separate: the ingest key cannot read", async () => {
      const { app } = await buildApp({ config: testConfig() });
      const res = await app.inject({ method: "GET", url: "/api/incidents", headers: ingestHeader });
      expect(res.statusCode).toBe(401);
      await app.close();
    });

    it("never stores or echoes plaintext keys", () => {
      const config = testConfig();
      expect(config.ingestKeyHash).toBe(sha256(TEST_INGEST_KEY));
      expect(config.ingestKeyHash).not.toContain(TEST_INGEST_KEY);
      expect(config.readKeyHash).not.toContain(TEST_READ_KEY);
    });
  });

  describe("payload validation", () => {
    it("rejects a malformed batch", async () => {
      const { app } = await buildApp({ config: testConfig() });
      const res = await postEvents(app, { events: [{ eventId: "x" }] });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe("validation_error");
      await app.close();
    });

    it("rejects unknown top-level fields", async () => {
      const { app } = await buildApp({ config: testConfig() });
      const [first] = failingEvents();
      const res = await postEvents(app, { events: [{ ...first, injected: true }] });
      expect(res.statusCode).toBe(400);
      await app.close();
    });

    it("rejects an oversized batch", async () => {
      const { app } = await buildApp({ config: testConfig() });
      const [first] = failingEvents();
      const batch = Array.from({ length: 101 }, () => first);
      const res = await postEvents(app, { events: batch });
      expect(res.statusCode).toBe(400);
      await app.close();
    });

    it("rejects an oversized event", async () => {
      const { app } = await buildApp({ config: testConfig() });
      const [first] = failingEvents();
      const res = await postEvents(app, {
        events: [{ ...first, attributes: { blob: "x".repeat(100_000) } }],
      });
      expect(res.statusCode).toBe(400);
      await app.close();
    });

    it("rejects an oversized body", async () => {
      const { app } = await buildApp({ config: testConfig({ maxBodyBytes: 1024 }) });
      const [first] = failingEvents();
      const res = await postEvents(app, {
        events: [{ ...first, attributes: { blob: "x".repeat(5000) } }],
      });
      expect(res.statusCode).toBe(413);
      expect(res.json().error.code).toBe("payload_too_large");
      await app.close();
    });

    it("rejects events too far in the future", async () => {
      const { app } = await buildApp({ config: testConfig({ maxFutureSkewMs: 60_000 }) });
      const [first] = failingEvents();
      const res = await postEvents(app, { events: [{ ...first, timestamp: iso(120_000) }] });
      expect(res.statusCode).toBe(400);
      await app.close();
    });

    it("rejects events that are too old", async () => {
      const { app } = await buildApp({ config: testConfig({ maxPastAgeMs: 60_000 }) });
      const [first] = failingEvents();
      const res = await postEvents(app, { events: [{ ...first, timestamp: iso(-120_000) }] });
      expect(res.statusCode).toBe(400);
      await app.close();
    });
  });

  describe("incident lifecycle", () => {
    it("processes a batch into a real incident and serves every read route", async () => {
      const { app, queue } = await buildApp({ config: testConfig() });
      const res = await postEvents(app, { events: failingEvents() });
      expect(res.statusCode).toBe(202);
      expect(res.json()).toEqual({ accepted: true, count: 2 });
      await queue.drain();

      const list = await app.inject({ method: "GET", url: "/api/incidents", headers: readHeader });
      expect(list.statusCode).toBe(200);
      const incidents = list.json().incidents as Array<{
        id: string;
        fingerprint: string;
        occurrences: number;
      }>;
      expect(incidents).toHaveLength(1);
      const incident = incidents[0];
      expect(incident?.occurrences).toBe(1);

      const rootCause = await app.inject({
        method: "GET",
        url: `/api/incidents/${incident?.id}/root-cause`,
        headers: readHeader,
      });
      expect(rootCause.json().primaryRootCause).toBe("evt_db");

      const detail = await app.inject({
        method: "GET",
        url: `/api/incidents/${incident?.id}`,
        headers: readHeader,
      });
      expect(detail.json().analysis.fingerprint).toBe(incident?.fingerprint);

      const graph = await app.inject({
        method: "GET",
        url: `/api/incidents/${incident?.id}/graph`,
        headers: readHeader,
      });
      expect(graph.json().nodes).toHaveLength(2);
      expect(graph.json().edges.length).toBeGreaterThan(0);

      const timeline = await app.inject({
        method: "GET",
        url: `/api/incidents/${incident?.id}/timeline`,
        headers: readHeader,
      });
      expect(
        timeline
          .json()
          .timeline.map((entry: { eventId: string }) => entry.eventId)
          .sort(),
      ).toEqual(["evt_db", "evt_exc"]);

      const events = await app.inject({
        method: "GET",
        url: `/api/incidents/${incident?.id}/events`,
        headers: readHeader,
      });
      expect(
        events
          .json()
          .events.map((event: { eventId: string }) => event.eventId)
          .sort(),
      ).toEqual(["evt_db", "evt_exc"]);

      const context = await app.inject({
        method: "GET",
        url: `/api/incidents/${incident?.id}/agent-context`,
        headers: readHeader,
      });
      expect(context.json().rootCause.nodeId).toBe("evt_db");
      expect(context.json().category).toBe("Database.Constraint");
      await app.close();
    });

    it("groups repeated failures into one incident and increments occurrences", async () => {
      const { app, queue } = await buildApp({ config: testConfig() });
      await postEvents(app, { events: failingEvents() });
      await postEvents(app, { events: failingEvents() });
      await queue.drain();
      const list = await app.inject({ method: "GET", url: "/api/incidents", headers: readHeader });
      const incidents = list.json().incidents as Array<{ occurrences: number }>;
      expect(incidents).toHaveLength(1);
      expect(incidents[0]?.occurrences).toBe(2);
      await app.close();
    });

    it("returns 404 for an unknown incident", async () => {
      const { app } = await buildApp({ config: testConfig() });
      const res = await app.inject({
        method: "GET",
        url: "/api/incidents/does-not-exist",
        headers: readHeader,
      });
      expect(res.statusCode).toBe(404);
      expect(res.json().error.code).toBe("not_found");
      await app.close();
    });
  });

  describe("redaction persistence", () => {
    it("persists redacted secrets instead of raw values", async () => {
      const { app, queue } = await buildApp({ config: testConfig() });
      const secretEvent = {
        eventId: "evt_secret",
        timestamp: iso(0),
        service: { name: "checkout" },
        eventType: "exception",
        severity: "error",
        error: { type: "AuthError", message: "Bearer tok_1234567890 was rejected" },
        attributes: { password: "hunter2", api_key: "secret-key-value" },
      };
      const res = await postEvents(app, { events: [secretEvent] });
      expect(res.statusCode).toBe(202);
      await queue.drain();

      const list = await app.inject({ method: "GET", url: "/api/incidents", headers: readHeader });
      const incidents = list.json().incidents as Array<{ id: string }>;
      expect(incidents).toHaveLength(1);
      const events = await app.inject({
        method: "GET",
        url: `/api/incidents/${incidents[0]?.id}/events`,
        headers: readHeader,
      });
      const persisted = events.json().events as Array<{
        attributes: Record<string, unknown>;
        error: { message: string };
      }>;
      expect(persisted).toHaveLength(1);
      expect(persisted[0]?.attributes.password).toBe(REDACTED_VALUE);
      expect(persisted[0]?.attributes.api_key).toBe(REDACTED_VALUE);
      expect(persisted[0]?.error.message).toContain(REDACTED_VALUE);
      expect(persisted[0]?.error.message).not.toContain("tok_1234567890");
      await app.close();
    });
  });

  describe("demo trigger", () => {
    it("is absent when allowDemo is false", async () => {
      const { app } = await buildApp({ config: testConfig({ allowDemo: false }) });
      const res = await app.inject({
        method: "POST",
        url: "/api/demo/trigger",
        headers: readHeader,
      });
      expect(res.statusCode).toBe(404);
      await app.close();
    });

    it("requires a configured PostgreSQL database", async () => {
      const { app, queue } = await buildApp({ config: testConfig({ allowDemo: true }) });
      const res = await app.inject({
        method: "POST",
        url: "/api/demo/trigger",
        headers: readHeader,
      });
      expect(res.statusCode).toBe(503);
      expect(res.json()).toEqual({ error: "Database-backed demo is unavailable" });
      expect(queue.size).toBe(0);
      await app.close();
    });
  });

  describe("database failure", () => {
    it("accepts work but never crashes when storage is down", async () => {
      const { app, queue } = await buildApp({ config: testConfig(), store: new ThrowingStore() });
      const res = await postEvents(app, { events: failingEvents() });
      expect(res.statusCode).toBe(202);
      await queue.drain();

      const health = await app.inject({ method: "GET", url: "/health" });
      expect(health.statusCode).toBe(200);
      await app.close();
    });

    it("answers storage read failures with a generic 503 that leaks nothing", async () => {
      const { app } = await buildApp({ config: testConfig(), store: new ThrowingStore() });
      const res = await app.inject({ method: "GET", url: "/api/incidents", headers: readHeader });
      expect(res.statusCode).toBe(503);
      const body = res.json();
      expect(body.error.code).toBe("storage_unavailable");
      const raw = res.body;
      expect(raw).not.toContain("ECONNREFUSED");
      expect(raw).not.toContain("127.0.0.1");
      expect(raw).not.toContain("stack");
      await app.close();
    });

    it("recovers once storage is reachable again", async () => {
      const store = new FlakyStore();
      store.failNextWrite = true;
      const { app, queue } = await buildApp({ config: testConfig(), store });

      // First attempt fails inside the worker (accepted, then lost).
      await postEvents(app, { events: failingEvents() });
      await queue.drain();
      let list = await app.inject({ method: "GET", url: "/api/incidents", headers: readHeader });
      expect(list.json().incidents as unknown[]).toHaveLength(0);

      // Second attempt succeeds.
      await postEvents(app, { events: failingEvents() });
      await queue.drain();
      list = await app.inject({ method: "GET", url: "/api/incidents", headers: readHeader });
      expect(list.json().incidents as unknown[]).toHaveLength(1);
      await app.close();
    });
  });
});
