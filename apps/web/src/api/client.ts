import { createTraceContext, errorGraphEventSchema, formatTraceparent } from "@error-graph/shared";
import type { AgentContext } from "@error-graph/ai-context";
import type { ErrorGraph, ErrorGraphEvent, RootCauseResult } from "@error-graph/shared";
import type { IncidentDetail, IncidentSummary, TimelineEntry } from "./types";

export class ApiError extends Error {
  readonly status: number;
  readonly url: string;

  constructor(message: string, status: number, url: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.url = url;
  }
}

export interface ApiClientConfig {
  baseUrl: string;
  getReadKey: () => string | null;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}

export interface ApiClient {
  listIncidents(): Promise<IncidentSummary[]>;
  getIncident(id: string): Promise<IncidentDetail>;
  getGraph(id: string): Promise<ErrorGraph>;
  getRootCause(id: string): Promise<RootCauseResult>;
  getTimeline(id: string): Promise<TimelineEntry[]>;
  getEvents(id: string): Promise<ErrorGraphEvent[]>;
  getAgentContext(id: string): Promise<AgentContext>;
  triggerDemo(): Promise<{ accepted: true; count: number }>;
}

export function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

export function createApiClient(config: ApiClientConfig): ApiClient {
  const fetchFn = config.fetchFn ?? globalThis.fetch.bind(globalThis);

  async function requestJson<T>(path: string, init: RequestInit = {}): Promise<T> {
    const key = config.getReadKey();
    if (!key) throw new ApiError("Missing read API key", 401, path);
    const url = joinUrl(config.baseUrl, path);
    const controller = new AbortController();
    const timer = config.timeoutMs
      ? setTimeout(() => controller.abort(), config.timeoutMs)
      : undefined;
    let response: Response;
    try {
      response = await fetchFn(url, {
        ...init,
        method: init.method ?? "GET",
        headers: {
          Accept: "application/json",
          Authorization: ["Bearer", key].join(" "),
          ...init.headers,
        },
        signal: controller.signal,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Network error";
      throw new ApiError(message, 0, url);
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new ApiError(
        text || `Request failed with status ${response.status}`,
        response.status,
        url,
      );
    }
    return (await response.json()) as T;
  }

  return {
    async listIncidents(): Promise<IncidentSummary[]> {
      const body = await requestJson<unknown>("/api/incidents");
      const list = Array.isArray(body)
        ? body
        : (body as { incidents?: unknown } | null | undefined)?.incidents;
      if (!Array.isArray(list))
        throw new ApiError("Unexpected incidents payload", 502, "/api/incidents");
      return list as IncidentSummary[];
    },
    getIncident: (id) => requestJson<IncidentDetail>(`/api/incidents/${encodeURIComponent(id)}`),
    getGraph: (id) => requestJson<ErrorGraph>(`/api/incidents/${encodeURIComponent(id)}/graph`),
    getRootCause: (id) =>
      requestJson<RootCauseResult>(`/api/incidents/${encodeURIComponent(id)}/root-cause`),
    async getTimeline(id): Promise<TimelineEntry[]> {
      const body = await requestJson<unknown>(`/api/incidents/${encodeURIComponent(id)}/timeline`);
      const timeline = Array.isArray(body)
        ? body
        : (body as { timeline?: unknown } | null | undefined)?.timeline;
      if (!Array.isArray(timeline))
        throw new ApiError("Unexpected timeline payload", 502, `/api/incidents/${id}/timeline`);
      return timeline as TimelineEntry[];
    },
    async getEvents(id): Promise<ErrorGraphEvent[]> {
      const body = await requestJson<unknown>(`/api/incidents/${encodeURIComponent(id)}/events`);
      const events = Array.isArray(body)
        ? body
        : (body as { events?: unknown } | null | undefined)?.events;
      if (!Array.isArray(events))
        throw new ApiError("Unexpected events payload", 502, `/api/incidents/${id}/events`);
      const result = errorGraphEventSchema.array().safeParse(events);
      if (!result.success)
        throw new ApiError("Invalid event payload", 502, `/api/incidents/${id}/events`);
      return result.data;
    },
    getAgentContext: (id) =>
      requestJson<AgentContext>(`/api/incidents/${encodeURIComponent(id)}/agent-context`),
    triggerDemo: () =>
      requestJson<{ accepted: true; count: number }>("/api/demo/trigger", {
        method: "POST",
        headers: { traceparent: formatTraceparent(createTraceContext()) },
      }),
  };
}
