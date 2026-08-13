/**
 * Error types used across the API boundary.
 *
 * The public contract for every error is a stable `code` plus a safe,
 * human-readable `message`. Internal details — stack traces, SQL text,
 * connection strings, and secret-shaped values — must never reach a client.
 */

export type ErrorCode =
  | "validation_error"
  | "unauthorized"
  | "not_found"
  | "rate_limited"
  | "queue_full"
  | "payload_too_large"
  | "storage_unavailable"
  | "internal_error";

export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;

  constructor(statusCode: number, code: ErrorCode, message: string) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class ValidationError extends HttpError {
  constructor(message: string) {
    super(400, "validation_error", message);
    this.name = "ValidationError";
  }
}

export class UnauthorizedError extends HttpError {
  constructor(message = "Unauthorized") {
    super(401, "unauthorized", message);
    this.name = "UnauthorizedError";
  }
}

export class NotFoundError extends HttpError {
  constructor(message = "Not found") {
    super(404, "not_found", message);
    this.name = "NotFoundError";
  }
}

export class QueueFullError extends HttpError {
  constructor(message = "Ingestion queue is full") {
    super(429, "queue_full", message);
    this.name = "QueueFullError";
  }
}

/**
 * A storage failure whose message is intentionally generic. The underlying
 * cause (a Postgres error, a connection string, SQL text) is carried on
 * `cause` for server-side logging only and is never serialized to clients.
 */
export class StorageError extends Error {
  override readonly cause: unknown;

  constructor(cause: unknown) {
    super("Storage is temporarily unavailable");
    this.name = "StorageError";
    this.cause = cause;
  }
}
