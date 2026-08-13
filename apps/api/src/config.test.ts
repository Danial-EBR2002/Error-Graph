import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";
import { deterministicUuid, sha256 } from "./crypto.js";

describe("loadConfig", () => {
  it("hashes ingest and read keys and never retains plaintext", () => {
    const config = loadConfig({
      ERROR_GRAPH_INGEST_KEY: "ingest-secret",
      ERROR_GRAPH_READ_KEY: "read-secret",
    });
    expect(config.ingestKeyHash).toBe(sha256("ingest-secret"));
    expect(config.readKeyHash).toBe(sha256("read-secret"));
    expect(config.ingestKeyHash).not.toContain("ingest-secret");
    expect(config.readKeyHash).not.toContain("read-secret");
  });

  it("defaults allowDemo to false", () => {
    const config = loadConfig({ ERROR_GRAPH_INGEST_KEY: "a", ERROR_GRAPH_READ_KEY: "b" });
    expect(config.allowDemo).toBe(false);
  });

  it("enables demo only when the flag is exactly true", () => {
    expect(
      loadConfig({
        ERROR_GRAPH_INGEST_KEY: "a",
        ERROR_GRAPH_READ_KEY: "b",
        ERROR_GRAPH_ALLOW_DEMO: "true",
      }).allowDemo,
    ).toBe(true);
    expect(
      loadConfig({
        ERROR_GRAPH_INGEST_KEY: "a",
        ERROR_GRAPH_READ_KEY: "b",
        ERROR_GRAPH_ALLOW_DEMO: "1",
      }).allowDemo,
    ).toBe(false);
  });

  it("fails fast when keys are missing", () => {
    expect(() => loadConfig({})).toThrow(/ERROR_GRAPH_INGEST_KEY/);
    expect(() => loadConfig({ ERROR_GRAPH_INGEST_KEY: "a" })).toThrow(/ERROR_GRAPH_READ_KEY/);
  });

  it("clamps maxBatchSize to the canonical maximum", () => {
    const config = loadConfig({
      ERROR_GRAPH_INGEST_KEY: "a",
      ERROR_GRAPH_READ_KEY: "b",
      ERROR_GRAPH_MAX_BATCH_SIZE: "999999",
    });
    expect(config.maxBatchSize).toBe(100);
  });

  it("uses the database URL when provided", () => {
    const config = loadConfig({
      ERROR_GRAPH_INGEST_KEY: "a",
      ERROR_GRAPH_READ_KEY: "b",
      DATABASE_URL: "postgres://example:5432/db",
    });
    expect(config.databaseUrl).toBe("postgres://example:5432/db");
  });

  it("uses an explicit origin allowlist and safe local default", () => {
    expect(
      loadConfig({ ERROR_GRAPH_INGEST_KEY: "a", ERROR_GRAPH_READ_KEY: "b" }).corsOrigins,
    ).toEqual(["http://localhost:3000"]);
    expect(
      loadConfig({
        ERROR_GRAPH_INGEST_KEY: "a",
        ERROR_GRAPH_READ_KEY: "b",
        ERROR_GRAPH_CORS_ORIGINS: "https://errors.example, https://admin.example",
      }).corsOrigins,
    ).toEqual(["https://errors.example", "https://admin.example"]);
  });
});

describe("deterministicUuid", () => {
  it("is stable for the same input and a valid UUID shape", () => {
    const a = deterministicUuid("project:fp");
    const b = deterministicUuid("project:fp");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("differs across inputs", () => {
    expect(deterministicUuid("project:fp-a")).not.toBe(deterministicUuid("project:fp-b"));
  });
});
