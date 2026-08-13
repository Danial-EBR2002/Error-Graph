import type { Edge, Node } from "@xyflow/react";
import type {
  EdgeRelation,
  ErrorGraph,
  ErrorGraphEdge,
  ErrorGraphNode,
  EventType,
  FailureRole,
  GraphLayer,
  RootCauseResult,
} from "@error-graph/shared";

export const X_GAP = 260;
export const Y_GAP = 160;

// Presentation lane order: user-facing layers at the top, infrastructure at the bottom.
export const LAYER_ORDER: GraphLayer[] = [
  "frontend",
  "network",
  "queue",
  "backend",
  "external",
  "database",
  "infrastructure",
  "unknown",
];

export interface IncidentNodeData extends Record<string, unknown> {
  label: string;
  service: string;
  layer: GraphLayer;
  eventType: EventType;
  status: "normal" | "warning" | "failed";
  failureRole: FailureRole;
  timestamp: string;
  serviceHue: number;
  rootCauseProbability: number | undefined;
  errorType: string | undefined;
  errorMessage: string | undefined;
  sourceFile: string | undefined;
  sourceFunction: string | undefined;
  traceId: string | undefined;
  requestId: string | undefined;
}

export interface IncidentEdgeData extends Record<string, unknown> {
  relation: EdgeRelation;
  correlationConfidence: number;
  causalConfidence: number;
  provenance: ErrorGraphEdge["provenance"];
  evidence: string[];
}

export type IncidentFlowNode = Node<IncidentNodeData, "incident">;
export type IncidentFlowEdge = Edge<IncidentEdgeData>;

export function layerIndex(layer: GraphLayer): number {
  const index = LAYER_ORDER.indexOf(layer);
  return index === -1 ? LAYER_ORDER.length - 1 : index;
}

export function serviceHue(service: string): number {
  let hash = 0;
  for (let index = 0; index < service.length; index += 1) {
    hash = (Math.imul(hash, 31) + service.charCodeAt(index)) >>> 0;
  }
  return hash % 360;
}

export function computeLevels(graph: ErrorGraph): Map<string, number> {
  const level = new Map<string, number>();
  const inDegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const node of graph.nodes) {
    inDegree.set(node.id, 0);
    children.set(node.id, []);
  }
  for (const edge of graph.edges) {
    if (edge.causalConfidence < 0.7) continue;
    children.get(edge.source)?.push(edge.target);
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }
  const queue: string[] = [];
  for (const [id, degree] of inDegree) {
    if (degree === 0) {
      level.set(id, 0);
      queue.push(id);
    }
  }
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) continue;
    const nextLevel = (level.get(id) ?? 0) + 1;
    for (const child of children.get(id) ?? []) {
      level.set(child, Math.max(level.get(child) ?? 0, nextLevel));
      inDegree.set(child, (inDegree.get(child) ?? 1) - 1);
      if ((inDegree.get(child) ?? 0) === 0) queue.push(child);
    }
  }
  for (const node of graph.nodes) {
    if (!level.has(node.id)) level.set(node.id, 0);
  }
  return level;
}

function nodeLabel(node: ErrorGraphNode): string {
  const error = node.metadata["error"] as { message?: string; type?: string } | undefined;
  if (error?.message) return error.message;
  if (error?.type) return error.type;
  return `${node.service}: ${node.type}`;
}

export function toFlowGraph(
  graph: ErrorGraph,
  rootCause?: RootCauseResult,
): { nodes: IncidentFlowNode[]; edges: IncidentFlowEdge[] } {
  const levels = computeLevels(graph);
  const rootId = rootCause?.primaryRootCause;
  const nodes: IncidentFlowNode[] = graph.nodes.map((node) => {
    const metadata = node.metadata;
    const source = metadata["source"] as
      { file?: string; function?: string; line?: number } | undefined;
    const error = metadata["error"] as
      { type?: string; message?: string; code?: string } | undefined;
    const data: IncidentNodeData = {
      label: nodeLabel(node),
      service: node.service,
      layer: node.layer,
      eventType: node.type,
      status: node.status,
      failureRole: node.failureRole,
      timestamp: node.timestamp,
      serviceHue: serviceHue(node.service),
      rootCauseProbability: node.id === rootId ? rootCause?.confidence : node.rootCauseProbability,
      errorType: error?.type,
      errorMessage: error?.message,
      sourceFile: source?.file,
      sourceFunction: source?.function,
      traceId: typeof metadata["traceId"] === "string" ? metadata["traceId"] : undefined,
      requestId: typeof metadata["requestId"] === "string" ? metadata["requestId"] : undefined,
    };
    return {
      id: node.id,
      type: "incident",
      position: { x: (levels.get(node.id) ?? 0) * X_GAP, y: layerIndex(node.layer) * Y_GAP },
      data,
    };
  });
  const edges: IncidentFlowEdge[] = graph.edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: edge.relation,
    animated: edge.causalConfidence >= 0.7,
    data: {
      relation: edge.relation,
      correlationConfidence: edge.correlationConfidence,
      causalConfidence: edge.causalConfidence,
      provenance: edge.provenance,
      evidence: edge.evidence,
    },
  }));
  return { nodes, edges };
}
