# Error Graph architecture

## Product boundary

Error Graph consumes untrusted observability events and reconstructs an explainable causal failure graph. It complements OpenTelemetry rather than replacing collection, tracing, logs, or metrics. The MVP is a modular monolith so core reasoning remains independently testable and can later move behind durable queues without a rewrite.

## Dependency direction

```text
browser/node instrumentation -> canonical event model
                                  |
                                  v
normalization -> correlation -> graph construction -> failure analysis
                                                       |
                                                       v
storage <- incident processing <- AI context             presentation
```

Domain packages never import Fastify, React, or PostgreSQL. Presentation only consumes API contracts. Persistence adapters implement domain-owned interfaces.

## Modules

- `@error-graph/shared`: canonical Zod schemas, IDs, W3C trace context, recursive redaction, API contracts.
- `@error-graph/graph-engine`: evidence-aware correlation, graph building, deterministic classification/root-cause ranking, propagation roles, stable fingerprints.
- `@error-graph/ai-context`: compact JSON/Markdown artifacts and UTF-8 serialized-size measurement.
- `@error-graph/browser`: bounded asynchronous browser capture and `traceparent` propagation.
- `@error-graph/node`: Fastify-agnostic Node instrumentation primitives and Fastify hooks.
- `@error-graph/api`: authenticated Fastify boundaries, bounded queue, incident processor, storage adapters.
- `@error-graph/web`: React Flow incident graph with timeline, raw event, and agent context views.

## Correlation and causality

Events are grouped only by strong identifiers (`traceId`, request/message correlation IDs, or explicit links). Session and bounded temporal evidence may suggest correlation but never establishes causality by itself. Each edge stores separate `correlationConfidence` and `causalConfidence`, evidence strings, and provenance.

Explicit event links and W3C parent-span relationships create causal edges. Same-span order creates only low-confidence execution order. Root-cause ranking rewards early failed leaf/dependency nodes and exception creation signals, and penalizes nodes with failed causal ancestors or symptom/propagation signals. Every score is clamped and accompanied by evidence and alternatives.

## Processing

`POST /v1/events` validates, redacts, and enqueues a bounded batch, returning `202`. A single-process worker normalizes, correlates, analyzes, fingerprints, and atomically stores incidents and graph rows. This queue is deliberately replaceable; the MVP can lose accepted work if the process exits before persistence, a documented limitation for the next milestone.

## Security boundaries

- Separate project-scoped ingest and read/admin API keys; only SHA-256 hashes are stored.
- Strict schemas, body and batch limits, timestamp windows, rate limits, and bounded metadata depth.
- Recursive key-based redaction plus secret-pattern masking occurs before persistence.
- Project identity comes from authenticated credentials, never telemetry payloads.
- Cross-origin browser access uses an exact origin allowlist; wildcard CORS configuration is rejected.
- Dashboard data is rendered as text; captured HTML is never executed.
- PostgreSQL queries are parameterized and scoped by project ID.

## Storage

PostgreSQL is sufficient for MVP traversal and incident reads. Canonical event JSONB preserves schema evolution while indexed columns support correlation. Graph nodes/edges use relational rows and foreign keys. See `docker/postgres/001_init.sql`.

## MVP sequence

1. Canonical contracts, redaction, trace context, deterministic fixtures.
2. Correlation, graph construction, classification, root-cause ranking, fingerprinting.
3. AI context and authenticated ingestion/incident APIs.
4. Browser/Node instrumentation and real development-only demo failure.
5. Graph-first UI, PostgreSQL adapter, Compose, CI, documentation.
6. Repository-wide tests, lint, type checks, builds, and security review.

## Deliberate deferrals

Source-map symbolication, FastAPI, MCP, CLI, OpenTelemetry import, similarity search, and durable distributed processing are P1. Extension points are contracts, not placeholder endpoints or fake UI.
