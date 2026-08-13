import type { FastifyInstance } from "fastify";
import type { ApiConfig } from "../config.js";
import { requireReadKey } from "../auth.js";
import type { BoundedQueue } from "../queue.js";
import { Pool } from "pg";
import { parseTraceparent } from "@error-graph/shared";
import { executeDatabaseConstraintDemo } from "./demo-database.js";

/**
 * Development-only trigger. Registered ONLY when `allowDemo` is explicitly
 * true; otherwise the route does not exist and returns Fastify's 404.
 * Exercises the real ingestion + analysis path.
 */
export function registerDemoRoutes(
  app: FastifyInstance,
  config: ApiConfig,
  queue: BoundedQueue,
): void {
  if (!config.allowDemo) return;
  app.post("/api/demo/trigger", { preHandler: [requireReadKey] }, async (request, reply) => {
    if (!config.databaseUrl) {
      return reply.status(503).send({ error: "Database-backed demo is unavailable" });
    }
    const traceHeader = request.headers["traceparent"];
    const incomingTrace = parseTraceparent(
      Array.isArray(traceHeader) ? traceHeader[0] : traceHeader,
    );
    const pool = new Pool({ connectionString: config.databaseUrl });
    let events;
    try {
      events = await executeDatabaseConstraintDemo(pool, new Date(), incomingTrace);
    } finally {
      await pool.end();
    }
    queue.enqueue({ projectId: config.projectId, events });
    return reply.status(202).send({ accepted: true, count: events.length });
  });
}
