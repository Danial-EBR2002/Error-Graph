import Fastify from "fastify";
import type { FastifyBaseLogger, FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import rateLimit from "@fastify/rate-limit";
import type { ApiConfig } from "./config.js";
import { HttpError, StorageError } from "./errors.js";
import { BoundedQueue } from "./queue.js";
import { processBatch } from "./processor.js";
import { MemoryIncidentStore } from "./store/memory.js";
import { PostgresIncidentStore } from "./store/postgres.js";
import type { IncidentStore } from "./store/types.js";
import { registerHealthRoutes } from "./routes/health.js";
import { registerIngestRoute } from "./routes/ingest.js";
import { registerIncidentRoutes } from "./routes/incidents.js";
import { registerDemoRoutes } from "./routes/demo.js";

export interface AppDependencies {
  config: ApiConfig;
  store?: IncidentStore;
  logger?: FastifyBaseLogger | boolean;
}

export interface BuiltApp {
  app: FastifyInstance;
  queue: BoundedQueue;
  store: IncidentStore;
}

function resolveStore(config: ApiConfig, store: IncidentStore | undefined): IncidentStore {
  if (store) return store;
  if (config.databaseUrl)
    return new PostgresIncidentStore({ connectionString: config.databaseUrl });
  return new MemoryIncidentStore();
}

function statusCodeOf(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const value = (error as { statusCode?: unknown }).statusCode;
  return typeof value === "number" ? value : undefined;
}

/**
 * Central error handler. Responses never include stack traces, SQL text,
 * connection strings, or secret-shaped values. Storage failures are logged
 * server-side with their cause but answered with a generic message.
 */
function errorHandler(error: unknown, request: FastifyRequest, reply: FastifyReply): void {
  if (error instanceof HttpError) {
    void reply
      .status(error.statusCode)
      .send({ error: { code: error.code, message: error.message } });
    return;
  }
  if (error instanceof StorageError) {
    request.log.error({ err: error.cause }, "Storage failure");
    void reply.status(503).send({ error: { code: "storage_unavailable", message: error.message } });
    return;
  }
  const statusCode = statusCodeOf(error);
  if (statusCode === 413) {
    void reply
      .status(413)
      .send({ error: { code: "payload_too_large", message: "Request body is too large" } });
    return;
  }
  if (statusCode === 429) {
    void reply.status(429).send({ error: { code: "rate_limited", message: "Too many requests" } });
    return;
  }
  if (statusCode !== undefined && statusCode >= 400 && statusCode < 500) {
    void reply
      .status(statusCode)
      .send({ error: { code: "validation_error", message: "Invalid request" } });
    return;
  }
  request.log.error({ err: error }, "Unhandled API error");
  void reply
    .status(500)
    .send({ error: { code: "internal_error", message: "Internal server error" } });
}

function registerCors(app: FastifyInstance, origins: readonly string[]): void {
  const allowed = new Set(origins);
  app.addHook("onRequest", async (request, reply) => {
    const origin = request.headers.origin;
    if (!origin || !allowed.has(origin)) return;
    void reply.header("Access-Control-Allow-Origin", origin);
    void reply.header("Vary", "Origin");
    void reply.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
    void reply.header("Access-Control-Allow-Headers", "Authorization,Content-Type,Traceparent");
    void reply.header("Access-Control-Max-Age", "600");
  });
  app.options("*", { config: { rateLimit: false } }, async (_request, reply) =>
    reply.status(204).send(),
  );
}

export async function buildApp(deps: AppDependencies): Promise<BuiltApp> {
  const { config } = deps;
  const store = resolveStore(config, deps.store);
  const app = Fastify({
    bodyLimit: config.maxBodyBytes,
    logger: deps.logger ?? false,
  });
  app.decorate("appConfig", config);

  await app.register(rateLimit, {
    max: config.rateLimit.max,
    timeWindow: config.rateLimit.timeWindowMs,
  });
  registerCors(app, config.corsOrigins);

  const queue = new BoundedQueue(
    async (job) => {
      await processBatch(store, job.projectId, job.events);
    },
    config.queueMaxSize,
    app.log,
  );

  app.setErrorHandler(errorHandler);
  app.setNotFoundHandler((_request, reply) =>
    reply.status(404).send({ error: { code: "not_found", message: "Route not found" } }),
  );

  registerHealthRoutes(app);
  registerIngestRoute(app, config, queue);
  registerIncidentRoutes(app, config, store);
  registerDemoRoutes(app, config, queue);

  app.addHook("onClose", async () => {
    await queue.stop();
    await store.close();
  });

  return { app, queue, store };
}
