import type { ErrorGraphEventInput, TraceContext } from "@error-graph/shared";

/**
 * A self-contained, development-only failure scenario mirroring the canonical
 * "database constraint error" propagation chain. Timestamps are anchored to
 * the current time so they always pass the timestamp window.
 */
export function buildDemoScenario(
  now: Date = new Date(),
  incomingTrace?: TraceContext,
): ErrorGraphEventInput[] {
  const timestamp = (offsetMs: number) => new Date(now.getTime() - offsetMs).toISOString();
  const events: ErrorGraphEventInput[] = [
    {
      eventId: "demo_user_action",
      timestamp: timestamp(700),
      traceId: "11111111111111111111111111111111",
      spanId: "1111111111111111",
      sessionId: "session-demo",
      service: { name: "demo-web", environment: "demo" },
      eventType: "user_action",
      severity: "info",
      source: { file: "src/SignupForm.tsx", function: "submit", line: 42 },
      attributes: { action: "Create Account" },
    },
    {
      eventId: "demo_http_request",
      timestamp: timestamp(650),
      traceId: "11111111111111111111111111111111",
      spanId: "2222222222222222",
      parentSpanId: "1111111111111111",
      requestId: "request-demo",
      service: { name: "demo-web", environment: "demo" },
      eventType: "http_request",
      severity: "info",
      source: { file: "src/api.ts", function: "createUser", line: 12 },
      attributes: { "http.request.method": "POST", "url.path": "/demo/users" },
    },
    {
      eventId: "demo_controller",
      timestamp: timestamp(600),
      traceId: "11111111111111111111111111111111",
      spanId: "3333333333333333",
      parentSpanId: "2222222222222222",
      requestId: "request-demo",
      service: { name: "users-api", environment: "demo" },
      eventType: "function_call",
      severity: "info",
      source: { file: "src/users-controller.ts", function: "create", line: 28 },
    },
    {
      eventId: "demo_database",
      timestamp: timestamp(500),
      traceId: "11111111111111111111111111111111",
      spanId: "4444444444444444",
      parentSpanId: "3333333333333333",
      requestId: "request-demo",
      service: { name: "users-api", environment: "demo" },
      eventType: "database_query",
      severity: "error",
      error: {
        type: "PostgresError",
        message: "duplicate key violates unique constraint users_email_key",
        code: "23505",
      },
      source: { file: "src/user-repository.ts", function: "insert", line: 61 },
      attributes: { "db.system": "postgresql", "db.operation.name": "INSERT" },
    },
    {
      eventId: "demo_backend_exception",
      timestamp: timestamp(400),
      traceId: "11111111111111111111111111111111",
      spanId: "3333333333333333",
      parentSpanId: "2222222222222222",
      requestId: "request-demo",
      service: { name: "users-api", environment: "demo" },
      eventType: "exception",
      severity: "error",
      error: { type: "DatabaseError", message: "Unable to create user" },
      links: [{ eventId: "demo_database", relation: "caused", kind: "explicit" }],
    },
    {
      eventId: "demo_http_response",
      timestamp: timestamp(300),
      traceId: "11111111111111111111111111111111",
      spanId: "2222222222222222",
      parentSpanId: "1111111111111111",
      requestId: "request-demo",
      service: { name: "users-api", environment: "demo" },
      eventType: "http_response",
      severity: "error",
      attributes: { "http.response.status_code": 500 },
      links: [{ eventId: "demo_backend_exception", relation: "propagated", kind: "explicit" }],
    },
    {
      eventId: "demo_frontend_exception",
      timestamp: timestamp(200),
      traceId: "11111111111111111111111111111111",
      spanId: "2222222222222222",
      parentSpanId: "1111111111111111",
      requestId: "request-demo",
      service: { name: "demo-web", environment: "demo" },
      eventType: "network_error",
      severity: "error",
      error: { type: "HttpError", message: "Request failed with status 500" },
      links: [{ eventId: "demo_http_response", relation: "propagated", kind: "explicit" }],
    },
    {
      eventId: "demo_ui_error",
      timestamp: timestamp(100),
      traceId: "11111111111111111111111111111111",
      spanId: "5555555555555555",
      parentSpanId: "1111111111111111",
      sessionId: "session-demo",
      service: { name: "demo-web", environment: "demo" },
      eventType: "frontend_event",
      severity: "error",
      source: { file: "src/SignupForm.tsx", function: "renderError", line: 55 },
      attributes: { message: "Signup failed", "errorgraph.visible_failure": true },
      links: [{ eventId: "demo_frontend_exception", relation: "triggered", kind: "explicit" }],
    },
  ];
  if (!incomingTrace) return events;
  return events.map((event) => ({
    ...event,
    traceId: incomingTrace.traceId,
    ...(event.eventId === "demo_http_request"
      ? { spanId: incomingTrace.spanId, parentSpanId: "1111111111111111" }
      : {}),
  }));
}
