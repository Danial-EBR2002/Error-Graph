# Privacy

Treat telemetry as sensitive and attacker-controlled. Recursive redaction masks common credential keys and secret-shaped values before persistence, bounds nesting, and handles cycles. Add project-specific rules for domain identifiers and regulated data.

Do not collect full bodies by default. Do not send passwords, cookies, authorization headers, payment details, private keys, or raw personal records. Redaction is defense in depth, not permission to over-collect. Define retention and deletion policies before production use.

The dashboard keeps its read key in session storage, not persistent local storage. Local Compose credentials and demo mode are development conveniences only. For any non-local deployment, use unique keys, disable the demo route, configure an exact CORS origin allowlist, terminate TLS, and define retention/deletion procedures.
