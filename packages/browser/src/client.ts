import type { ErrorGraphEvent, ErrorGraphEventInput, Severity } from "@error-graph/shared";
import {
  MAX_BATCH_SIZE,
  MAX_EVENT_BYTES,
  createTraceContext,
  errorGraphEventSchema,
  formatTraceparent,
  randomHex,
  redactTelemetry,
} from "@error-graph/shared";
import type { ConsoleLevel, EventListenerTarget } from "./hooks.js";
import {
  installConsoleHook,
  installErrorListener,
  installUnhandledRejectionListener,
  installUserActionListener,
} from "./hooks.js";
import { makeShouldPropagate, wrapFetch } from "./trace.js";
import { createDefaultSender } from "./transport.js";
import type {
  BrowserInitOptions,
  CaptureInput,
  EventSender,
  ResolvedBrowserOptions,
} from "./types.js";

const DEFAULT_FLUSH_INTERVAL_MS = 3000;
const DEFAULT_MAX_BATCH_SIZE = 50;
const DEFAULT_MAX_QUEUE_SIZE = 1000;

export class ErrorGraphBrowserClient {
  private readonly options: ResolvedBrowserOptions;
  private readonly send: EventSender;
  private queue: ErrorGraphEvent[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;
  private readonly uninstallers: Array<() => void> = [];
  private readonly traceId: string;
  private currentSpanId: string;
  private readonly sampled: boolean;

  constructor(options: BrowserInitOptions) {
    this.options = resolveOptions(options);
    const root = createTraceContext(undefined, this.options.sampled);
    this.traceId = root.traceId;
    this.currentSpanId = root.spanId;
    this.sampled = root.sampled;
    this.send =
      options.send ??
      createDefaultSender({
        endpoint: this.options.endpoint,
        headers: this.options.headers,
        fetchImpl: this.options.fetchImpl,
      });
    this.installHooks();
    this.installFetchPropagation();
  }

  get config(): ResolvedBrowserOptions {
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

  captureUserAction(action: string, attributes: Record<string, unknown> = {}): void {
    this.capture({
      eventType: "user_action",
      severity: "info",
      attributes: { action, ...attributes },
    });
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
    for (const uninstall of this.uninstallers.splice(0)) {
      try {
        uninstall();
      } catch {
        // cleanup must never throw
      }
    }
    await this.flush();
  }

  private buildEvent(input: CaptureInput): ErrorGraphEvent | undefined {
    const span = this.nextSpan();
    const merged: ErrorGraphEventInput = {
      eventId: input.eventId ?? newEventId(),
      timestamp: input.timestamp ?? new Date().toISOString(),
      traceId: input.traceId ?? span.traceId,
      spanId: input.spanId ?? span.spanId,
      ...(input.parentSpanId !== undefined
        ? { parentSpanId: input.parentSpanId }
        : span.parentSpanId !== undefined
          ? { parentSpanId: span.parentSpanId }
          : {}),
      ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
      ...(input.sessionId !== undefined
        ? { sessionId: input.sessionId }
        : this.options.sessionId !== undefined
          ? { sessionId: this.options.sessionId }
          : {}),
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

  private nextSpan(): { traceId: string; spanId: string; parentSpanId?: string } {
    const parentSpanId = this.currentSpanId;
    const spanId = randomHex(8);
    this.currentSpanId = spanId;
    return { traceId: this.traceId, spanId, parentSpanId };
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

  private installHooks(): void {
    const target = resolveTarget(this.options.target);
    if (target) {
      if (this.options.captureErrors) {
        this.uninstallers.push(
          installErrorListener(target, (info) => {
            const source =
              info.filename !== undefined || info.lineno !== undefined || info.colno !== undefined
                ? {
                    ...(info.filename !== undefined ? { file: info.filename } : {}),
                    ...(info.lineno !== undefined ? { line: info.lineno } : {}),
                    ...(info.colno !== undefined ? { column: info.colno } : {}),
                  }
                : undefined;
            this.capture({
              eventType: "exception",
              severity: "error",
              error: normalizeError(info.error ?? info.message),
              ...(source !== undefined ? { source } : {}),
            });
          }),
        );
      }
      if (this.options.captureUnhandledRejections) {
        this.uninstallers.push(
          installUnhandledRejectionListener(target, (reason) => {
            this.capture({
              eventType: "exception",
              severity: "error",
              error: normalizeError(reason),
            });
          }),
        );
      }
      if (this.options.captureUserActions) {
        this.uninstallers.push(
          installUserActionListener(target, (info) => {
            this.capture({
              eventType: "user_action",
              severity: "info",
              attributes: {
                action: info.action,
                ...(info.tag !== undefined ? { tag: info.tag } : {}),
                ...(info.id !== undefined ? { id: info.id } : {}),
                ...(info.name !== undefined ? { name: info.name } : {}),
                ...(info.label !== undefined ? { label: info.label } : {}),
              },
            });
          }),
        );
      }
    }
    if (this.options.captureConsole) {
      this.uninstallers.push(
        installConsoleHook(globalThis.console, this.options.captureConsoleLevels, (level, args) => {
          const severity: Severity =
            level === "error" ? "error" : level === "warn" ? "warning" : "info";
          const errorArg = args.find((arg) => arg instanceof Error);
          this.capture({
            eventType: "log",
            severity,
            ...(errorArg instanceof Error ? { error: normalizeError(errorArg) } : {}),
            attributes: { level, message: stringifyArgs(args) },
          });
        }),
      );
    }
  }

  private installFetchPropagation(): void {
    if (!this.options.propagateFetch) return;
    const sameOrigin = this.options.origin ?? locationOrigin();
    const wrapped = wrapFetch({
      original: this.options.fetchImpl,
      getTraceparent: () => {
        const span = this.nextSpan();
        return formatTraceparent({
          traceId: span.traceId,
          spanId: span.spanId,
          sampled: this.sampled,
        });
      },
      shouldPropagate: makeShouldPropagate({
        propagateTo: this.options.propagateTo,
        propagateSameOrigin: this.options.propagateSameOrigin,
        ...(sameOrigin !== undefined ? { sameOrigin } : {}),
      }),
    });
    if (this.options.patchGlobalFetch) {
      const g = globalThis as { fetch: typeof fetch };
      const previous = g.fetch;
      g.fetch = wrapped;
      this.uninstallers.push(() => {
        g.fetch = previous;
      });
    }
  }
}

export function initErrorGraph(options: BrowserInitOptions): ErrorGraphBrowserClient {
  return new ErrorGraphBrowserClient(options);
}

function resolveOptions(input: BrowserInitOptions): ResolvedBrowserOptions {
  const endpoint = input.endpoint.trim();
  const serviceName = input.serviceName.trim();
  if (!endpoint) throw new TypeError("Error Graph browser: endpoint is required");
  if (!serviceName) throw new TypeError("Error Graph browser: serviceName is required");
  return {
    endpoint,
    serviceName,
    ...(input.serviceVersion !== undefined ? { serviceVersion: input.serviceVersion } : {}),
    ...(input.environment !== undefined ? { environment: input.environment } : {}),
    ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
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
    patchGlobalFetch: input.patchGlobalFetch ?? true,
    propagateFetch: input.propagateFetch ?? true,
    propagateTo: [...(input.propagateTo ?? [])],
    propagateSameOrigin: input.propagateSameOrigin ?? true,
    ...(input.origin !== undefined ? { origin: input.origin } : {}),
    captureErrors: input.captureErrors ?? false,
    captureUnhandledRejections: input.captureUnhandledRejections ?? false,
    captureConsole: input.captureConsole ?? false,
    captureConsoleLevels: [
      ...(input.captureConsoleLevels ?? (["error", "warn"] as ConsoleLevel[])),
    ],
    captureUserActions: input.captureUserActions ?? false,
    sampled: input.sampled ?? true,
    ...(input.target !== undefined ? { target: input.target } : {}),
  };
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  const clamped = Math.max(min, Math.min(max, Math.trunc(value)));
  return Number.isFinite(clamped) ? clamped : fallback;
}

function resolveTarget(option: EventListenerTarget | undefined): EventListenerTarget | undefined {
  if (option) return option;
  const g = globalThis as {
    window?: EventListenerTarget;
    addEventListener?: EventListenerTarget["addEventListener"];
  };
  if (g.window) return g.window;
  if (typeof g.addEventListener === "function") return g as unknown as EventListenerTarget;
  return undefined;
}

function locationOrigin(): string | undefined {
  const location = (globalThis as { location?: { origin?: string } }).location;
  return location?.origin;
}

function newEventId(): string {
  return `evt_${randomHex(16)}`;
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

function stringifyArgs(args: unknown[]): string {
  return args
    .map((arg) => {
      if (typeof arg === "string") return arg;
      if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
      return safeStringify(arg);
    })
    .join(" ")
    .slice(0, 8192);
}
