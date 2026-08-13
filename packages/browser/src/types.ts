import type { ErrorGraphEvent, ErrorGraphEventInput } from "@error-graph/shared";
import type { ConsoleLevel, EventListenerTarget } from "./hooks.js";

export interface EventSender {
  (batch: ErrorGraphEvent[]): Promise<void>;
}

/** A capture input where the SDK fills in ids, timestamps, service, and trace fields when absent. */
export type CaptureInput = Omit<
  ErrorGraphEventInput,
  "eventId" | "timestamp" | "service" | "traceId" | "spanId"
> &
  Partial<Pick<ErrorGraphEventInput, "eventId" | "timestamp" | "service" | "traceId" | "spanId">>;

export interface BrowserInitOptions {
  /** Collector ingestion endpoint, e.g. `https://collect.example.test/v1/events`. */
  endpoint: string;
  /** Name of the instrumented service. */
  serviceName: string;
  serviceVersion?: string;
  environment?: string;
  /** Stable session identifier shared across emitted events. */
  sessionId?: string;

  /** Auto-flush interval in milliseconds. Defaults to 3000; `0` disables auto-flush. */
  flushIntervalMs?: number;
  /** Maximum events per outbound batch. Clamped to `[1, MAX_BATCH_SIZE]`. */
  maxBatchSize?: number;
  /** Maximum queued events before the oldest are dropped. Defaults to 1000. */
  maxQueueSize?: number;
  /** Maximum serialized bytes per event; oversized events are dropped. */
  maxEventBytes?: number;

  /** Custom transport. Defaults to a JSON `POST` to `endpoint`. */
  send?: EventSender;
  /** Extra request headers (e.g. authorization) for the default transport. */
  headers?: Record<string, string>;
  /** Additional sensitive attribute keys to redact. */
  sensitiveKeys?: string[];

  /** Underlying fetch implementation to wrap/propagate through. */
  fetchImpl?: typeof fetch;
  /** Replace `globalThis.fetch` with the instrumented wrapper. Defaults to true. */
  patchGlobalFetch?: boolean;
  /** Propagate W3C `traceparent` on instrumented fetch calls. Defaults to true. */
  propagateFetch?: boolean;
  /** Origins/hosts to propagate to; `"*"` allows all. Defaults to same-origin only. */
  propagateTo?: string[];
  /** Propagate to same-origin requests. Defaults to true. */
  propagateSameOrigin?: boolean;
  /** The application's own origin, used for same-origin matching (defaults to `location.origin`). */
  origin?: string;

  captureErrors?: boolean;
  captureUnhandledRejections?: boolean;
  captureConsole?: boolean;
  captureConsoleLevels?: ConsoleLevel[];
  captureUserActions?: boolean;

  /** Event target for global hooks (defaults to `window`/`globalThis`). */
  target?: EventListenerTarget;
  sampled?: boolean;
}

export interface ResolvedBrowserOptions {
  endpoint: string;
  serviceName: string;
  serviceVersion?: string;
  environment?: string;
  sessionId?: string;
  flushIntervalMs: number;
  maxBatchSize: number;
  maxQueueSize: number;
  maxEventBytes: number;
  headers: Record<string, string>;
  sensitiveKeys: string[];
  fetchImpl: typeof fetch;
  patchGlobalFetch: boolean;
  propagateFetch: boolean;
  propagateTo: string[];
  propagateSameOrigin: boolean;
  origin?: string;
  captureErrors: boolean;
  captureUnhandledRejections: boolean;
  captureConsole: boolean;
  captureConsoleLevels: ConsoleLevel[];
  captureUserActions: boolean;
  sampled: boolean;
  target?: EventListenerTarget;
}
