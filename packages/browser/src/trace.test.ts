import { describe, expect, it, vi } from "vitest";
import { makeShouldPropagate, wrapFetch } from "./trace.js";

const TRACEPARENT = "00-0123456789abcdef0123456789abcdef-0123456789abcdef-01";

function makeFetch() {
  return vi.fn<typeof fetch>(() => Promise.resolve(new Response("ok")));
}

const requestHeaders = (original: ReturnType<typeof makeFetch>, index = 0) => {
  const init = original.mock.calls[index]?.[1];
  return new Headers(init?.headers);
};

describe("traceparent propagation policy", () => {
  const policy = () =>
    makeShouldPropagate({
      propagateTo: ["https://api.example.com"],
      propagateSameOrigin: true,
      sameOrigin: "https://app.example.com",
    });

  it("propagates to an allowed origin and to same-origin requests", () => {
    const should = policy();
    expect(should("https://api.example.com/data")).toBe(true);
    expect(should("https://app.example.com/self")).toBe(true);
    expect(should("/api/orders")).toBe(true);
    expect(should(new URL("https://api.example.com/x"))).toBe(true);
  });

  it("does not propagate to disallowed cross-origin requests", () => {
    const should = policy();
    expect(should("https://tracker.example.net/beacon")).toBe(false);
    expect(should("https://other.example.com/x")).toBe(false);
  });

  it("honors a wildcard allowlist", () => {
    const should = makeShouldPropagate({ propagateTo: ["*"], propagateSameOrigin: false });
    expect(should("https://anywhere.example.net/x")).toBe(true);
  });
});

describe("wrapFetch traceparent injection", () => {
  it("adds a W3C traceparent header to allowed requests", async () => {
    const original = makeFetch();
    const wrapped = wrapFetch({
      original,
      getTraceparent: () => TRACEPARENT,
      shouldPropagate: makeShouldPropagate({ propagateTo: ["*"], propagateSameOrigin: false }),
    });
    await wrapped("https://api.example.com/data", { method: "POST", body: "{}" });
    expect(original).toHaveBeenCalledTimes(1);
    expect(requestHeaders(original).get("traceparent")).toBe(TRACEPARENT);
  });

  it("does not add traceparent to disallowed requests", async () => {
    const original = makeFetch();
    const wrapped = wrapFetch({
      original,
      getTraceparent: () => TRACEPARENT,
      shouldPropagate: makeShouldPropagate({
        propagateTo: ["https://api.example.com"],
        propagateSameOrigin: false,
      }),
    });
    await wrapped("https://other.example.net/x");
    expect(requestHeaders(original).get("traceparent")).toBeNull();
  });

  it("preserves an existing traceparent header", async () => {
    const original = makeFetch();
    const wrapped = wrapFetch({
      original,
      getTraceparent: () => TRACEPARENT,
      shouldPropagate: makeShouldPropagate({ propagateTo: ["*"], propagateSameOrigin: false }),
    });
    await wrapped("https://api.example.com/data", {
      headers: { traceparent: "00-ffffffffffffffffffffffffffffffff-eeeeeeeeeeeeeeee-01" },
    });
    expect(requestHeaders(original).get("traceparent")).toBe(
      "00-ffffffffffffffffffffffffffffffff-eeeeeeeeeeeeeeee-01",
    );
  });

  it("passes through the response untouched and never reads the body", async () => {
    const bodyText = "sensitive response body";
    const original = vi.fn<typeof fetch>(() => Promise.resolve(new Response(bodyText)));
    const wrapped = wrapFetch({
      original,
      getTraceparent: () => TRACEPARENT,
      shouldPropagate: makeShouldPropagate({ propagateTo: ["*"], propagateSameOrigin: false }),
    });
    const response = await wrapped("https://api.example.com/data");
    expect(response instanceof Response).toBe(true);
    // The wrapper must not consume or inspect the body; it remains readable by the caller.
    expect(await response.text()).toBe(bodyText);
  });
});
