# Contributing

Thank you for improving Error Graph. Start with an issue for behavior or public contract changes.

## Development

Requirements: Node.js 20+, npm 10+, Docker Desktop for the PostgreSQL integration path.

```bash
npm ci
npm run check
docker compose up --build
```

Keep domain dependencies one-directional, add a failing test before production behavior, and never use timestamp proximity alone as causal evidence. New automated conclusions need confidence and evidence. Do not submit real production telemetry, credentials, or personal data in fixtures.

Use Conventional Commit-style subjects. Public package changes should be release-note ready; a changeset workflow will be added before the first published package.
