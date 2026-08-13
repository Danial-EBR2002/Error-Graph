import type { FastifyInstance } from "fastify";
import type { ApiConfig } from "../config.js";
import { requireIngestKey } from "../auth.js";
import type { BoundedQueue } from "../queue.js";
import { redactEvents, validateBatchBody } from "../validation.js";

export function registerIngestRoute(
  app: FastifyInstance,
  config: ApiConfig,
  queue: BoundedQueue,
): void {
  app.post("/v1/events", { preHandler: [requireIngestKey] }, async (request, reply) => {
    const events = validateBatchBody(request.body, config);
    // Redact before the batch ever enters the queue so a memory snapshot of
    // queued work cannot leak secrets.
    const redacted = redactEvents(events);
    queue.enqueue({ projectId: config.projectId, events: redacted });
    return reply.status(202).send({ accepted: true, count: events.length });
  });
}
