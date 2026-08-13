import { randomUUID } from "node:crypto";
import { randomHex } from "@error-graph/shared";
import type { ErrorGraphEventInput, TraceContext } from "@error-graph/shared";
import type { Pool } from "pg";

const TRACE_ID = "11111111111111111111111111111111";
const SERVICE = { name: "users-api", environment: "demo" } as const;

/**
 * Executes the demo's real PostgreSQL UNIQUE constraint and translates the
 * observed driver error into canonical events. This code is used only by the
 * explicitly enabled development demo route.
 */
export async function executeDatabaseConstraintDemo(
  pool: Pool,
  now = new Date(),
  incomingTrace?: TraceContext,
): Promise<ErrorGraphEventInput[]> {
  const runId = randomUUID().replaceAll("-", "").slice(0, 16);
  const prefix = `demo_${runId}`;
  const at = (offsetMs: number) => new Date(now.getTime() + offsetMs).toISOString();
  const traceId = incomingTrace?.traceId ?? TRACE_ID;
  const requestSpanId = incomingTrace ? randomHex(8) : "2222222222222222";
  const events: ErrorGraphEventInput[] = [
    ...(incomingTrace
      ? [
          {
            eventId: `${prefix}_frontend_request`,
            timestamp: at(0),
            traceId,
            spanId: incomingTrace.spanId,
            requestId: `request-${runId}`,
            service: { name: "error-graph-dashboard", environment: "demo" },
            eventType: "http_request" as const,
            severity: "info" as const,
            attributes: { "http.request.method": "POST", "url.path": "/api/demo/trigger" },
          },
        ]
      : []),
    {
      eventId: `${prefix}_request`,
      timestamp: at(0),
      traceId,
      spanId: requestSpanId,
      ...(incomingTrace ? { parentSpanId: incomingTrace.spanId } : {}),
      requestId: `request-${runId}`,
      service: SERVICE,
      eventType: "http_request",
      severity: "info",
      attributes: { "http.request.method": "POST", "url.path": "/api/demo/trigger" },
    },
  ];

  try {
    await pool.query("INSERT INTO demo_users (id, email) VALUES ($1, $2)", [
      randomUUID(),
      "duplicate@example.test",
    ]);
    throw new Error("Demo constraint was not triggered");
  } catch (cause) {
    const error = cause as { code?: unknown; message?: unknown; name?: unknown };
    if (error.code !== "23505") throw cause;
    events.push(
      {
        eventId: `${prefix}_database`,
        timestamp: at(1),
        traceId,
        spanId: "4444444444444444",
        parentSpanId: requestSpanId,
        requestId: `request-${runId}`,
        service: SERVICE,
        eventType: "database_query",
        severity: "error",
        error: {
          type: typeof error.name === "string" ? error.name : "PostgresError",
          message:
            typeof error.message === "string" ? error.message : "Unique constraint violation",
          code: "23505",
        },
        source: { file: "src/routes/demo.ts", function: "executeDatabaseConstraintDemo" },
        attributes: { "db.system": "postgresql", "db.operation.name": "INSERT" },
      },
      {
        eventId: `${prefix}_response`,
        timestamp: at(2),
        traceId,
        spanId: requestSpanId,
        ...(incomingTrace ? { parentSpanId: incomingTrace.spanId } : {}),
        requestId: `request-${runId}`,
        service: SERVICE,
        eventType: "http_response",
        severity: "error",
        attributes: { "http.response.status_code": 500 },
        links: [{ eventId: `${prefix}_database`, relation: "propagated", kind: "explicit" }],
      },
    );
  }
  return events;
}
