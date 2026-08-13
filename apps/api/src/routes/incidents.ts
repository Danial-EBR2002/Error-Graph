import type { FastifyInstance } from "fastify";
import type { ApiConfig } from "../config.js";
import { requireReadKey } from "../auth.js";
import { NotFoundError } from "../errors.js";
import type { IncidentStore } from "../store/types.js";

interface ListQuery {
  limit?: string;
  offset?: string;
}

function parseListQuery(query: unknown): { limit: number; offset: number } {
  const source = (query ?? {}) as ListQuery;
  const limit = source.limit !== undefined ? Number(source.limit) : 100;
  const offset = source.offset !== undefined ? Number(source.offset) : 0;
  return {
    limit: Number.isFinite(limit) ? Math.min(Math.max(Math.trunc(limit), 1), 500) : 100,
    offset: Number.isFinite(offset) ? Math.max(Math.trunc(offset), 0) : 0,
  };
}

export function registerIncidentRoutes(
  app: FastifyInstance,
  config: ApiConfig,
  store: IncidentStore,
): void {
  const auth = { preHandler: [requireReadKey] };
  const projectId = config.projectId;

  app.get("/api/incidents", auth, async (request) => {
    const { limit, offset } = parseListQuery(request.query);
    const incidents = await store.listIncidents(projectId, { limit, offset });
    return { incidents };
  });

  app.get("/api/incidents/:id", auth, async (request) => {
    const { id } = request.params as { id: string };
    const incident = await store.getIncident(projectId, id);
    if (!incident) throw new NotFoundError("Incident not found");
    return incident;
  });

  app.get("/api/incidents/:id/graph", auth, async (request) => {
    const { id } = request.params as { id: string };
    const graph = await store.getGraph(projectId, id);
    if (!graph) throw new NotFoundError("Incident not found");
    return graph;
  });

  app.get("/api/incidents/:id/root-cause", auth, async (request) => {
    const { id } = request.params as { id: string };
    const rootCause = await store.getRootCause(projectId, id);
    if (!rootCause) throw new NotFoundError("Incident not found");
    return rootCause;
  });

  app.get("/api/incidents/:id/timeline", auth, async (request) => {
    const { id } = request.params as { id: string };
    const timeline = await store.getTimeline(projectId, id);
    if (!timeline) throw new NotFoundError("Incident not found");
    return { timeline };
  });

  app.get("/api/incidents/:id/events", auth, async (request) => {
    const { id } = request.params as { id: string };
    const events = await store.getEvents(projectId, id);
    if (!events) throw new NotFoundError("Incident not found");
    return { events };
  });

  app.get("/api/incidents/:id/agent-context", auth, async (request) => {
    const { id } = request.params as { id: string };
    const context = await store.getAgentContext(projectId, id);
    if (!context) throw new NotFoundError("Incident not found");
    return context;
  });
}
