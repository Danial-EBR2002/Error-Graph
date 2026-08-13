# Error-Graph Hermes orchestration

## Agent hierarchy

- The main Hermes session is the lead engineer and owns architecture, correlation protocols, graph-engine/root-cause algorithms, integration design, security decisions, final review, and verification.
- Delegate implementation-heavy, parallelizable work to subagents: tests/fixtures, SDKs/adapters, boilerplate, mechanical refactors, and focused implementation tasks.
- Implementation subagents are configured to use DeepSeek V4 Pro. The lead remains responsible for reviewing their changes, resolving conflicts, and running the full verification suite.
- Prefer up to three independent implementation workstreams in parallel when they do not touch the same files.

## Required workflow

1. Inspect the repository and existing conventions before editing.
2. Lead: define the design, interfaces, acceptance criteria, and file ownership.
3. Delegate bounded implementation tasks with explicit context and tests.
4. Review all delegated changes for correctness, security, compatibility, and maintainability.
5. Run relevant tests and checks before declaring work complete.
6. Do not claim success without real tool output.

## Scope discipline

- Keep changes focused and preserve existing architecture.
- Never expose secrets in source, logs, or reports.
- Avoid concurrent edits to the same files unless the lead coordinates them.
