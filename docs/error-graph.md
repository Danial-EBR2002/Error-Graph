# Failure graph

Nodes are normalized events with service, layer, source, error, status, and failure role. Edges carry a semantic relation, provenance, evidence, correlation confidence, and causal confidence. Explicit links and parent-span context are strong evidence; temporal proximity by itself creates no edge.

The graph is directed from the producing event toward its effect. This enables root-to-symptom paths and separates one causal incident from many consequential exceptions.
