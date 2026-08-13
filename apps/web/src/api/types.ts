import type { AgentContext } from "@error-graph/ai-context";
import type {
  ErrorGraph,
  ErrorGraphEvent,
  FailureAnalysis,
  RootCauseResult,
} from "@error-graph/shared";

/**
 * Wire shape of `GET /api/incidents` summaries. Mirrors the API's
 * `IncidentSummary` (no `projectId`; the root cause field is named
 * `primaryRootCause`, not `primaryService`).
 */
export interface IncidentSummary {
  id: string;
  fingerprint: string;
  title: string;
  status: "open" | "resolved";
  category: string;
  primaryRootCause: string;
  rootCauseConfidence: number;
  firstSeen: string;
  lastSeen: string;
  occurrences: number;
}

/** Wire shape of `GET /api/incidents/:id`. A summary plus the failure analysis. */
export interface IncidentDetail extends IncidentSummary {
  analysis: FailureAnalysis;
}

/** Wire shape of `GET /api/incidents/:id/timeline` entries. */
export interface TimelineEntry {
  eventId: string;
  timestamp: string;
  service: string;
  eventType: string;
  severity: string;
  status: "normal" | "warning" | "failed";
  failureRole: string;
}

export type { AgentContext, ErrorGraph, ErrorGraphEvent, FailureAnalysis, RootCauseResult };
