import { describe, expect, it } from "vitest";
import { MAX_BATCH_SIZE, MAX_EVENT_BYTES } from "@error-graph/shared";
import { initErrorGraph } from "./index.js";

describe("browser init", () => {
  it("rejects a missing endpoint", () => {
    expect(() => initErrorGraph({ serviceName: "demo-web" } as never)).toThrow();
  });

  it("rejects an empty service name", () => {
    expect(() =>
      initErrorGraph({ endpoint: "https://collect.example.test/v1/events", serviceName: "  " }),
    ).toThrow();
  });

  it("applies safe defaults", () => {
    const client = initErrorGraph({
      endpoint: "https://collect.example.test/v1/events",
      serviceName: "demo-web",
      patchGlobalFetch: false,
    });
    expect(client.config.flushIntervalMs).toBe(3000);
    expect(client.config.maxBatchSize).toBe(50);
    expect(client.config.maxQueueSize).toBe(1000);
    expect(client.config.maxEventBytes).toBe(MAX_EVENT_BYTES);
    expect(client.config.propagateSameOrigin).toBe(true);
    expect(client.config.captureErrors).toBe(false);
    expect(client.config.captureUnhandledRejections).toBe(false);
    expect(client.config.captureConsole).toBe(false);
    expect(client.config.captureUserActions).toBe(false);
  });

  it("clamps batch and queue sizes into safe bounds", () => {
    const client = initErrorGraph({
      endpoint: "https://collect.example.test/v1/events",
      serviceName: "demo-web",
      maxBatchSize: 10_000,
      maxQueueSize: 0,
      patchGlobalFetch: false,
    });
    expect(client.config.maxBatchSize).toBe(MAX_BATCH_SIZE);
    expect(client.config.maxQueueSize).toBe(1);
  });

  it("exposes a client with the expected surface", () => {
    const client = initErrorGraph({
      endpoint: "https://collect.example.test/v1/events",
      serviceName: "demo-web",
      patchGlobalFetch: false,
    });
    expect(typeof client.capture).toBe("function");
    expect(typeof client.captureException).toBe("function");
    expect(typeof client.captureMessage).toBe("function");
    expect(typeof client.captureUserAction).toBe("function");
    expect(typeof client.flush).toBe("function");
    expect(typeof client.stop).toBe("function");
  });
});
