import { eventBatchSchema, redactTelemetry } from "@error-graph/shared";
import type { ErrorGraphEventInput } from "@error-graph/shared";
import type { ApiConfig } from "./config.js";
import { ValidationError } from "./errors.js";

function byteLength(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

function summarizeZodIssue(issue: { path: PropertyKey[]; message: string }): string {
  const path = issue.path.map(String).join(".");
  return path ? `${path}: ${issue.message}` : issue.message;
}

/**
 * Strictly validates the raw request body against the canonical batch schema
 * and enforces body/batch/event size limits and the timestamp window.
 * Returns the parsed, still-unredacted input events.
 */
export function validateBatchBody(body: unknown, config: ApiConfig): ErrorGraphEventInput[] {
  const parsed = eventBatchSchema.safeParse(body);
  if (!parsed.success) {
    const detail = parsed.error.issues.slice(0, 3).map(summarizeZodIssue).join("; ");
    throw new ValidationError(`Invalid event batch: ${detail}`);
  }
  const { events } = parsed.data;
  if (events.length > config.maxBatchSize) {
    throw new ValidationError(`Batch exceeds the maximum of ${config.maxBatchSize} events`);
  }
  for (const event of events) {
    if (byteLength(event) > config.maxEventBytes) {
      throw new ValidationError(
        `Event ${event.eventId} exceeds the maximum size of ${config.maxEventBytes} bytes`,
      );
    }
    enforceTimestampWindow(event, config);
  }
  return events;
}

export function enforceTimestampWindow(
  event: { eventId: string; timestamp: string },
  config: ApiConfig,
): void {
  const timestamp = Date.parse(event.timestamp);
  if (!Number.isFinite(timestamp)) {
    throw new ValidationError(`Event ${event.eventId} has an invalid timestamp`);
  }
  const now = Date.now();
  if (config.maxFutureSkewMs > 0 && timestamp - now > config.maxFutureSkewMs) {
    throw new ValidationError(`Event ${event.eventId} timestamp is too far in the future`);
  }
  if (config.maxPastAgeMs > 0 && now - timestamp > config.maxPastAgeMs) {
    throw new ValidationError(`Event ${event.eventId} timestamp is too old`);
  }
}

/**
 * Recursively redacts secret-shaped values and sensitive keys before anything
 * is queued or persisted. Redaction is idempotent and is applied again inside
 * the processor as defense in depth.
 */
export function redactEvents(events: ErrorGraphEventInput[]): ErrorGraphEventInput[] {
  return events.map((event) => redactTelemetry(event) as ErrorGraphEventInput);
}
