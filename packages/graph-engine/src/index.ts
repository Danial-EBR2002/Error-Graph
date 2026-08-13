import type {
  ClassificationResult,
  EdgeRelation,
  ErrorGraph,
  ErrorGraphEdge,
  ErrorGraphEvent,
  ErrorGraphEventInput,
  ErrorGraphNode,
  FailureAnalysis,
  GraphLayer,
  RootCauseCandidate,
  RootCauseResult,
} from "@error-graph/shared";
import { errorGraphEventSchema } from "@error-graph/shared";

const FAILED_SEVERITIES = new Set(["error", "critical"]);
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const rounded = (value: number) => Math.round(clamp(value) * 100) / 100;

export function normalizeEvents(inputs: ErrorGraphEventInput[]): ErrorGraphEvent[] {
  const events = inputs.map((event) => errorGraphEventSchema.parse(event));
  const ids = new Set<string>();
  for (const event of events) {
    if (ids.has(event.eventId)) throw new Error(`Duplicate eventId: ${event.eventId}`);
    ids.add(event.eventId);
  }
  return events.sort(
    (a, b) =>
      Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.eventId.localeCompare(b.eventId),
  );
}

/**
 * Partitions observations into executions using only durable correlation evidence.
 * Session IDs and timestamps are intentionally excluded: they are useful search
 * hints, but neither proves two operations belong to the same failure.
 */
export function correlateEvents(inputs: ErrorGraphEventInput[]): ErrorGraphEvent[][] {
  const events = normalizeEvents(inputs);
  const parent = new Map(events.map((event) => [event.eventId, event.eventId]));
  const find = (id: string): string => {
    const direct = parent.get(id);
    if (!direct) throw new Error(`Unknown eventId: ${id}`);
    if (direct === id) return id;
    const root = find(direct);
    parent.set(id, root);
    return root;
  };
  const union = (left: string, right: string): void => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parent.set(rightRoot, leftRoot);
  };

  const firstByEvidence = new Map<string, string>();
  for (const event of events) {
    const keys = [
      event.traceId ? `trace:${event.traceId}` : undefined,
      event.requestId ? `request:${event.requestId}` : undefined,
      event.messageId ? `message:${event.messageId}` : undefined,
    ].filter((key): key is string => key !== undefined);
    for (const key of keys) {
      const first = firstByEvidence.get(key);
      if (first) union(first, event.eventId);
      else firstByEvidence.set(key, event.eventId);
    }
  }

  const ids = new Set(events.map((event) => event.eventId));
  for (const event of events) {
    for (const link of event.links ?? []) {
      if (ids.has(link.eventId)) union(link.eventId, event.eventId);
    }
  }

  const groups = new Map<string, ErrorGraphEvent[]>();
  for (const event of events) {
    const root = find(event.eventId);
    const group = groups.get(root) ?? [];
    group.push(event);
    groups.set(root, group);
  }
  return [...groups.values()].sort((left, right) =>
    left[0]!.timestamp.localeCompare(right[0]!.timestamp),
  );
}

export function analyzeFailure(inputs: ErrorGraphEventInput[]): FailureAnalysis {
  const events = normalizeEvents(inputs);
  if (events.length === 0) throw new Error("Cannot analyze an empty event set");
  const graph = buildGraph(events);
  const classification = classifyEvents(events);
  const rootCause = rankRootCauses(graph, events);
  applyFailureRoles(graph, rootCause.primaryRootCause);
  const rootNode = graph.nodes.find((node) => node.id === rootCause.primaryRootCause);
  if (rootNode) rootNode.rootCauseProbability = rootCause.confidence;
  return {
    graph,
    rootCause,
    classification,
    fingerprint: createFingerprint(events, rootCause, classification),
  };
}

export interface CorrelatedFailureAnalysis {
  events: ErrorGraphEvent[];
  analysis: FailureAnalysis;
}

/**
 * Correlates a mixed ingestion batch first, then creates one analysis per
 * failing execution. This prevents unrelated traces from being merged into a
 * single incident merely because an SDK flushed them together.
 */
export function analyzeCorrelatedFailures(
  inputs: ErrorGraphEventInput[],
): CorrelatedFailureAnalysis[] {
  return correlateEvents(inputs).flatMap((events) => {
    const hasFailure = events.some(
      (event) => FAILED_SEVERITIES.has(event.severity) || event.error !== undefined,
    );
    return hasFailure ? [{ events, analysis: analyzeFailure(events) }] : [];
  });
}

export function buildGraph(events: ErrorGraphEvent[]): ErrorGraph {
  const nodes = events.map(toNode);
  const edges: ErrorGraphEdge[] = [];
  const byId = new Map(events.map((event) => [event.eventId, event]));
  const edgeKeys = new Set<string>();
  const addEdge = (edge: Omit<ErrorGraphEdge, "id">) => {
    const key = `${edge.source}:${edge.target}:${edge.relation}`;
    if (edge.source === edge.target || edgeKeys.has(key)) return;
    edgeKeys.add(key);
    edges.push({ ...edge, id: `edge_${stableHash(key)}` });
  };

  for (const event of events) {
    for (const link of event.links ?? []) {
      if (!byId.has(link.eventId)) continue;
      addEdge({
        source: link.eventId,
        target: event.eventId,
        relation: link.relation,
        correlationConfidence: 1,
        causalConfidence: link.kind === "explicit" ? 0.98 : 0.9,
        evidence: [`${link.kind} event link declared ${link.relation}`],
        provenance: "explicit",
      });
    }
    if (event.traceId && event.parentSpanId) {
      const parent = [...events]
        .reverse()
        .find(
          (candidate) =>
            candidate.eventId !== event.eventId &&
            candidate.traceId === event.traceId &&
            candidate.spanId === event.parentSpanId &&
            Date.parse(candidate.timestamp) <= Date.parse(event.timestamp),
        );
      if (parent)
        addEdge({
          source: parent.eventId,
          target: event.eventId,
          relation: inferRelation(parent, event),
          correlationConfidence: 0.99,
          causalConfidence: 0.86,
          evidence: ["W3C trace context matched parent span within the same trace"],
          provenance: "trace_context",
        });
    }
  }
  const requestsById = new Map<string, ErrorGraphEvent>();
  for (const event of events) {
    if (!event.requestId) continue;
    if (event.eventType === "http_request" && !requestsById.has(event.requestId)) {
      requestsById.set(event.requestId, event);
      continue;
    }
    if (event.eventType !== "http_response") continue;
    const request = requestsById.get(event.requestId);
    if (!request) continue;
    addEdge({
      source: request.eventId,
      target: event.eventId,
      relation: "returned",
      correlationConfidence: 0.95,
      causalConfidence: 0.68,
      evidence: ["HTTP request and response share an explicit request identifier"],
      provenance: "request_context",
    });
  }
  return { nodes, edges };
}

function inferRelation(source: ErrorGraphEvent, target: ErrorGraphEvent): EdgeRelation {
  if (target.eventType === "database_query") return "queried";
  if (target.eventType === "timeout") return "timed_out";
  if (target.eventType === "queue_event") return "published";
  if (source.eventType === "http_request" && target.eventType === "http_response")
    return "returned";
  return "called";
}

function toNode(event: ErrorGraphEvent): ErrorGraphNode {
  const failed = FAILED_SEVERITIES.has(event.severity) || Boolean(event.error);
  return {
    id: event.eventId,
    type: event.eventType,
    service: event.service.name,
    layer: inferLayer(event),
    timestamp: event.timestamp,
    status: failed ? "failed" : event.severity === "warning" ? "warning" : "normal",
    failureRole: "none",
    metadata: {
      ...(event.source ? { source: event.source } : {}),
      ...(event.error ? { error: event.error } : {}),
      ...(event.attributes ? { attributes: event.attributes } : {}),
      ...(event.traceId ? { traceId: event.traceId } : {}),
      ...(event.requestId ? { requestId: event.requestId } : {}),
    },
  };
}

function inferLayer(event: ErrorGraphEvent): GraphLayer {
  if (event.eventType === "database_query") return "database";
  if (event.eventType === "queue_event") return "queue";
  if (event.eventType === "external_api") return "external";
  if (event.eventType === "network_error") return "network";
  if (
    event.eventType === "frontend_event" ||
    event.eventType === "user_action" ||
    event.runtime?.name === "browser"
  )
    return "frontend";
  if (
    [
      "http_request",
      "http_response",
      "function_call",
      "validation_error",
      "exception",
      "timeout",
    ].includes(event.eventType)
  )
    return "backend";
  return "unknown";
}

export function classifyEvents(events: ErrorGraphEvent[]): ClassificationResult {
  const text = events
    .map((event) =>
      [
        event.error?.type,
        event.error?.message,
        event.error?.code,
        JSON.stringify(event.attributes ?? {}),
      ].join(" "),
    )
    .join(" ")
    .toLowerCase();
  const rules: Array<[RegExp, string, number, string]> = [
    [
      /(23505|unique constraint|duplicate key)/,
      "Database.Constraint",
      0.99,
      "Database constraint code or message matched",
    ],
    [/(40p01|deadlock)/, "Database.Transaction", 0.98, "Database deadlock signal matched"],
    [
      /(database|postgres|mysql|sqlite|sqlstate)/,
      "Database.Unknown",
      0.82,
      "Database provider or error signal matched",
    ],
    [/(timeout|timed out|etimedout)/, "Timeout", 0.9, "Timeout signal matched"],
    [
      /(econnrefused|enotfound|networkerror|fetch failed)/,
      "Network",
      0.9,
      "Network error signal matched",
    ],
    [/(unauthenticated|401|invalid token)/, "Authentication", 0.9, "Authentication signal matched"],
    [/(forbidden|403|permission denied)/, "Authorization", 0.9, "Authorization signal matched"],
    [/(validation|unprocessable|422)/, "Validation", 0.88, "Validation signal matched"],
    [
      /(typeerror.*undefined|cannot read propert)/,
      "Null/Undefined",
      0.9,
      "Undefined access signal matched",
    ],
  ];
  for (const [pattern, category, confidence, evidence] of rules)
    if (pattern.test(text)) return { category, confidence, evidence: [evidence] };
  return {
    category: "Unknown",
    confidence: 0.2,
    evidence: ["No deterministic classification rule matched"],
  };
}

export function rankRootCauses(graph: ErrorGraph, events: ErrorGraphEvent[]): RootCauseResult {
  const failed = graph.nodes.filter((node) => node.status === "failed");
  if (failed.length === 0) throw new Error("Cannot rank root causes without a failed event");
  const eventById = new Map(events.map((event) => [event.eventId, event]));
  const firstFailureTime = Math.min(...failed.map((node) => Date.parse(node.timestamp)));
  const candidates: RootCauseCandidate[] = failed
    .map((node) => {
      const event = eventById.get(node.id);
      if (!event) throw new Error(`Missing event for graph node ${node.id}`);
      let score = 0.38;
      const evidence: string[] = [];
      if (Date.parse(node.timestamp) === firstFailureTime) {
        score += 0.2;
        evidence.push("This is the earliest failed event in the correlated execution");
      }
      const failedIncoming = graph.edges.filter(
        (edge) =>
          edge.target === node.id &&
          edge.causalConfidence >= 0.7 &&
          graph.nodes.some((source) => source.id === edge.source && source.status === "failed"),
      );
      if (failedIncoming.length === 0) {
        score += 0.18;
        evidence.push("No failed causal ancestor was observed");
      } else {
        score -= 0.28;
        evidence.push("A failed causal ancestor indicates propagation rather than origin");
      }
      const failedDescendants = graph.edges.filter(
        (edge) =>
          edge.source === node.id &&
          edge.causalConfidence >= 0.7 &&
          graph.nodes.some((target) => target.id === edge.target && target.status === "failed"),
      );
      if (failedDescendants.length > 0) {
        score += 0.12;
        evidence.push("Subsequent failures descend from this node");
      }
      if (node.layer === "database" || node.layer === "external") {
        score += 0.08;
        evidence.push(`A concrete failed ${node.layer} dependency was observed`);
      }
      if (event.error?.code) {
        score += 0.06;
        evidence.push(`The event exposes error code ${event.error.code}`);
      }
      if (event.eventType === "http_response" || event.eventType === "network_error") {
        score -= 0.12;
        evidence.push("Transport errors commonly represent propagated symptoms");
      }
      if (event.attributes?.["errorgraph.visible_failure"] === true) {
        score -= 0.2;
        evidence.push("The event is explicitly marked as a user-visible symptom");
      }
      return { nodeId: node.id, confidence: rounded(score), evidence };
    })
    .sort((a, b) => b.confidence - a.confidence || a.nodeId.localeCompare(b.nodeId));
  const primary = candidates[0];
  if (!primary) throw new Error("Root-cause ranking produced no candidate");
  return {
    primaryRootCause: primary.nodeId,
    confidence: primary.confidence,
    evidence: primary.evidence,
    alternatives: candidates.slice(1, 4),
  };
}

function applyFailureRoles(graph: ErrorGraph, rootId: string): void {
  const reachable = new Set<string>();
  const queue = [rootId];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || reachable.has(current)) continue;
    reachable.add(current);
    for (const edge of graph.edges)
      if (edge.source === current && edge.causalConfidence >= 0.7) queue.push(edge.target);
  }
  for (const node of graph.nodes) {
    if (node.id === rootId) node.failureRole = "root_cause";
    else if (node.status === "failed" && reachable.has(node.id))
      node.failureRole = isVisibleSymptom(node) ? "symptom" : "propagation";
  }
}
function isVisibleSymptom(node: ErrorGraphNode): boolean {
  const attributes = node.metadata["attributes"] as Record<string, unknown> | undefined;
  return (
    attributes?.["errorgraph.visible_failure"] === true ||
    (node.layer === "frontend" && node.type === "frontend_event")
  );
}

function createFingerprint(
  events: ErrorGraphEvent[],
  root: RootCauseResult,
  classification: ClassificationResult,
): string {
  const event = events.find((candidate) => candidate.eventId === root.primaryRootCause);
  const stack = normalizeDynamic(event?.error?.stack ?? "")
    .split("\n")
    .slice(0, 5)
    .join("|");
  const parts = [
    event?.service.name,
    event?.error?.type,
    event?.error?.code,
    event?.source?.file,
    event?.source?.function,
    classification.category,
    stack,
  ];
  return `eg_${stableHash(parts.map((part) => normalizeDynamic(part ?? "")).join("|"))}`;
}
function normalizeDynamic(value: string): string {
  return value
    .toLowerCase()
    .replace(/(?<![0-9a-f])[0-9a-f]{8}-[0-9a-f-]{27,}(?![0-9a-f])/g, "<uuid>")
    .replace(/\d{4}-\d{2}-\d{2}t[^\s]+/g, "<timestamp>")
    .replace(/0x[0-9a-f]+/g, "<address>")
    .replace(/\d{4,}/g, "<number>")
    .replace(/\s+/g, " ")
    .trim();
}
function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}
