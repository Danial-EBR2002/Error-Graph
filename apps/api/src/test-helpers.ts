import type { FastifyBaseLogger } from "fastify";
import { MAX_BATCH_SIZE, MAX_EVENT_BYTES } from "@error-graph/shared";
import type { ErrorGraphEventInput } from "@error-graph/shared";
import type { ApiConfig } from "./config.js";
import { sha256 } from "./crypto.js";
import { StorageError } from "./errors.js";
import { MemoryIncidentStore } from "./store/memory.js";
import type { IncidentStore, ProcessedBatch, UpsertResult } from "./store/types.js";

export const TEST_INGEST_KEY = "test-ingest-key";
export const TEST_READ_KEY = "test-read-key";

export function iso(offsetMs: number): string {
  return new Date(Date.now() + offsetMs).toISOString();
}

export function testConfig(overrides: Partial<ApiConfig> = {}): ApiConfig {
  return {
    host: "127.0.0.1",
    port: 0,
    projectId: "11111111-1111-4111-8111-111111111111",
    ingestKeyHash: sha256(TEST_INGEST_KEY),
    readKeyHash: sha256(TEST_READ_KEY),
    allowDemo: false,
    databaseUrl: undefined,
    maxBodyBytes: 1024 * 1024,
    maxEventBytes: MAX_EVENT_BYTES,
    maxBatchSize: MAX_BATCH_SIZE,
    maxPastAgeMs: 0,
    maxFutureSkewMs: 0,
    rateLimit: { max: 10_000, timeWindowMs: 60_000 },
    queueMaxSize: 1000,
    corsOrigins: ["http://localhost:3000"],
    ...overrides,
  };
}

/** A small, deterministic database-constraint failure chain. */
export function failingEvents(): ErrorGraphEventInput[] {
  return [
    {
      eventId: "evt_db",
      timestamp: iso(-200),
      traceId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      spanId: "bbbbbbbbbbbbbbbb",
      service: { name: "users-api" },
      eventType: "database_query",
      severity: "error",
      error: {
        type: "PostgresError",
        message: "duplicate key violates unique constraint users_email_key",
        code: "23505",
      },
      source: { file: "src/repo.ts", function: "insert", line: 1 },
    },
    {
      eventId: "evt_exc",
      timestamp: iso(-100),
      traceId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      spanId: "cccccccccccccccc",
      parentSpanId: "bbbbbbbbbbbbbbbb",
      service: { name: "users-api" },
      eventType: "exception",
      severity: "error",
      error: { type: "DatabaseError", message: "Unable to create user" },
      links: [{ eventId: "evt_db", relation: "caused", kind: "explicit" }],
    },
  ];
}

export function fakeLogger(): FastifyBaseLogger {
  const noop = (): void => undefined;
  return {
    fatal: noop,
    error: noop,
    warn: noop,
    info: noop,
    debug: noop,
    trace: noop,
    silent: noop,
    child: () => fakeLogger(),
    level: "silent",
  } as unknown as FastifyBaseLogger;
}

/** A store whose every operation fails, simulating a database outage. */
export class ThrowingStore implements IncidentStore {
  async recordIncident(): Promise<UpsertResult> {
    throw new StorageError(new Error("connect ECONNREFUSED 127.0.0.1:5432"));
  }
  async listIncidents(): Promise<never> {
    throw new StorageError(new Error("connection reset by peer"));
  }
  async getIncident(): Promise<never> {
    throw new StorageError(new Error("connection reset by peer"));
  }
  async getGraph(): Promise<never> {
    throw new StorageError(new Error("connection reset by peer"));
  }
  async getRootCause(): Promise<never> {
    throw new StorageError(new Error("connection reset by peer"));
  }
  async getTimeline(): Promise<never> {
    throw new StorageError(new Error("connection reset by peer"));
  }
  async getEvents(): Promise<never> {
    throw new StorageError(new Error("connection reset by peer"));
  }
  async getAgentContext(): Promise<never> {
    throw new StorageError(new Error("connection reset by peer"));
  }
  async close(): Promise<void> {}
}

/** Delegates to memory but can be told to fail the next write once. */
export class FlakyStore extends MemoryIncidentStore {
  failNextWrite = false;

  override async recordIncident(projectId: string, batch: ProcessedBatch): Promise<UpsertResult> {
    if (this.failNextWrite) {
      this.failNextWrite = false;
      throw new StorageError(new Error("connect ECONNREFUSED 127.0.0.1:5432"));
    }
    return super.recordIncident(projectId, batch);
  }
}
