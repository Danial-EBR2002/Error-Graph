# Error Graph

> Error Graph turns application failures into causal graphs. Instead of searching through disconnected logs, traces, frontend errors, and backend exceptions, developers and AI coding agents can see where a failure started, how it propagated, and which code is most likely responsible.

Error Graph is an open-source, graph-first debugging platform built on W3C Trace Context and OpenTelemetry-compatible concepts. It does not replace logs, metrics, or traces. It reconstructs the failure path those signals describe.

```text
User action -> browser request -> API -> service -> database constraint error
                                                     | ROOT CAUSE
                                                     v
                            backend error -> HTTP 500 -> UI symptom
```

## MVP capabilities

- Strict canonical event and graph schemas shared across JavaScript runtimes.
- Browser and Node instrumentation with asynchronous batching and `traceparent` propagation.
- Authenticated, bounded ingestion with recursive PII/secret redaction.
- Evidence-aware event correlation with separate correlation and causal confidence.
- Deterministic categorization, root-cause ranking, propagation labeling, and stable fingerprints.
- PostgreSQL incident/graph storage without an operationally expensive graph database.
- Interactive React Flow graph plus timeline, raw events, and compact AI-agent context.
- A development-only failure scenario that exercises the real ingestion and analysis path.

## Run locally

Requirements: Docker Desktop with Compose.

```bash
cp .env.example .env
docker compose up --build
```

- Dashboard: http://localhost:3000
- API: http://localhost:4000
- Health: http://localhost:4000/health

A development-only dashboard action generates a real PostgreSQL constraint failure. Enter the local read key, select **Trigger database failure**, then open the resulting incident to inspect its graph, timeline, raw events, root-cause evidence, and AI context. The browser sends W3C trace context to the guarded demo route so the graph includes the cross-boundary request. See [Getting started](docs/getting-started.md).

The `.env.example` credentials are local-only. Set unique keys, disable demo mode, and terminate TLS before any non-local deployment.

For source development (Node.js 20+):

```bash
npm ci
npm run check

# Dashboard — Vite dev server on http://localhost:3000:
npm run dev -w @error-graph/web

# API — build, then serve on http://localhost:4000 (in-memory store unless
# DATABASE_URL is set). The API requires its ingest/read keys:
ERROR_GRAPH_INGEST_KEY=eg_ingest_local_development \
ERROR_GRAPH_READ_KEY=eg_read_local_development \
ERROR_GRAPH_ALLOW_DEMO=true \
ERROR_GRAPH_CORS_ORIGINS=http://localhost:3000 \
npm run build -w @error-graph/api && npm run start -w @error-graph/api
```

## How causality works

Strong identifiers group observations: trace/span relationships, explicit links, request IDs, and message IDs. Temporal proximity alone never creates causality. Every edge explains its evidence and carries two values:

- `correlationConfidence`: likelihood that events belong to the same execution.
- `causalConfidence`: likelihood that the source helped produce the target.

The deterministic ranker favors the earliest concrete failed operation without a failed ancestor and penalizes transport/UI symptoms. It returns alternatives and evidence rather than claiming certainty.

## API

```http
POST /v1/events
Authorization: Bearer <ingest-key>
Content-Type: application/json

{"events":[...]}
```

Read APIs require the separate project read key:

```text
GET /api/incidents
GET /api/incidents/:id
GET /api/incidents/:id/graph
GET /api/incidents/:id/root-cause
GET /api/incidents/:id/timeline
GET /api/incidents/:id/events
GET /api/incidents/:id/agent-context
```

See [Architecture](ARCHITECTURE.md), [Getting started](docs/getting-started.md), [Concepts](docs/concepts.md), and [Privacy](docs/privacy.md).

## Project status

This repository contains the first full-stack MVP. The in-process processing queue is intentionally simple and can lose accepted-but-unpersisted work on abrupt shutdown. Durable processing, source maps, OpenTelemetry import, FastAPI, MCP, CLI, and similar-incident search are the recommended next milestone—not silently simulated features.

Apache-2.0 licensed. See [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md).
