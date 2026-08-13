import { describe, expect, it } from "vitest";
import { createChildSpan, createTraceContext, extractTraceparent } from "./trace.js";

const VALID = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";

describe("traceparent extraction", () => {
  it("extracts from a plain header record", () => {
    const context = extractTraceparent({ traceparent: VALID });
    expect(context).toEqual({
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      spanId: "00f067aa0ba902b7",
      sampled: true,
    });
  });

  it("extracts from a Headers object", () => {
    const headers = new Headers({ traceparent: VALID });
    expect(extractTraceparent(headers)?.traceId).toBe("4bf92f3577b34da6a3ce929d0e0e4736");
  });

  it("extracts from a Map", () => {
    const map = new Map<string, string>([["traceparent", VALID]]);
    expect(extractTraceparent(map)?.spanId).toBe("00f067aa0ba902b7");
  });

  it("returns undefined for missing or invalid values", () => {
    expect(extractTraceparent({})).toBeUndefined();
    expect(extractTraceparent({ traceparent: "not-a-traceparent" })).toBeUndefined();
    expect(extractTraceparent(undefined)).toBeUndefined();
  });

  it("reports an unsampled flag as sampled: false", () => {
    const context = extractTraceparent({
      traceparent: "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-00",
    });
    expect(context?.sampled).toBe(false);
  });
});

describe("trace context creation", () => {
  it("creates a valid trace context", () => {
    const context = createTraceContext();
    expect(context.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(context.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(context.sampled).toBe(true);
  });

  it("derives a child span sharing the trace id", () => {
    const parent = createTraceContext();
    const child = createChildSpan(parent);
    expect(child.traceId).toBe(parent.traceId);
    expect(child.parentSpanId).toBe(parent.spanId);
    expect(child.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(child.spanId).not.toBe(parent.spanId);
  });
});
