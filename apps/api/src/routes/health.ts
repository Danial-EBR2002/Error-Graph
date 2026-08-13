import type { FastifyInstance } from "fastify";

export function registerHealthRoutes(app: FastifyInstance): void {
  app.get("/health", { config: { rateLimit: false } }, () => ({
    status: "ok",
    service: "error-graph-api",
  }));
}
