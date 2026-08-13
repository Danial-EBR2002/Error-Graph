# Instrumentation

Error Graph uses W3C Trace Context. Browser and Node SDKs inject `traceparent` into allowed requests and emit canonical events asynchronously. Instrumentation must use bounded buffers and fail open: collector downtime must not break the monitored application.

Browser origins are allowlisted with `ERROR_GRAPH_CORS_ORIGINS` (comma-separated). The API permits only the headers needed by the SDK and dashboard: `Authorization`, `Content-Type`, and `Traceparent`. Wildcard origins are rejected; CORS is not a substitute for the separate ingest/read keys.

Capture only data needed to explain failures. Prefer routes, field names, types, validation outcomes, source locations, and hashes over request bodies or user values. Configure additional sensitive field names for your domain.
