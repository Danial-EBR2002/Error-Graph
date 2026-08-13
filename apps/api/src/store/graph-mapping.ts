import type {
  ErrorGraph,
  ErrorGraphEdge,
  ErrorGraphEvent,
  ErrorGraphNode,
} from "@error-graph/shared";
import type { StoredEdge, StoredNode, TimelineEntry } from "./types.js";

export function toStoredNodes(graph: ErrorGraph): StoredNode[] {
  return graph.nodes.map((node) => ({
    nodeId: node.id,
    nodeType: node.type,
    serviceName: node.service,
    layer: node.layer,
    occurredAt: node.timestamp,
    status: node.status,
    failureRole: node.failureRole,
    rootCauseProbability: node.rootCauseProbability ?? null,
    metadata: node.metadata,
  }));
}

export function toStoredEdges(graph: ErrorGraph): StoredEdge[] {
  return graph.edges.map((edge) => ({
    edgeId: edge.id,
    sourceNodeId: edge.source,
    targetNodeId: edge.target,
    relation: edge.relation,
    correlationConfidence: edge.correlationConfidence,
    causalConfidence: edge.causalConfidence,
    evidence: edge.evidence,
    provenance: edge.provenance,
  }));
}

export function fromStoredGraph(nodes: StoredNode[], edges: StoredEdge[]): ErrorGraph {
  const graphNodes: ErrorGraphNode[] = nodes.map((node) => ({
    id: node.nodeId,
    type: node.nodeType,
    service: node.serviceName,
    layer: node.layer,
    timestamp: node.occurredAt,
    status: node.status,
    failureRole: node.failureRole,
    ...(node.rootCauseProbability !== null
      ? { rootCauseProbability: node.rootCauseProbability }
      : {}),
    metadata: node.metadata,
  }));
  const graphEdges: ErrorGraphEdge[] = edges.map((edge) => ({
    id: edge.edgeId,
    source: edge.sourceNodeId,
    target: edge.targetNodeId,
    relation: edge.relation,
    correlationConfidence: edge.correlationConfidence,
    causalConfidence: edge.causalConfidence,
    evidence: edge.evidence,
    provenance: edge.provenance,
  }));
  return { nodes: graphNodes, edges: graphEdges };
}

/** Builds a time-ordered timeline, joining event data with graph roles. */
export function buildTimeline(events: ErrorGraphEvent[], graph: ErrorGraph): TimelineEntry[] {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  return events
    .slice()
    .sort(
      (a, b) =>
        Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.eventId.localeCompare(b.eventId),
    )
    .map((event) => {
      const node = nodeById.get(event.eventId);
      return {
        eventId: event.eventId,
        timestamp: event.timestamp,
        service: event.service.name,
        eventType: event.eventType,
        severity: event.severity,
        status: node?.status ?? inferStatus(event.severity),
        failureRole: node?.failureRole ?? "none",
      };
    });
}

function inferStatus(severity: string): "normal" | "warning" | "failed" {
  if (severity === "error" || severity === "critical") return "failed";
  if (severity === "warning") return "warning";
  return "normal";
}
