import { MAX_BATCH_SIZE, MAX_EVENT_BYTES } from "@error-graph/shared";
import { sha256 } from "./crypto.js";

export interface RateLimitConfig {
  max: number;
  timeWindowMs: number;
}

export interface ApiConfig {
  host: string;
  port: number;
  projectId: string;
  /** SHA-256 hex digest of the ingest key. Plaintext is never retained. */
  ingestKeyHash: string;
  /** SHA-256 hex digest of the read key. Plaintext is never retained. */
  readKeyHash: string;
  allowDemo: boolean;
  databaseUrl: string | undefined;
  maxBodyBytes: number;
  maxEventBytes: number;
  maxBatchSize: number;
  /** Maximum age of an event before it is rejected (0 disables the bound). */
  maxPastAgeMs: number;
  /** Maximum allowed clock skew into the future (0 disables the bound). */
  maxFutureSkewMs: number;
  rateLimit: RateLimitConfig;
  queueMaxSize: number;
  /** Browser origins allowed to call the API. CORS is never authorization. */
  corsOrigins: string[];
}

const DEFAULT_PROJECT_ID = "00000000-0000-4000-8000-000000000001";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Expected a positive integer, received: ${value}`);
  }
  return parsed;
}

function parseNonNegativeInt(value: string | undefined, fallback: number): number {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new Error(`Expected a non-negative integer, received: ${value}`);
  }
  return parsed;
}

function requireSecret(value: string | undefined, name: string): string {
  if (!value || value.length === 0) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function parseOrigins(value: string | undefined): string[] {
  const origins = (value ?? "http://localhost:3000")
    .split(",")
    .map((origin) => origin.trim().replace(/\/$/, ""))
    .filter(Boolean);
  if (origins.includes("*")) throw new Error("ERROR_GRAPH_CORS_ORIGINS must not use a wildcard");
  return [...new Set(origins)];
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ApiConfig {
  const ingestKey = requireSecret(env["ERROR_GRAPH_INGEST_KEY"], "ERROR_GRAPH_INGEST_KEY");
  const readKey = requireSecret(env["ERROR_GRAPH_READ_KEY"], "ERROR_GRAPH_READ_KEY");
  return {
    host: env["HOST"] ?? "0.0.0.0",
    port: parsePositiveInt(env["PORT"], 4000),
    projectId: env["ERROR_GRAPH_PROJECT_ID"] ?? DEFAULT_PROJECT_ID,
    ingestKeyHash: sha256(ingestKey),
    readKeyHash: sha256(readKey),
    allowDemo: env["ERROR_GRAPH_ALLOW_DEMO"] === "true",
    databaseUrl: env["DATABASE_URL"] || undefined,
    maxBodyBytes: parsePositiveInt(env["ERROR_GRAPH_MAX_BODY_BYTES"], 1024 * 1024),
    maxEventBytes: parsePositiveInt(env["ERROR_GRAPH_MAX_EVENT_BYTES"], MAX_EVENT_BYTES),
    maxBatchSize: Math.min(
      parsePositiveInt(env["ERROR_GRAPH_MAX_BATCH_SIZE"], MAX_BATCH_SIZE),
      MAX_BATCH_SIZE,
    ),
    maxPastAgeMs: parseNonNegativeInt(env["ERROR_GRAPH_MAX_PAST_AGE_MS"], 7 * DAY),
    maxFutureSkewMs: parseNonNegativeInt(env["ERROR_GRAPH_MAX_FUTURE_SKEW_MS"], 5 * MINUTE),
    rateLimit: {
      max: parsePositiveInt(env["ERROR_GRAPH_RATE_LIMIT_MAX"], 1000),
      timeWindowMs: parsePositiveInt(env["ERROR_GRAPH_RATE_LIMIT_WINDOW_MS"], MINUTE),
    },
    queueMaxSize: parsePositiveInt(env["ERROR_GRAPH_QUEUE_MAX_SIZE"], 1000),
    corsOrigins: parseOrigins(env["ERROR_GRAPH_CORS_ORIGINS"]),
  };
}
