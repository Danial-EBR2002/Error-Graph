import type { ErrorGraphEvent, ErrorGraphEventInput } from "@error-graph/shared";

export interface EventSender {
  (batch: ErrorGraphEvent[]): Promise<void>;
}

/** A capture input where the SDK fills in ids, timestamps, service, and trace fields when absent. */
export type CaptureInput = Omit<
  ErrorGraphEventInput,
  "eventId" | "timestamp" | "service" | "traceId" | "spanId"
> &
  Partial<Pick<ErrorGraphEventInput, "eventId" | "timestamp" | "service" | "traceId" | "spanId">>;

export interface NodeInitOptions {
  /** Collector ingestion endpoint, e.g. `https://collect.example.test/v1/events`. */
  endpoint: string;
  /** Name of the instrumented service. */
  serviceName: string;
  serviceVersion?: string;
  environment?: string;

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

  /** Underlying fetch implementation for the default transport. */
  fetchImpl?: typeof fetch;
  sampled?: boolean;
}

export interface ResolvedNodeOptions {
  endpoint: string;
  serviceName: string;
  serviceVersion?: string;
  environment?: string;
  flushIntervalMs: number;
  maxBatchSize: number;
  maxQueueSize: number;
  maxEventBytes: number;
  headers: Record<string, string>;
  sensitiveKeys: string[];
  fetchImpl: typeof fetch;
  sampled: boolean;
}
