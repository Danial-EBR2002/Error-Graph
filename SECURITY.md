# Security policy

## Reporting

Do not open public issues for vulnerabilities or include captured production telemetry. Use GitHub private vulnerability reporting for this repository. Include affected versions, impact, reproduction, and mitigation if known.

## Supported versions

Until the first stable release, only the latest `main` revision receives security fixes.

## Security model

Telemetry is untrusted. Error Graph validates and redacts before storage, scopes every query to an authenticated project, limits batches and payloads, and never executes captured content. Ingest keys are intentionally write-only and must not grant dashboard reads. Use TLS and unique secrets outside local development.

The local Compose defaults are explicitly development-only. They are not production credentials or a production deployment profile. Disable `ERROR_GRAPH_ALLOW_DEMO`, set an exact `ERROR_GRAPH_CORS_ORIGINS` allowlist, rotate both API keys, and terminate TLS before any non-local deployment.
