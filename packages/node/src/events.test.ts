import { describe, expect, it } from "vitest";
import { errorGraphEventSchema } from "@error-graph/shared";
import { createExceptionEvent, createRequestEvent, createResponseEvent } from "./events.js";
import { createChildSpan, createTraceContext } from "./trace.js";

const service = { name: "users-api", version: "1.0.0", environment: "test" };

describe("request event helper", () => {
  it("builds a valid http_request event without capturing bodies or query strings", () => {
    const trace = createTraceContext();
    const event = createRequestEvent({
      service,
      trace,
      method: "POST",
      url: "https://api.example.test/users?apiKey=secret",
      route: "/users/:id",
      requestId: "request-a",
    });
    expect(errorGraphEventSchema.safeParse(event).success).toBe(true);
    expect(event.eventType).toBe("http_request");
    expect(event.severity).toBe("info");
    expect(event.traceId).toBe(trace.traceId);
    const attributes = event.attributes as Record<string, unknown>;
    expect(attributes["http.request.method"]).toBe("POST");
    expect(attributes["url.path"]).toBe("/users");
    expect(attributes["url.route"]).toBe("/users/:id");
    expect(JSON.stringify(event)).not.toContain("apiKey");
    expect(JSON.stringify(event)).not.toContain("secret");
  });

  it("uses a derived child span and records the incoming span as parent", () => {
    const incoming = createTraceContext();
    const child = createChildSpan(incoming);
    const event = createRequestEvent({ service, trace: child });
    expect(event.parentSpanId).toBe(incoming.spanId);
    expect(event.spanId).toBe(child.spanId);
  });
});

describe("response event helper", () => {
  it("maps status codes to severity", () => {
    const trace = createTraceContext();
    expect(createResponseEvent({ service, trace, statusCode: 500 }).severity).toBe("error");
    expect(createResponseEvent({ service, trace, statusCode: 404 }).severity).toBe("warning");
    expect(createResponseEvent({ service, trace, statusCode: 200 }).severity).toBe("info");
  });

  it("includes duration, status, and shares the request trace", () => {
    const trace = createTraceContext();
    const event = createResponseEvent({ service, trace, statusCode: 200, durationMs: 42 });
    expect(event.traceId).toBe(trace.traceId);
    expect((event.attributes as Record<string, unknown>)["duration_ms"]).toBe(42);
    expect((event.attributes as Record<string, unknown>)["http.response.status_code"]).toBe(200);
    expect(errorGraphEventSchema.safeParse(event).success).toBe(true);
  });
});

describe("exception event helper", () => {
  it("normalizes an Error and links to a request", () => {
    const trace = createTraceContext();
    const request = createRequestEvent({ service, trace });
    const event = createExceptionEvent({
      service,
      trace,
      error: new TypeError("boom"),
      links: [{ eventId: request.eventId, relation: "caused", kind: "explicit" }],
    });
    expect(event.eventType).toBe("exception");
    expect(event.severity).toBe("error");
    expect(event.error?.type).toBe("TypeError");
    expect(event.error?.message).toBe("boom");
    expect(event.error?.stack).toBeTruthy();
    expect(event.links?.[0]?.eventId).toBe(request.eventId);
    expect(errorGraphEventSchema.safeParse(event).success).toBe(true);
  });
});
