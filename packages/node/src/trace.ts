import type { TraceContext } from "@error-graph/shared";
import {
  createTraceContext as createSharedTraceContext,
  parseTraceparent,
  randomHex,
} from "@error-graph/shared";

/** Supported shapes for incoming request headers carrying W3C trace context. */
export type TraceHeaders =
  | Record<string, string | string[] | undefined>
  | Headers
  | Map<string, string | string[] | undefined>;

/** Extracts the W3C `traceparent` header value and parses it into a trace context. */
export function extractTraceparent(headers: TraceHeaders | undefined): TraceContext | undefined {
  if (headers === undefined) return undefined;
  let value: string | string[] | undefined;
  if (
    typeof headers === "object" &&
    headers !== null &&
    typeof (headers as { get?: unknown }).get === "function"
  ) {
    value =
      (headers as { get(name: string): string | string[] | null | undefined }).get("traceparent") ??
      undefined;
  } else if (typeof headers === "object" && headers !== null) {
    value = (headers as Record<string, string | string[] | undefined>)["traceparent"];
  } else {
    return undefined;
  }
  return parseTraceparent(Array.isArray(value) ? value[0] : value);
}

/** Creates a fresh W3C trace context. */
export function createTraceContext(sampled = true): TraceContext {
  return createSharedTraceContext(undefined, sampled);
}

/** Derives a child span from a parent context, returning the new span id and the parent span id. */
export function createChildSpan(parent: TraceContext): TraceContext & { parentSpanId: string } {
  return {
    traceId: parent.traceId,
    spanId: randomHex(8),
    parentSpanId: parent.spanId,
    sampled: parent.sampled,
  };
}
