import { describe, expect, it, vi } from "vitest";
import { errorGraphEventSchema } from "@error-graph/shared";
import type { ErrorGraphEvent } from "@error-graph/shared";
import { initErrorGraph } from "./index.js";
import type { EventSender } from "./index.js";

function makeClient(overrides: Record<string, unknown> = {}) {
  const send = vi.fn<EventSender>(async () => {});
  const client = initErrorGraph({
    endpoint: "https://collect.example.test/v1/events",
    serviceName: "users-api",
    flushIntervalMs: 60_000,
    send,
    ...overrides,
  });
  return { client, send };
}

const sentEvents = (send: ReturnType<typeof vi.fn>) =>
  send.mock.calls.map((call) => call[0] as ErrorGraphEvent[]).flat();

describe("node client init", () => {
  it("requires endpoint and service name", () => {
    expect(() => initErrorGraph({ serviceName: "users-api" } as never)).toThrow();
    expect(() =>
      initErrorGraph({ endpoint: "https://collect.example.test/v1/events", serviceName: " " }),
    ).toThrow();
  });

  it("applies safe defaults", () => {
    const { client } = makeClient();
    expect(client.config.maxBatchSize).toBe(50);
    expect(client.config.maxQueueSize).toBe(1000);
    expect(client.config.maxEventBytes).toBe(64 * 1024);
  });
});

describe("node client capture and flush", () => {
  it("flushes valid canonical events", async () => {
    const { client, send } = makeClient();
    client.capture({ eventType: "log", severity: "info", attributes: { message: "hello" } });
    await client.flush();
    const events = sentEvents(send);
    expect(events).toHaveLength(1);
    expect(errorGraphEventSchema.safeParse(events[0]).success).toBe(true);
    expect(events[0]?.service.name).toBe("users-api");
    expect(events[0]?.traceId).toMatch(/^[0-9a-f]{32}$/);
  });

  it("splits into bounded batches and drops the oldest beyond the queue limit", async () => {
    const { client, send } = makeClient({ maxBatchSize: 2, maxQueueSize: 3 });
    for (let index = 0; index < 5; index += 1) {
      client.capture({ eventType: "log", severity: "info", attributes: { index } });
    }
    await client.flush();
    const sizes = send.mock.calls.map((call) => call[0].length);
    expect(sizes).toEqual([2, 1]);
    const all = sentEvents(send);
    expect(all.map((event) => (event.attributes as { index: number }).index)).toEqual([2, 3, 4]);
  });

  it("never rejects flush when the transport fails", async () => {
    const send = vi.fn<EventSender>(() => Promise.reject(new Error("down")));
    const client = initErrorGraph({
      endpoint: "https://collect.example.test/v1/events",
      serviceName: "users-api",
      flushIntervalMs: 60_000,
      send,
    });
    client.capture({ eventType: "log", severity: "info" });
    await expect(client.flush()).resolves.toBeUndefined();
  });

  it("redacts sensitive header values before sending", async () => {
    const { client, send } = makeClient();
    client.capture({
      eventType: "http_request",
      severity: "info",
      attributes: { headers: { authorization: "Bearer secret", "x-request-id": "req-1" } },
    });
    await client.flush();
    const event = sentEvents(send)[0] as ErrorGraphEvent;
    const headers = (event.attributes as { headers: Record<string, unknown> }).headers;
    expect(headers.authorization).toBe("[REDACTED]");
    expect(headers["x-request-id"]).toBe("req-1");
  });

  it("provides exception and message convenience helpers", async () => {
    const { client, send } = makeClient();
    client.captureException(new Error("boom"));
    client.captureMessage("hello");
    await client.flush();
    const events = sentEvents(send);
    expect(
      events.some((event) => event.eventType === "exception" && event.error?.message === "boom"),
    ).toBe(true);
    expect(events.some((event) => event.eventType === "log" && event.severity === "info")).toBe(
      true,
    );
  });

  it("stops cleanly and ignores further captures", async () => {
    const { client, send } = makeClient();
    client.capture({ eventType: "log", severity: "info" });
    await client.stop();
    expect(send).toHaveBeenCalledTimes(1);
    client.capture({ eventType: "log", severity: "info" });
    expect(client.queuedCount).toBe(0);
  });
});
