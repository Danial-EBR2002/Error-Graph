# Getting started

## Local stack

```bash
cp .env.example .env
docker compose up --build
```

Open `http://localhost:3000`; the API health endpoint is at `http://localhost:4000/health`.

Send telemetry to `POST /v1/events` with `Authorization: Bearer <ingest-key>`. Read incident APIs with the separate read key.

## Trigger the development demo

The demo route exists only when `ERROR_GRAPH_ALLOW_DEMO=true` (the `.env.example` default) and authenticates with the project **read** key.

1. Open `http://localhost:3000`.
2. Enter the local read key from `.env`.
3. Select **Trigger database failure**.
4. Open the resulting incident and switch among **Graph**, **Timeline**, **Raw events**, and **AI context**.

The dashboard creates a W3C `traceparent`; the API preserves that trace relationship in the real database failure graph. The same route can be exercised directly:

```bash
curl -X POST http://localhost:4000/api/demo/trigger \
  -H "Authorization: Bearer <read-key>" \
  -H "traceparent: 00-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa-bbbbbbbbbbbbbbbb-01"
```

It returns `202` with the number of accepted events. Under the Compose PostgreSQL stack, the demo performs a real `INSERT` that violates the `demo_users` unique constraint and captures the resulting `23505` error. Without `DATABASE_URL`, the guarded demo route returns `503` rather than fabricating an incident. Open the dashboard to view the resulting incident.

Disable demo mode everywhere except local development.

## Source development

For source development use Node.js 20.19+:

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
