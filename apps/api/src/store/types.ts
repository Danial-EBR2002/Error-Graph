import type { AgentContext } from "@error-graph/ai-context";
import type {
  EdgeRelation,
  ErrorGraph,
  ErrorGraphEvent,
  EventType,
  FailureAnalysis,
  FailureRole,
  GraphLayer,
  RootCauseResult,
  Severity,
} from "@error-graph/shared";

/** Everything the processor derives from one accepted batch. */
export interface ProcessedBatch {
  fingerprint: string;
  title: string;
  category: string;
  primaryRootCause: string;
  rootCauseConfidence: number;
  firstSeen: string;
  lastSeen: string;
  analysis: FailureAnalysis;
  events: ErrorGraphEvent[];
}

export interface UpsertResult {
  id: string;
  occurrences: number;
  created: boolean;
}

export interface IncidentSummary {
  id: string;
  fingerprint: string;
  title: string;
  category: string;
  status: "open" | "resolved";
  primaryRootCause: string;
  rootCauseConfidence: number;
  firstSeen: string;
  lastSeen: string;
  occurrences: number;
}

export interface IncidentDetail extends IncidentSummary {
  analysis: FailureAnalysis;
}

export interface TimelineEntry {
  eventId: string;
  timestamp: string;
  service: string;
  eventType: EventType;
  severity: Severity;
  status: "normal" | "warning" | "failed";
  failureRole: FailureRole;
}

export interface ListOptions {
  limit?: number;
  offset?: number;
}

/**
 * Storage boundary owned by the domain, implemented by persistence adapters.
 * Every method is scoped by an explicit `projectId` that originates from
 * authenticated credentials — never from telemetry payloads.
 */
export interface IncidentStore {
  recordIncident(projectId: string, batch: ProcessedBatch): Promise<UpsertResult>;
  listIncidents(projectId: string, options?: ListOptions): Promise<IncidentSummary[]>;
  getIncident(projectId: string, incidentId: string): Promise<IncidentDetail | undefined>;
  getGraph(projectId: string, incidentId: string): Promise<ErrorGraph | undefined>;
  getRootCause(projectId: string, incidentId: string): Promise<RootCauseResult | undefined>;
  getTimeline(projectId: string, incidentId: string): Promise<TimelineEntry[] | undefined>;
  getEvents(projectId: string, incidentId: string): Promise<ErrorGraphEvent[] | undefined>;
  getAgentContext(projectId: string, incidentId: string): Promise<AgentContext | undefined>;
  close(): Promise<void>;
}

/** Relational graph-node row, mirroring `graph_nodes` in 001_init.sql. */
export interface StoredNode {
  nodeId: string;
  nodeType: EventType;
  serviceName: string;
  layer: GraphLayer;
  occurredAt: string;
  status: "normal" | "warning" | "failed";
  failureRole: FailureRole;
  rootCauseProbability: number | null;
  metadata: Record<string, unknown>;
}

/** Relational graph-edge row, mirroring `graph_edges` in 001_init.sql. */
export interface StoredEdge {
  edgeId: string;
  sourceNodeId: string;
  targetNodeId: string;
  relation: EdgeRelation;
  correlationConfidence: number;
  causalConfidence: number;
  evidence: string[];
  provenance: "explicit" | "trace_context" | "request_context" | "message_context";
}
