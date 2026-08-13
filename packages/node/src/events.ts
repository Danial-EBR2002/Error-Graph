import type { ErrorGraphEventInput, Severity } from "@error-graph/shared";
import { randomHex } from "@error-graph/shared";
import { createTraceContext } from "./trace.js";

export interface ServiceIdentity {
  name: string;
  version?: string;
  environment?: string;
}

/** Trace linkage for an event: a span plus, optionally, the parent span it descends from. */
export interface SpanLink {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  sampled?: boolean;
}

export interface RequestEventOptions {
  eventId?: string;
  service: ServiceIdentity;
  trace?: SpanLink;
  requestId?: string;
  sessionId?: string;
  method?: string;
  /** Full URL; only the path is retained so query strings never leak into telemetry. */
  url?: string;
  /** Route pattern, e.g. `/users/:id`. */
  route?: string;
  /** Optional header subset; sensitive values are redacted before sending. */
  headers?: Record<string, string>;
  source?: ErrorGraphEventInput["source"];
  attributes?: Record<string, unknown>;
  timestamp?: string;
}

export interface ResponseEventOptions {
  eventId?: string;
  service: ServiceIdentity;
  trace?: SpanLink;
  requestId?: string;
  method?: string;
  url?: string;
  route?: string;
  statusCode?: number;
  durationMs?: number;
  attributes?: Record<string, unknown>;
  timestamp?: string;
}

export interface ExceptionEventOptions {
  eventId?: string;
  service: ServiceIdentity;
  trace?: SpanLink;
  requestId?: string;
  error: unknown;
  source?: ErrorGraphEventInput["source"];
  attributes?: Record<string, unknown>;
  links?: ErrorGraphEventInput["links"];
  severity?: Severity;
  timestamp?: string;
}

export function createRequestEvent(options: RequestEventOptions): ErrorGraphEventInput {
  const trace: SpanLink = options.trace ?? createTraceContext();
  const path = options.url !== undefined ? urlPath(options.url) : undefined;
  return {
    eventId: options.eventId ?? `evt_${randomHex(16)}`,
    timestamp: options.timestamp ?? new Date().toISOString(),
    traceId: trace.traceId,
    spanId: trace.spanId,
    ...(trace.parentSpanId !== undefined ? { parentSpanId: trace.parentSpanId } : {}),
    ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    ...(options.sessionId !== undefined ? { sessionId: options.sessionId } : {}),
    service: toService(options.service),
    ...(options.source !== undefined ? { source: options.source } : {}),
    eventType: "http_request",
    severity: "info",
    attributes: {
      ...(options.method !== undefined ? { "http.request.method": options.method } : {}),
      ...(path !== undefined ? { "url.path": path } : {}),
      ...(options.route !== undefined ? { "url.route": options.route } : {}),
      ...(options.headers !== undefined ? { headers: options.headers } : {}),
      ...(options.attributes ?? {}),
    },
  };
}

export function createResponseEvent(options: ResponseEventOptions): ErrorGraphEventInput {
  const trace: SpanLink = options.trace ?? createTraceContext();
  const path = options.url !== undefined ? urlPath(options.url) : undefined;
  return {
    eventId: options.eventId ?? `evt_${randomHex(16)}`,
    timestamp: options.timestamp ?? new Date().toISOString(),
    traceId: trace.traceId,
    spanId: trace.spanId,
    ...(trace.parentSpanId !== undefined ? { parentSpanId: trace.parentSpanId } : {}),
    ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    service: toService(options.service),
    eventType: "http_response",
    severity: severityForStatus(options.statusCode),
    attributes: {
      ...(options.method !== undefined ? { "http.request.method": options.method } : {}),
      ...(path !== undefined ? { "url.path": path } : {}),
      ...(options.route !== undefined ? { "url.route": options.route } : {}),
      ...(options.statusCode !== undefined
        ? { "http.response.status_code": options.statusCode }
        : {}),
      ...(options.durationMs !== undefined ? { duration_ms: options.durationMs } : {}),
      ...(options.attributes ?? {}),
    },
  };
}

export function createExceptionEvent(options: ExceptionEventOptions): ErrorGraphEventInput {
  const trace: SpanLink = options.trace ?? createTraceContext();
  return {
    eventId: options.eventId ?? `evt_${randomHex(16)}`,
    timestamp: options.timestamp ?? new Date().toISOString(),
    traceId: trace.traceId,
    spanId: trace.spanId,
    ...(trace.parentSpanId !== undefined ? { parentSpanId: trace.parentSpanId } : {}),
    ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    service: toService(options.service),
    ...(options.source !== undefined ? { source: options.source } : {}),
    eventType: "exception",
    severity: options.severity ?? "error",
    error: normalizeError(options.error),
    ...(options.attributes !== undefined ? { attributes: options.attributes } : {}),
    ...(options.links !== undefined ? { links: options.links } : {}),
  };
}

function toService(service: ServiceIdentity): ErrorGraphEventInput["service"] {
  return {
    name: service.name,
    ...(service.version !== undefined ? { version: service.version } : {}),
    ...(service.environment !== undefined ? { environment: service.environment } : {}),
  };
}

function urlPath(value: string): string | undefined {
  try {
    return new URL(value).pathname;
  } catch {
    return value.split("?")[0] ?? undefined;
  }
}

function severityForStatus(status: number | undefined): Severity {
  if (status === undefined) return "info";
  if (status >= 500) return "error";
  if (status >= 400) return "warning";
  return "info";
}

function normalizeError(error: unknown): { type?: string; message?: string; stack?: string } {
  if (error instanceof Error) {
    return {
      type: error.name,
      message: error.message,
      ...(error.stack !== undefined ? { stack: error.stack } : {}),
    };
  }
  if (typeof error === "string") return { message: error };
  if (error === undefined) return {};
  return { message: safeStringify(error) };
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
