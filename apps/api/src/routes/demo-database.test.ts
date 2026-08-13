import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { executeDatabaseConstraintDemo } from "./demo-database.js";

const databaseUrl = process.env["TEST_DATABASE_URL"];
const describeDatabase = databaseUrl ? describe : describe.skip;

describeDatabase("database-backed demo", () => {
  const pool = new Pool({ connectionString: databaseUrl });

  beforeAll(async () => {
    await pool.query(
      "INSERT INTO demo_users (id, email) VALUES ($1, $2) ON CONFLICT (email) DO NOTHING",
      ["00000000-0000-4000-8000-000000000010", "duplicate@example.test"],
    );
  });

  afterAll(async () => pool.end());

  it("captures the actual PostgreSQL unique violation", async () => {
    const events = await executeDatabaseConstraintDemo(pool, new Date(), {
      traceId: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      spanId: "bbbbbbbbbbbbbbbb",
      sampled: true,
    });
    const failure = events.find((event) => event.eventType === "database_query");

    expect(events).toHaveLength(4);
    expect(events.every((event) => event.traceId === "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")).toBe(
      true,
    );
    expect(events[0]).toMatchObject({
      service: { name: "error-graph-dashboard" },
      spanId: "bbbbbbbbbbbbbbbb",
      eventType: "http_request",
    });
    expect(events[1]?.parentSpanId).toBe("bbbbbbbbbbbbbbbb");
    expect(failure?.error?.code).toBe("23505");
    expect(failure?.error?.message).toMatch(/unique|duplicate/i);
  });
});
