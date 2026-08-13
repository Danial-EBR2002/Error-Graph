import { describe, expect, it, vi } from "vitest";
import { errorGraphEventSchema } from "@error-graph/shared";
import type { ErrorGraphEvent } from "@error-graph/shared";
import { initErrorGraph } from "./index.js";
import type { EventSender } from "./index.js";

function makeClient(overrides: Record<string, unknown> = {}) {
  const send = vi.fn<EventSender>(async () => {});
  const client = initErrorGraph({
    endpoint: "https://collect.example.test/v1/events",
    serviceName: "demo-web",
    patchGlobalFetch: false,
    propagateFetch: false,
    flushIntervalMs: 60_000,
    send,
    ...overrides,
  });
  return { client, send };
}

const sentEvents = (send: ReturnType<typeof vi.fn>) =>
  send.mock.calls.map((call) => call[0] as ErrorGraphEvent[]).flat();

describe("bounded async batching", () => {
  it("queues events without sending immediately", () => {
    const { client, send } = makeClient();
    client.capture({ eventType: "log", severity: "info" });
    client.capture({ eventType: "log", severity: "info" });
    expect(client.queuedCount).toBe(2);
    expect(send).not.toHaveBeenCalled();
  });

  it("flushes all queued events as one batch and emits valid canonical events", async () => {
    const { client, send } = makeClient();
    client.capture({ eventType: "log", severity: "info", attributes: { message: "hello" } });
    client.capture({ eventType: "exception", severity: "error" });
    await client.flush();
    expect(send).toHaveBeenCalledTimes(1);
    const batch = send.mock.calls[0]?.[0] as ErrorGraphEvent[];
    expect(batch).toHaveLength(2);
    for (const event of batch) {
      const parsed = errorGraphEventSchema.safeParse(event);
      expect(parsed.success).toBe(true);
      expect(event.service.name).toBe("demo-web");
      expect(event.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(event.spanId).toMatch(/^[0-9a-f]{16}$/);
      expect(event.timestamp).toBeTruthy();
    }
  });

  it("splits the queue into bounded batches of maxBatchSize", async () => {
    const { client, send } = makeClient({ maxBatchSize: 2 });
    for (let index = 0; index < 5; index += 1) {
      client.capture({ eventType: "log", severity: "info", attributes: { index } });
    }
    await client.flush();
    expect(send).toHaveBeenCalledTimes(3);
    const sizes = send.mock.calls.map((call) => call[0].length);
    expect(sizes).toEqual([2, 2, 1]);
  });

  it("bounds the queue by dropping the oldest events without throwing", async () => {
    const { client, send } = makeClient({ maxQueueSize: 3 });
    for (let index = 0; index < 5; index += 1) {
      client.capture({ eventType: "log", severity: "info", attributes: { index } });
    }
    expect(client.queuedCount).toBe(3);
    await client.flush();
    const events = sentEvents(send);
    expect(events).toHaveLength(3);
    const indexes = events.map((event) => (event.attributes as { index: number }).index);
    expect(indexes).toEqual([2, 3, 4]);
  });

  it("drops oversized events at the payload limit", async () => {
    const { client, send } = makeClient({ maxEventBytes: 500 });
    client.capture({
      eventType: "log",
      severity: "info",
      attributes: { blob: "x".repeat(4000) },
    });
    client.capture({ eventType: "log", severity: "info", attributes: { ok: true } });
    await client.flush();
    const events = sentEvents(send);
    expect(events).toHaveLength(1);
    expect(events[0]?.attributes).toEqual({ ok: true });
  });

  it("silently drops invalid events instead of throwing", () => {
    const { client } = makeClient();
    expect(() =>
      client.capture({ eventType: "not_a_type", severity: "info" } as never),
    ).not.toThrow();
    expect(client.queuedCount).toBe(0);
  });

  it("auto-flushes on the configured interval", async () => {
    vi.useFakeTimers();
    try {
      const { client, send } = makeClient({ flushIntervalMs: 1000 });
      client.capture({ eventType: "log", severity: "info" });
      expect(send).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1000);
      expect(send).toHaveBeenCalledTimes(1);
      await client.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("non-blocking send failure", () => {
  it("resolves flush() when the transport rejects", async () => {
    const send = vi.fn<EventSender>(() => Promise.reject(new Error("collector down")));
    const client = initErrorGraph({
      endpoint: "https://collect.example.test/v1/events",
      serviceName: "demo-web",
      patchGlobalFetch: false,
      propagateFetch: false,
      flushIntervalMs: 60_000,
      send,
    });
    client.capture({ eventType: "log", severity: "info" });
    await expect(client.flush()).resolves.toBeUndefined();
  });

  it("resolves flush() when the transport throws synchronously", async () => {
    const send = vi.fn<EventSender>(() => {
      throw new Error("sync failure");
    });
    const client = initErrorGraph({
      endpoint: "https://collect.example.test/v1/events",
      serviceName: "demo-web",
      patchGlobalFetch: false,
      propagateFetch: false,
      flushIntervalMs: 60_000,
      send,
    });
    client.capture({ eventType: "log", severity: "info" });
    await expect(client.flush()).resolves.toBeUndefined();
  });

  it("keeps capturing after a failed flush", async () => {
    const send = vi.fn<EventSender>(() => Promise.reject(new Error("down")));
    const client = initErrorGraph({
      endpoint: "https://collect.example.test/v1/events",
      serviceName: "demo-web",
      patchGlobalFetch: false,
      propagateFetch: false,
      flushIntervalMs: 60_000,
      send,
    });
    client.capture({ eventType: "log", severity: "info" });
    await client.flush();
    expect(() => client.capture({ eventType: "log", severity: "info" })).not.toThrow();
    expect(client.queuedCount).toBe(1);
  });
});

describe("lifecycle", () => {
  it("stop() flushes remaining events, clears the timer, and ignores further captures", async () => {
    const { client, send } = makeClient();
    client.capture({ eventType: "log", severity: "info" });
    await client.stop();
    expect(send).toHaveBeenCalledTimes(1);
    client.capture({ eventType: "log", severity: "info" });
    expect(client.queuedCount).toBe(0);
    await client.stop();
    expect(send).toHaveBeenCalledTimes(1);
  });
});
