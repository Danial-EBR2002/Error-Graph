import { describe, expect, it } from "vitest";
import {
  createTraceContext,
  eventBatchSchema,
  formatTraceparent,
  parseTraceparent,
} from "./index.js";

const baseEvent = {
  eventId: "evt_1",
  timestamp: "2025-01-01T00:00:00.000Z",
  service: { name: "api" },
  eventType: "exception",
  severity: "error",
};

describe("canonical event schema", () => {
  it("accepts a strict canonical event", () => {
    expect(eventBatchSchema.parse({ events: [baseEvent] }).events).toHaveLength(1);
  });

  it("rejects oversized batches", () => {
    expect(() =>
      eventBatchSchema.parse({ events: Array.from({ length: 101 }, () => baseEvent) }),
    ).toThrow();
  });

  it("rejects unknown top-level fields", () => {
    expect(() => eventBatchSchema.parse({ events: [{ ...baseEvent, injected: true }] })).toThrow();
  });

  it("round-trips valid W3C trace context and rejects all-zero identifiers", () => {
    const context = createTraceContext("11111111111111111111111111111111", true);

    expect(parseTraceparent(formatTraceparent(context))).toEqual(context);
    expect(
      parseTraceparent("00-00000000000000000000000000000000-1111111111111111-01"),
    ).toBeUndefined();
  });
});
