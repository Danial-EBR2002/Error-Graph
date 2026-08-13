import { createAgentContext } from "@error-graph/ai-context";
import { analyzeCorrelatedFailures, normalizeEvents } from "@error-graph/graph-engine";
import { redactTelemetry } from "@error-graph/shared";
import type { ErrorGraphEvent, ErrorGraphEventInput, FailureAnalysis } from "@error-graph/shared";
import type { IncidentStore, ProcessedBatch, UpsertResult } from "./store/types.js";

/**
 * Redacts raw input events and normalizes them into the canonical, sorted,
 * deduplicated form. Redaction is applied again here (defense in depth) even
 * though the ingest route already redacts before enqueueing.
 */
export function redactAndNormalize(inputs: ErrorGraphEventInput[]): ErrorGraphEvent[] {
  const redacted = inputs.map((event) => redactTelemetry(event) as ErrorGraphEventInput);
  return normalizeEvents(redacted);
}

/** Deterministic, evidence-backed title derived from the root-cause node. */
export function buildTitle(analysis: FailureAnalysis): string {
  const root = analysis.graph.nodes.find((node) => node.id === analysis.rootCause.primaryRootCause);
  const source = root?.metadata["source"] as { function?: string } | undefined;
  const error = root?.metadata["error"] as { type?: string; message?: string } | undefined;
  const cause =
    error?.type ??
    error?.message ??
    source?.function ??
    root?.type ??
    analysis.classification.category;
  return `${root?.service ?? "unknown"} failed: ${cause}`;
}

export interface ProcessBatchResult {
  recorded: boolean;
  results: UpsertResult[];
}

const FAILED_SEVERITIES = new Set(["error", "critical"]);

/**
 * The single-process worker path: redact -> normalize -> analyze -> fingerprint
 * -> context -> atomically store. Produces a real incident grouped by
 * fingerprint; no results are hardcoded.
 */
export async function processBatch(
  store: IncidentStore,
  projectId: string,
  inputs: ErrorGraphEventInput[],
): Promise<ProcessBatchResult> {
  const events = redactAndNormalize(inputs);
  const hasFailure = events.some(
    (event) => FAILED_SEVERITIES.has(event.severity) || event.error !== undefined,
  );
  if (!hasFailure) return { recorded: false, results: [] };

  const results: UpsertResult[] = [];
  for (const correlated of analyzeCorrelatedFailures(events)) {
    const { analysis } = correlated;
    createAgentContext("processing", analysis);
    const firstSeen = correlated.events[0]?.timestamp;
    const lastSeen = correlated.events[correlated.events.length - 1]?.timestamp;
    if (!firstSeen || !lastSeen) throw new Error("Cannot process an empty correlated execution");
    const batch: ProcessedBatch = {
      fingerprint: analysis.fingerprint,
      title: buildTitle(analysis),
      category: analysis.classification.category,
      primaryRootCause: analysis.rootCause.primaryRootCause,
      rootCauseConfidence: analysis.rootCause.confidence,
      firstSeen,
      lastSeen,
      analysis,
      events: correlated.events,
    };
    results.push(await store.recordIncident(projectId, batch));
  }
  return { recorded: results.length > 0, results };
}
