import { describe, expect, it } from "vitest";
import { sha256 } from "../crypto.js";
import type { ApiConfig } from "../config.js";
import { buildApp } from "../app.js";
import { MemoryIncidentStore } from "../store/memory.js";
import { buildDemoScenario } from "./demo-scenario.js";

const config: ApiConfig = {
  host: "127.0.0.1",
  port: 4000,
  projectId: "project-a",
  ingestKeyHash: sha256("ingest-key"),
  readKeyHash: sha256("read-key"),
  allowDemo: false,
  databaseUrl: undefined,
  maxBodyBytes: 1024 * 1024,
  maxEventBytes: 64 * 1024,
  maxBatchSize: 100,
  maxPastAgeMs: 0,
  maxFutureSkewMs: 0,
  rateLimit: { max: 1000, timeWindowMs: 60_000 },
  queueMaxSize: 10,
};

describe("ingestion API", () => {
  it("authenticates, redacts, processes, and exposes a real incident", async () => {
    const built = await buildApp({ config, store: new MemoryIncidentStore() });
    const events = buildDemoScenario();
    events[3] = {
      ...events[3]!,
      sanitizedContext: { password: "must-not-persist", field: "email" },
    };

    const ingest = await built.app.inject({
      method: "POST",
      url: "/v1/events",
      headers: { authorization: "Bearer ingest-key" },
      payload: { events },
    });
    expect(ingest.statusCode).toBe(202);
    await built.queue.drain();

    const list = await built.app.inject({
      method: "GET",
      url: "/api/incidents",
      headers: { authorization: "Bearer read-key" },
    });
    expect(list.statusCode).toBe(200);
    const incident = list.json<{ incidents: Array<{ id: string }> }>().incidents[0];
    expect(incident).toBeDefined();

    const raw = await built.app.inject({
      method: "GET",
      url: `/api/incidents/${incident!.id}/events`,
      headers: { authorization: "Bearer read-key" },
    });
    expect(raw.body).not.toContain("must-not-persist");
    expect(raw.body).toContain("[REDACTED]");
    await built.app.close();
  });

  it("does not allow an ingest key to read incidents", async () => {
    const built = await buildApp({ config, store: new MemoryIncidentStore() });
    const response = await built.app.inject({
      method: "GET",
      url: "/api/incidents",
      headers: { authorization: "Bearer ingest-key" },
    });

    expect(response.statusCode).toBe(401);
    await built.app.close();
  });
});
