import { describe, expect, it, vi } from "vitest";
import type { ErrorGraphEvent } from "@error-graph/shared";
import {
  installConsoleHook,
  installErrorListener,
  installUnhandledRejectionListener,
  installUserActionListener,
} from "./hooks.js";

class FakeTarget {
  private listeners = new Map<string, Set<(event: unknown) => void>>();
  addEventListener(type: string, listener: (event: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }
  removeEventListener(type: string, listener: (event: unknown) => void): void {
    this.listeners.get(type)?.delete(listener);
  }
  emit(type: string, event: unknown): void {
    this.listeners.get(type)?.forEach((listener) => listener(event));
  }
  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

describe("error listener", () => {
  it("invokes the handler with error details and uninstalls cleanly", () => {
    const target = new FakeTarget();
    const onError = vi.fn();
    const uninstall = installErrorListener(target, onError);
    target.emit("error", {
      message: "boom",
      error: new Error("boom"),
      filename: "app.js",
      lineno: 7,
    });
    expect(onError).toHaveBeenCalledWith({
      message: "boom",
      error: expect.any(Error),
      filename: "app.js",
      lineno: 7,
    });
    uninstall();
    expect(target.count("error")).toBe(0);
  });
});

describe("unhandled rejection listener", () => {
  it("extracts the rejection reason and uninstalls cleanly", () => {
    const target = new FakeTarget();
    const onRejection = vi.fn();
    const uninstall = installUnhandledRejectionListener(target, onRejection);
    const reason = new Error("promise rejected");
    target.emit("unhandledrejection", { reason });
    expect(onRejection).toHaveBeenCalledWith(reason);
    uninstall();
    expect(target.count("unhandledrejection")).toBe(0);
  });
});

describe("console hook", () => {
  it("captures messages without breaking the original logger", () => {
    const original = vi.fn();
    const consoleLike = { error: original, warn: vi.fn() };
    const onMessage = vi.fn();
    const uninstall = installConsoleHook(consoleLike, ["error"], onMessage);
    consoleLike.error("oops", { detail: 1 });
    expect(onMessage).toHaveBeenCalledWith("error", ["oops", { detail: 1 }]);
    expect(original).toHaveBeenCalledWith("oops", { detail: 1 });
    uninstall();
    consoleLike.error("after");
    expect(onMessage).toHaveBeenCalledTimes(1);
    expect(original).toHaveBeenCalledTimes(2);
  });

  it("ignores levels the logger does not implement", () => {
    const consoleLike = { error: vi.fn() };
    const onMessage = vi.fn();
    const uninstall = installConsoleHook(consoleLike, ["error", "warn"], onMessage);
    expect(() => uninstall()).not.toThrow();
    expect(onMessage).not.toHaveBeenCalled();
  });
});

describe("user action listener", () => {
  it("captures click and submit element identity and uninstalls cleanly", () => {
    const target = new FakeTarget();
    const onAction = vi.fn();
    const uninstall = installUserActionListener(target, onAction);
    target.emit("click", {
      target: { tagName: "BUTTON", id: "save", name: "save", getAttribute: () => "Save" },
    });
    expect(onAction).toHaveBeenCalledWith({
      action: "click",
      tag: "button",
      id: "save",
      name: "save",
      label: "Save",
    });
    target.emit("submit", { target: { tagName: "FORM", id: undefined } });
    expect(onAction).toHaveBeenCalledWith({ action: "submit", tag: "form" });
    uninstall();
    expect(target.count("click")).toBe(0);
    expect(target.count("submit")).toBe(0);
  });

  it("does not capture element text content or input values", () => {
    const target = new FakeTarget();
    const onAction = vi.fn();
    installUserActionListener(target, onAction);
    target.emit("click", {
      target: { tagName: "INPUT", id: "password", value: "hunter2", textContent: "secret" },
    });
    const captured = onAction.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(captured).not.toHaveProperty("text");
    expect(captured).not.toHaveProperty("value");
    expect(JSON.stringify(captured)).not.toContain("hunter2");
  });
});

import { initErrorGraph } from "./index.js";
import type { EventSender } from "./index.js";

const sentEvents = (send: ReturnType<typeof vi.fn>) =>
  send.mock.calls.map((call) => call[0] as ErrorGraphEvent[]).flat();

describe("client global hooks integration", () => {
  const base = {
    endpoint: "https://collect.example.test/v1/events",
    serviceName: "demo-web",
    patchGlobalFetch: false,
    propagateFetch: false,
    flushIntervalMs: 60_000,
  };

  it("does not install any hooks by default", () => {
    const target = new FakeTarget();
    initErrorGraph({ ...base, target });
    expect(target.count("error")).toBe(0);
    expect(target.count("unhandledrejection")).toBe(0);
    expect(target.count("click")).toBe(0);
  });

  it("opts into error, rejection, and user-action hooks and cleans them up on stop", async () => {
    const target = new FakeTarget();
    const send = vi.fn<EventSender>(async () => {});
    const client = initErrorGraph({
      ...base,
      target,
      send,
      captureErrors: true,
      captureUnhandledRejections: true,
      captureUserActions: true,
    });
    expect(target.count("error")).toBe(1);
    expect(target.count("unhandledrejection")).toBe(1);
    expect(target.count("click")).toBe(1);
    expect(target.count("submit")).toBe(1);

    target.emit("error", { message: "boom", error: new Error("boom") });
    target.emit("unhandledrejection", { reason: new Error("rejected") });
    target.emit("click", { target: { tagName: "BUTTON", id: "pay" } });

    await client.flush();
    const events = sentEvents(send);
    expect(
      events.some((event) => event.eventType === "exception" && event.error?.message === "boom"),
    ).toBe(true);
    expect(
      events.some(
        (event) => event.eventType === "exception" && event.error?.message === "rejected",
      ),
    ).toBe(true);
    expect(events.some((event) => event.eventType === "user_action")).toBe(true);

    await client.stop();
    expect(target.count("error")).toBe(0);
    expect(target.count("unhandledrejection")).toBe(0);
    expect(target.count("click")).toBe(0);
    expect(target.count("submit")).toBe(0);
  });

  it("captures console errors non-destructively when opted in", async () => {
    const send = vi.fn<EventSender>(async () => {});
    const originalError = console.error;
    const errorSpy = vi.fn();
    console.error = errorSpy;
    try {
      const client = initErrorGraph({
        ...base,
        send,
        captureConsole: true,
        captureConsoleLevels: ["error"],
      });
      console.error("oops", new Error("inner"));
      await client.flush();
      expect(errorSpy).toHaveBeenCalledWith("oops", expect.any(Error));
      const events = sentEvents(send);
      const logEvent = events.find(
        (event) => event.eventType === "log" && event.severity === "error",
      );
      expect(logEvent).toBeDefined();
      expect(logEvent?.error?.message).toBe("inner");
      await client.stop();
    } finally {
      console.error = originalError;
    }
  });
});
