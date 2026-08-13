import type { ErrorGraphNode, FailureAnalysis } from "@error-graph/shared";

export interface AgentContext {
  incidentId: string;
  summary: string;
  rootCause: {
    nodeId: string;
    service: string;
    layer: string;
    file?: string;
    function?: string;
    line?: number;
    error?: string;
    confidence: number;
  };
  category: string;
  path: string[];
  affectedFiles: string[];
  relatedErrors: string[];
  evidence: string[];
  fingerprint: string;
}

export function createAgentContext(incidentId: string, analysis: FailureAnalysis): AgentContext {
  const root = analysis.graph.nodes.find((node) => node.id === analysis.rootCause.primaryRootCause);
  if (!root) throw new Error("Root-cause node is absent from graph");
  const source = root.metadata["source"] as
    { file?: string; function?: string; line?: number } | undefined;
  const error = root.metadata["error"] as { type?: string; message?: string } | undefined;
  const pathNodes = causalPathToSymptom(analysis, root.id);
  const files = analysis.graph.nodes.flatMap((node) => {
    const nodeSource = node.metadata["source"] as { file?: string } | undefined;
    return nodeSource?.file ? [nodeSource.file] : [];
  });
  const relatedErrors = analysis.graph.nodes
    .filter((node) => node.id !== root.id && node.status === "failed")
    .map((node) => {
      const nodeError = node.metadata["error"] as { type?: string; message?: string } | undefined;
      return nodeError?.type ?? nodeError?.message ?? node.type;
    });
  return {
    incidentId,
    summary: `${root.service} failed in ${source?.function ?? root.type}: ${error?.message ?? error?.type ?? analysis.classification.category}.`,
    rootCause: {
      nodeId: root.id,
      service: root.service,
      layer: root.layer,
      ...(source?.file ? { file: source.file } : {}),
      ...(source?.function ? { function: source.function } : {}),
      ...(source?.line !== undefined ? { line: source.line } : {}),
      ...(error?.message || error?.type ? { error: error.message ?? error.type } : {}),
      confidence: analysis.rootCause.confidence,
    },
    category: analysis.classification.category,
    path: pathNodes.map(labelNode),
    affectedFiles: [...new Set(files)],
    relatedErrors: [...new Set(relatedErrors)],
    evidence: analysis.rootCause.evidence,
    fingerprint: analysis.fingerprint,
  };
}

function causalPathToSymptom(analysis: FailureAnalysis, rootId: string): ErrorGraphNode[] {
  const byId = new Map(analysis.graph.nodes.map((node) => [node.id, node]));
  const queue: Array<{ id: string; path: string[] }> = [{ id: rootId, path: [rootId] }];
  const visited = new Set<string>();
  let fallback = [rootId];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || visited.has(current.id)) continue;
    visited.add(current.id);
    if (current.path.length > fallback.length) fallback = current.path;
    const node = byId.get(current.id);
    if (node?.failureRole === "symptom")
      return current.path
        .map((id) => byId.get(id))
        .filter((item): item is ErrorGraphNode => Boolean(item));
    for (const edge of analysis.graph.edges.filter(
      (item) => item.source === current.id && item.causalConfidence >= 0.7,
    ))
      queue.push({ id: edge.target, path: [...current.path, edge.target] });
  }
  return fallback.map((id) => byId.get(id)).filter((item): item is ErrorGraphNode => Boolean(item));
}
function labelNode(node: ErrorGraphNode): string {
  const source = node.metadata["source"] as
    { file?: string; function?: string; line?: number } | undefined;
  const error = node.metadata["error"] as { type?: string; message?: string } | undefined;
  if (source?.file)
    return `${source.file}${source.line ? `:${source.line}` : ""}${source.function ? `:${source.function}` : ""}`;
  return error?.type ?? error?.message ?? `${node.service}:${node.type}`;
}
export function measureSerializedContext(
  context: AgentContext,
  compact = true,
): { bytes: number; characters: number } {
  const serialized = JSON.stringify(context, null, compact ? undefined : 2);
  return { bytes: new TextEncoder().encode(serialized).byteLength, characters: serialized.length };
}
export function serializeAgentContext(context: AgentContext, compact = false): string {
  return JSON.stringify(context, null, compact ? undefined : 2);
}
