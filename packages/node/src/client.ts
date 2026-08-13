import type { ErrorGraphEvent, ErrorGraphEventInput, Severity } from "@error-graph/shared";
import {
  MAX_BATCH_SIZE,
  MAX_EVENT_BYTES,
  errorGraphEventSchema,
  randomHex,
  redactTelemetry,
} from "@error-graph/shared";
import { createTraceContext } from "./trace.js";
import { createDefaultSender } from "./transport.js";
import type { CaptureInput, EventSender, NodeInitOptions, ResolvedNodeOptions } from "./types.js";

const DEFAULT_FLUSH_INTERVAL_MS = 3000;
const DEFAULT_MAX_BATCH_SIZE = 50;
const DEFAULT_MAX_QUEUE_SIZE = 1000;

export class ErrorGraphNodeClient {
  private readonly options: ResolvedNodeOptions;
  private readonly send: EventSender;
  private queue: ErrorGraphEvent[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(options: NodeInitOptions) {
    this.options = resolveOptions(options);
    this.send =
      options.send ??
      createDefaultSender({
        endpoint: this.options.endpoint,
        headers: this.options.headers,
        fetchImpl: this.options.fetchImpl,
      });
  }

  get config(): ResolvedNodeOptions {
    return this.options;
  }

  get queuedCount(): number {
    return this.queue.length;
  }

  capture(input: CaptureInput): void {
    if (this.disposed) return;
    const event = this.buildEvent(input);
    if (!event) return;
    if (this.queue.length >= this.options.maxQueueSize) this.queue.shift();
    this.queue.push(event);
    this.ensureTimer();
  }

  captureException(
    error: unknown,
    context: {
      attributes?: Record<string, unknown>;
      source?: ErrorGraphEventInput["source"];
      severity?: Severity;
    } = {},
  ): void {
    this.capture({
      eventType: "exception",
      severity: context.severity ?? "error",
      error: normalizeError(error),
      ...(context.source !== undefined ? { source: context.source } : {}),
      ...(context.attributes !== undefined ? { attributes: context.attributes } : {}),
    });
  }

  captureMessage(message: string, severity: Severity = "info"): void {
    this.capture({ eventType: "log", severity, attributes: { message: message.slice(0, 8192) } });
  }

  async flush(): Promise<void> {
    if (this.queue.length === 0) return;
    const events = this.queue.splice(0);
    for (const batch of chunk(events, this.options.maxBatchSize)) {
      await this.safeSend(batch);
    }
  }

  async stop(): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    await this.flush();
  }

  private buildEvent(input: CaptureInput): ErrorGraphEvent | undefined {
    const trace =
      input.traceId !== undefined
        ? { traceId: input.traceId, spanId: input.spanId ?? randomHex(8) }
        : createTraceContext(this.options.sampled);
    const merged: ErrorGraphEventInput = {
      eventId: input.eventId ?? `evt_${randomHex(16)}`,
      timestamp: input.timestamp ?? new Date().toISOString(),
      traceId: trace.traceId,
      spanId: trace.spanId,
      ...(input.parentSpanId !== undefined ? { parentSpanId: input.parentSpanId } : {}),
      ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
      ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
      ...(input.messageId !== undefined ? { messageId: input.messageId } : {}),
      service: input.service ?? this.service(),
      ...(input.runtime !== undefined ? { runtime: input.runtime } : {}),
      ...(input.source !== undefined ? { source: input.source } : {}),
      eventType: input.eventType,
      severity: input.severity,
      ...(input.error !== undefined ? { error: input.error } : {}),
      ...(input.attributes !== undefined ? { attributes: input.attributes } : {}),
      ...(input.sanitizedContext !== undefined ? { sanitizedContext: input.sanitizedContext } : {}),
      ...(input.links !== undefined ? { links: input.links } : {}),
      ...(input.sourceRevision !== undefined ? { sourceRevision: input.sourceRevision } : {}),
    };
    const redacted = redactTelemetry(merged, { sensitiveKeys: this.options.sensitiveKeys });
    const parsed = errorGraphEventSchema.safeParse(redacted);
    if (!parsed.success) return undefined;
    if (byteLength(parsed.data) > this.options.maxEventBytes) return undefined;
    return parsed.data;
  }

  private service(): ErrorGraphEventInput["service"] {
    return {
      name: this.options.serviceName,
      ...(this.options.serviceVersion !== undefined
        ? { version: this.options.serviceVersion }
        : {}),
      ...(this.options.environment !== undefined ? { environment: this.options.environment } : {}),
    };
  }

  private ensureTimer(): void {
    if (this.timer !== undefined || this.options.flushIntervalMs <= 0) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.flush();
    }, this.options.flushIntervalMs);
  }

  private async safeSend(batch: ErrorGraphEvent[]): Promise<void> {
    try {
      await this.send(batch);
    } catch {
      // Fail open: collector downtime must never break the monitored app.
    }
  }
}

export function initErrorGraph(options: NodeInitOptions): ErrorGraphNodeClient {
  return new ErrorGraphNodeClient(options);
}

function resolveOptions(input: NodeInitOptions): ResolvedNodeOptions {
  const endpoint = input.endpoint.trim();
  const serviceName = input.serviceName.trim();
  if (!endpoint) throw new TypeError("Error Graph node: endpoint is required");
  if (!serviceName) throw new TypeError("Error Graph node: serviceName is required");
  return {
    endpoint,
    serviceName,
    ...(input.serviceVersion !== undefined ? { serviceVersion: input.serviceVersion } : {}),
    ...(input.environment !== undefined ? { environment: input.environment } : {}),
    flushIntervalMs: clampInt(
      input.flushIntervalMs,
      0,
      Number.MAX_SAFE_INTEGER,
      DEFAULT_FLUSH_INTERVAL_MS,
    ),
    maxBatchSize: clampInt(input.maxBatchSize, 1, MAX_BATCH_SIZE, DEFAULT_MAX_BATCH_SIZE),
    maxQueueSize: clampInt(input.maxQueueSize, 1, Number.MAX_SAFE_INTEGER, DEFAULT_MAX_QUEUE_SIZE),
    maxEventBytes: clampInt(input.maxEventBytes, 1, Number.MAX_SAFE_INTEGER, MAX_EVENT_BYTES),
    headers: { ...(input.headers ?? {}) },
    sensitiveKeys: [...(input.sensitiveKeys ?? [])],
    fetchImpl: input.fetchImpl ?? globalThis.fetch,
    sampled: input.sampled ?? true,
  };
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  const clamped = Math.max(min, Math.min(max, Math.trunc(value)));
  return Number.isFinite(clamped) ? clamped : fallback;
}

function byteLength(event: ErrorGraphEvent): number {
  return new TextEncoder().encode(JSON.stringify(event)).byteLength;
}

function chunk<T>(items: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size)
    result.push(items.slice(index, index + size));
  return result;
}

function normalizeError(error: unknown): { type?: string; message?: string; stack?: string } {
  if (error instanceof Error) {
    return {
      type: error.name,
      message: error.message,
      ...(error.stack !== undefined ? { stack: error.stack } : {}),
    };
  }
  if (typeof error === "string") return { message: error };
  if (error === undefined) return {};
  return { message: safeStringify(error) };
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}
