import { describe, expect, it, vi } from "vitest";
import { ApiError, createApiClient, joinUrl } from "./client";

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  } as unknown as Response;
}

const validEvent = {
  eventId: "evt_1",
  timestamp: "2025-01-01T12:00:00.000Z",
  service: { name: "svc" },
  eventType: "exception",
  severity: "error",
};

describe("joinUrl", () => {
  it("joins a base URL and path without duplicate slashes", () => {
    expect(joinUrl("http://localhost:4000", "/api/incidents")).toBe(
      "http://localhost:4000/api/incidents",
    );
    expect(joinUrl("http://localhost:4000/", "/api/incidents")).toBe(
      "http://localhost:4000/api/incidents",
    );
  });
});

describe("createApiClient", () => {
  it("sends the read key as a bearer token and parses the incident list", async () => {
    const payload = [{ id: "a", title: "boom" }];
    const fetchFn = ((_url: string, init?: RequestInit) => {
      expect(init?.method).toBe("GET");
      expect((init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer mykey");
      return Promise.resolve(jsonResponse(payload));
    }) as typeof fetch;

    const client = createApiClient({
      baseUrl: "http://localhost:4000",
      getReadKey: () => "mykey",
      fetchFn,
    });
    const result = await client.listIncidents();
    expect(result).toEqual(payload);
  });

  it("unwraps an object-enveloped incident list", async () => {
    const payload = [{ id: "a", title: "boom" }];
    const fetchFn = (() => Promise.resolve(jsonResponse({ incidents: payload }))) as typeof fetch;
    const client = createApiClient({
      baseUrl: "http://localhost:4000",
      getReadKey: () => "k",
      fetchFn,
    });
    await expect(client.listIncidents()).resolves.toEqual(payload);
  });

  it("rejects with a 401 ApiError when no read key is configured", async () => {
    const client = createApiClient({ baseUrl: "http://localhost:4000", getReadKey: () => null });
    await expect(client.listIncidents()).rejects.toMatchObject({ status: 401 });
  });

  it("rejects with an ApiError carrying the status and body on failure", async () => {
    const fetchFn = (() =>
      Promise.resolve({
        ok: false,
        status: 500,
        text: () => Promise.resolve("boom"),
      } as unknown as Response)) as typeof fetch;
    const client = createApiClient({
      baseUrl: "http://localhost:4000",
      getReadKey: () => "k",
      fetchFn,
    });
    await expect(client.listIncidents()).rejects.toMatchObject({ status: 500, message: "boom" });
    expect(ApiError.prototype instanceof Error).toBe(true);
  });

  it("validates the events payload against the shared schema", async () => {
    const fetchFn = (() => Promise.resolve(jsonResponse([validEvent]))) as typeof fetch;
    const client = createApiClient({
      baseUrl: "http://localhost:4000",
      getReadKey: () => "k",
      fetchFn,
    });
    await expect(client.getEvents("inc-1")).resolves.toEqual([validEvent]);
  });

  it("rejects malformed events with an ApiError", async () => {
    const fetchFn = (() => Promise.resolve(jsonResponse([{ eventId: "evt_1" }]))) as typeof fetch;
    const client = createApiClient({
      baseUrl: "http://localhost:4000",
      getReadKey: () => "k",
      fetchFn,
    });
    await expect(client.getEvents("inc-1")).rejects.toMatchObject({ status: 502 });
  });

  it("unwraps the events envelope", async () => {
    const fetchFn = (() => Promise.resolve(jsonResponse({ events: [validEvent] }))) as typeof fetch;
    const client = createApiClient({
      baseUrl: "http://localhost:4000",
      getReadKey: () => "k",
      fetchFn,
    });
    await expect(client.getEvents("inc-1")).resolves.toEqual([validEvent]);
  });

  const validTimelineEntry = {
    eventId: "evt_1",
    timestamp: "2025-01-01T12:00:00.000Z",
    service: "svc",
    eventType: "exception",
    severity: "error",
    status: "failed",
    failureRole: "root_cause",
  };

  it("unwraps the timeline envelope", async () => {
    const fetchFn = (() =>
      Promise.resolve(jsonResponse({ timeline: [validTimelineEntry] }))) as typeof fetch;
    const client = createApiClient({
      baseUrl: "http://localhost:4000",
      getReadKey: () => "k",
      fetchFn,
    });
    await expect(client.getTimeline("inc-1")).resolves.toEqual([validTimelineEntry]);
  });

  it("rejects a malformed timeline payload with an ApiError", async () => {
    const fetchFn = (() => Promise.resolve(jsonResponse({ nope: true }))) as typeof fetch;
    const client = createApiClient({
      baseUrl: "http://localhost:4000",
      getReadKey: () => "k",
      fetchFn,
    });
    await expect(client.getTimeline("inc-1")).rejects.toMatchObject({ status: 502 });
  });

  it("triggers the guarded demo with a W3C traceparent", async () => {
    const fetchFn = vi.fn((_url: string, init?: RequestInit) => {
      expect(init?.method).toBe("POST");
      const headers = init?.headers as Record<string, string>;
      expect(headers["Authorization"]).toBe("Bearer k");
      expect(headers["traceparent"]).toMatch(/^00-[0-9a-f]{32}-[0-9a-f]{16}-01$/);
      return Promise.resolve(jsonResponse({ accepted: true, count: 3 }, 202));
    }) as typeof fetch;
    const client = createApiClient({
      baseUrl: "http://localhost:4000",
      getReadKey: () => "k",
      fetchFn,
    });

    await expect(client.triggerDemo()).resolves.toEqual({ accepted: true, count: 3 });
  });
});
