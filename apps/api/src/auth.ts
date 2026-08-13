import type { FastifyRequest } from "fastify";
import type { ApiConfig } from "./config.js";
import { secureHashEquals } from "./crypto.js";
import { UnauthorizedError } from "./errors.js";

export function extractBearerKey(request: FastifyRequest): string | undefined {
  const header = request.headers.authorization;
  if (!header) return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim() || undefined;
}

function requireKey(expectedHash: string, request: FastifyRequest): void {
  const key = extractBearerKey(request);
  if (!key || !secureHashEquals(expectedHash, key)) {
    throw new UnauthorizedError();
  }
}

/**
 * Write-only ingest boundary: only the project ingest key is accepted here.
 * Ingest keys must never grant dashboard reads.
 */
export function requireIngestKey(request: FastifyRequest): Promise<void> {
  const config = request.server.appConfig;
  requireKey(config.ingestKeyHash, request);
  return Promise.resolve();
}

/** Read boundary: only the separate project read key is accepted. */
export function requireReadKey(request: FastifyRequest): Promise<void> {
  const config = request.server.appConfig;
  requireKey(config.readKeyHash, request);
  return Promise.resolve();
}

declare module "fastify" {
  interface FastifyInstance {
    appConfig: ApiConfig;
  }
}
