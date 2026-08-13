import { describe, expect, it } from "vitest";
import type { Pool } from "pg";
import { StorageError } from "../errors.js";
import { processBatch } from "../processor.js";
import { failingEvents } from "../test-helpers.js";
import { PostgresIncidentStore } from "./postgres.js";

interface CapturedQuery {
  text: string;
  values: unknown[];
}

class RecordingPool {
  readonly queries: CapturedQuery[] = [];
  private readonly respond: (text: string, values: unknown[]) => unknown;
  private readonly connectError: Error | undefined;

  constructor(
    options: { respond?: (text: string, values: unknown[]) => unknown; connectError?: Error } = {},
  ) {
    this.respond = options.respond ?? (() => []);
    this.connectError = options.connectError;
  }

  async connect(): Promise<{
    query: (text: string, values?: unknown[]) => Promise<{ rows: unknown[] }>;
    release: () => void;
  }> {
    if (this.connectError) throw this.connectError;
    const pool = this;
    return {
      async query(text: string, values: unknown[] = []) {
        pool.queries.push({ text, values });
        const rows = pool.respond(text, values);
        return { rows: Array.isArray(rows) ? rows : [] };
      },
      release() {},
    };
  }

  async end(): Promise<void> {}
}

function storeWith(pool: RecordingPool): PostgresIncidentStore {
  return new PostgresIncidentStore(pool as unknown as Pool);
}

describe("PostgresIncidentStore", () => {
  it("parameterizes every project-scoped query and never interpolates the project id", async () => {
    const pool = new RecordingPool({ respond: () => [] });
    const store = storeWith(pool);
    await processBatch(store, "proj-123", failingEvents());

    expect(pool.queries.length).toBeGreaterThan(0);
    for (const query of pool.queries) {
      if (query.text === "BEGIN" || query.text === "COMMIT" || query.text === "ROLLBACK") continue;
      expect(query.text).not.toContain("proj-123");
      expect(query.values).toContain("proj-123");
    }
    const incidentInsert = pool.queries.find((query) =>
      query.text.includes("INSERT INTO incidents"),
    );
    expect(incidentInsert).toBeDefined();
    expect(incidentInsert?.text).toContain("ON CONFLICT (project_id, fingerprint)");
  });

  it("reuses the existing incident id on a fingerprint conflict", async () => {
    const existingId = "99999999-9999-4999-8999-999999999999";
    const pool = new RecordingPool({
      respond: (text) =>
        text.includes("INSERT INTO incidents") ? [{ id: existingId, occurrences: 5 }] : [],
    });
    const store = storeWith(pool);
    const result = await processBatch(store, "proj-123", failingEvents());
    expect(result.results[0]?.created).toBe(false);
    expect(result.results[0]?.id).toBe(existingId);
    expect(result.results[0]?.occurrences).toBe(5);
    const deleteEdges = pool.queries.find((query) =>
      query.text.includes("DELETE FROM graph_edges"),
    );
    const deleteNodes = pool.queries.find((query) =>
      query.text.includes("DELETE FROM graph_nodes"),
    );
    expect(deleteEdges?.values).toEqual(["proj-123", existingId]);
    expect(deleteNodes?.values).toEqual(["proj-123", existingId]);
    expect(pool.queries.indexOf(deleteEdges!)).toBeLessThan(pool.queries.indexOf(deleteNodes!));
  });

  it("scopes read queries by project id", async () => {
    const pool = new RecordingPool({ respond: () => [] });
    const store = storeWith(pool);
    await store.getIncident("proj-123", "some-incident-id");
    const read = pool.queries.find((query) =>
      query.text.includes("FROM incidents WHERE project_id"),
    );
    expect(read).toBeDefined();
    expect(read?.text).toContain("project_id = $1");
    expect(read?.values[0]).toBe("proj-123");
    expect(read?.values[1]).toBe("some-incident-id");
  });

  it("checks whether the configured project exists", async () => {
    const pool = new RecordingPool({
      respond: (text) => (text.includes("FROM projects") ? [{ id: "proj-123" }] : []),
    });
    const store = storeWith(pool);

    await expect(store.projectExists("proj-123")).resolves.toBe(true);
    await expect(store.projectExists("missing-project")).resolves.toBe(false);

    const checks = pool.queries.filter((query) => query.text.includes("FROM projects"));
    expect(checks).toHaveLength(2);
    expect(checks[0]?.values).toEqual(["proj-123"]);
    expect(checks[1]?.values).toEqual(["missing-project"]);
  });

  it("maps connection failures to a generic StorageError without leaking details", async () => {
    const pool = new RecordingPool({
      connectError: new Error("connect ECONNREFUSED 127.0.0.1:5432 password=super-secret"),
    });
    const store = storeWith(pool);
    let caught: unknown;
    try {
      await processBatch(store, "proj-123", failingEvents());
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(StorageError);
    const message = caught instanceof StorageError ? caught.message : String(caught);
    expect(message).toBe("Storage is temporarily unavailable");
    expect(message).not.toContain("ECONNREFUSED");
    expect(message).not.toContain("password");
    expect(message).not.toContain("127.0.0.1");
  });

  it("closes the underlying pool", async () => {
    const pool = new RecordingPool();
    let ended = false;
    (pool as unknown as { end: () => Promise<void> }).end = async () => {
      ended = true;
    };
    const store = storeWith(pool);
    await store.close();
    expect(ended).toBe(true);
  });
});
