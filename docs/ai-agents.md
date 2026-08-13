# AI-agent context

`GET /api/incidents/:id/agent-context` returns a compact artifact derived from the normalized graph: summary, root-cause candidate, confidence, causal path, affected files, related propagated errors, category, fingerprint, and evidence.

Serialized UTF-8 byte measurement is included for controlled comparisons. Error Graph does not claim token savings without measuring the same incident inputs with a named tokenizer.
