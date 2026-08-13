import type { ErrorGraphEventInput } from "@error-graph/shared";

const TRACE = "22222222222222222222222222222222";
const at = (offset: number) => new Date(Date.UTC(2025, 0, 2, 12, 0, 0, offset)).toISOString();

const base = (
  eventId: string,
  offset: number,
  spanId: string,
  eventType: ErrorGraphEventInput["eventType"],
  severity: ErrorGraphEventInput["severity"],
): ErrorGraphEventInput => ({
  eventId,
  timestamp: at(offset),
  traceId: TRACE,
  spanId,
  service: { name: "scenario-service", environment: "test" },
  eventType,
  severity,
});

export const frontendFailureEvents: ErrorGraphEventInput[] = [
  {
    ...base("frontend-click", 10, "1111111111111111", "user_action", "info"),
    runtime: { name: "browser" },
  },
  {
    ...base("frontend-typeerror", 20, "2222222222222222", "exception", "error"),
    parentSpanId: "1111111111111111",
    runtime: { name: "browser" },
    source: { file: "src/Profile.tsx", function: "renderProfile", line: 18 },
    error: { type: "TypeError", message: "Cannot read properties of undefined" },
  },
];

export const externalTimeoutEvents: ErrorGraphEventInput[] = [
  base("payment-request", 10, "1111111111111111", "http_request", "info"),
  {
    ...base("payment-timeout", 20, "2222222222222222", "external_api", "error"),
    parentSpanId: "1111111111111111",
    service: { name: "payment-gateway", environment: "test" },
    error: { type: "TimeoutError", message: "Payment provider timed out", code: "ETIMEDOUT" },
  },
  {
    ...base("payment-503", 30, "3333333333333333", "http_response", "error"),
    links: [{ eventId: "payment-timeout", relation: "propagated", kind: "explicit" }],
    attributes: { "http.response.status_code": 503 },
  },
];

export const validationFailureEvents: ErrorGraphEventInput[] = [
  base("users-request", 10, "1111111111111111", "http_request", "info"),
  {
    ...base("users-validation", 20, "2222222222222222", "validation_error", "error"),
    parentSpanId: "1111111111111111",
    source: { file: "src/users-schema.ts", function: "validateCreateUser", line: 14 },
    error: { type: "ValidationError", message: "email is invalid", code: "422" },
  },
  {
    ...base("users-422", 30, "3333333333333333", "http_response", "error"),
    links: [{ eventId: "users-validation", relation: "propagated", kind: "explicit" }],
    attributes: { "http.response.status_code": 422 },
  },
];

export const cascadingDeadlockEvents: ErrorGraphEventInput[] = [
  base("gateway-request", 10, "1111111111111111", "http_request", "info"),
  {
    ...base("inventory-call", 20, "2222222222222222", "function_call", "info"),
    parentSpanId: "1111111111111111",
    service: { name: "inventory", environment: "test" },
  },
  {
    ...base("inventory-deadlock", 30, "3333333333333333", "database_query", "error"),
    parentSpanId: "2222222222222222",
    service: { name: "inventory-db", environment: "test" },
    error: { type: "PostgresError", message: "deadlock detected", code: "40P01" },
  },
  {
    ...base("inventory-error", 40, "2222222222222222", "exception", "error"),
    service: { name: "inventory", environment: "test" },
    links: [{ eventId: "inventory-deadlock", relation: "caused", kind: "explicit" }],
    error: { type: "InventoryError", message: "Inventory reservation failed" },
  },
  {
    ...base("orders-error", 50, "4444444444444444", "exception", "error"),
    service: { name: "orders", environment: "test" },
    links: [{ eventId: "inventory-error", relation: "propagated", kind: "explicit" }],
    error: { type: "OrdersError", message: "Order creation failed" },
  },
  {
    ...base("gateway-500", 60, "5555555555555555", "http_response", "error"),
    links: [{ eventId: "orders-error", relation: "propagated", kind: "explicit" }],
    attributes: { "http.response.status_code": 500 },
  },
];
