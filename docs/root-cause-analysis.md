# Root-cause analysis

The MVP ranker is deterministic. It rewards the earliest failed event, absence of failed causal ancestors, failed descendants, concrete dependency failures, and stable error codes. It penalizes failed transports and explicitly marked visible symptoms. Scores are bounded and returned with evidence and alternatives.

The engine does not use an LLM and never treats downstream HTTP, Axios, or UI errors as the origin merely because they are visible.
