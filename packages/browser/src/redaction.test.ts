import { describe, expect, it, vi } from "vitest";
import { REDACTED_VALUE } from "@error-graph/shared";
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

describe("privacy: avoid capturing sensitive data", () => {
  it("redacts sensitive attribute keys before sending", async () => {
    const { client, send } = makeClient();
    client.capture({
      eventType: "log",
      severity: "info",
      attributes: {
        username: "alice",
        password: "hunter2",
        authorization: "Bearer abc.def",
        cookie: "sid=123",
      },
    });
    await client.flush();
    const event = sentEvents(send)[0] as ErrorGraphEvent;
    const attributes = event.attributes as Record<string, unknown>;
    expect(attributes.password).toBe(REDACTED_VALUE);
    expect(attributes.authorization).toBe(REDACTED_VALUE);
    expect(attributes.cookie).toBe(REDACTED_VALUE);
    expect(attributes.username).toBe("alice");
  });

  it("honors additional sensitive keys from configuration", async () => {
    const { client, send } = makeClient({ sensitiveKeys: ["ssn", "card_number"] });
    client.capture({
      eventType: "log",
      severity: "info",
      attributes: { ssn: "123-45-6789", card_number: "4111", note: "safe" },
    });
    await client.flush();
    const event = sentEvents(send)[0] as ErrorGraphEvent;
    const attributes = event.attributes as Record<string, unknown>;
    expect(attributes.ssn).toBe(REDACTED_VALUE);
    expect(attributes.card_number).toBe(REDACTED_VALUE);
    expect(attributes.note).toBe("safe");
  });

  it("masks secret-shaped values inside exception messages and stacks", async () => {
    const { client, send } = makeClient();
    client.captureException(new Error("failed with token ghp_abcdefghijklmnopqrstuv"));
    await client.flush();
    const event = sentEvents(send)[0] as ErrorGraphEvent;
    expect(JSON.stringify(event)).not.toContain("ghp_");
    expect(event.error?.message).toContain("failed with token");
  });

  it("does not mutate the caller's input when redacting", async () => {
    const { client, send } = makeClient();
    const attributes = { password: "hunter2", keep: "yes" };
    client.capture({ eventType: "log", severity: "info", attributes });
    await client.flush();
    expect(attributes.password).toBe("hunter2");
    expect(send).toHaveBeenCalledTimes(1);
  });
});
