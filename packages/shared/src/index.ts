import { z } from "zod";

export const MAX_BATCH_SIZE = 100;
export const MAX_EVENT_BYTES = 64 * 1024;
export const REDACTED_VALUE = "[REDACTED]";

const identifier = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9._:-]+$/);
const traceId = z
  .string()
  .regex(/^[0-9a-f]{32}$/)
  .refine((value) => !/^0+$/.test(value));
const spanId = z
  .string()
  .regex(/^[0-9a-f]{16}$/)
  .refine((value) => !/^0+$/.test(value));
const boundedUnknownRecord = z.record(z.string().max(128), z.unknown());

export const eventTypeSchema = z.enum([
  "user_action",
  "frontend_event",
  "http_request",
  "http_response",
  "function_call",
  "database_query",
  "queue_event",
  "external_api",
  "log",
  "exception",
  "validation_error",
  "timeout",
  "network_error",
]);
export const severitySchema = z.enum(["debug", "info", "warning", "error", "critical"]);
export const graphLayerSchema = z.enum([
  "frontend",
  "backend",
  "database",
  "network",
  "queue",
  "external",
  "infrastructure",
  "unknown",
]);
export const edgeRelationSchema = z.enum([
  "called",
  "returned",
  "caused",
  "propagated",
  "triggered",
  "queried",
  "published",
  "consumed",
  "transformed",
  "timed_out",
  "failed_after",
]);

export const eventLinkSchema = z
  .object({
    eventId: identifier,
    relation: edgeRelationSchema,
    kind: z.enum(["explicit", "otel_link", "message_correlation"]),
  })
  .strict();

export const errorGraphEventSchema = z
  .object({
    eventId: identifier,
    timestamp: z.iso.datetime({ offset: true }),
    traceId: traceId.optional(),
    spanId: spanId.optional(),
    parentSpanId: spanId.optional(),
    requestId: identifier.optional(),
    sessionId: identifier.optional(),
    messageId: identifier.optional(),
    service: z
      .object({
        name: z.string().trim().min(1).max(128),
        version: z.string().max(64).optional(),
        environment: z.string().max(64).optional(),
      })
      .strict(),
    runtime: z
      .object({ name: z.string().max(64).optional(), version: z.string().max(64).optional() })
      .strict()
      .optional(),
    source: z
      .object({
        file: z.string().max(1024).optional(),
        line: z.number().int().positive().optional(),
        column: z.number().int().nonnegative().optional(),
        function: z.string().max(256).optional(),
        module: z.string().max(256).optional(),
      })
      .strict()
      .optional(),
    eventType: eventTypeSchema,
    severity: severitySchema,
    error: z
      .object({
        type: z.string().max(256).optional(),
        message: z.string().max(8192).optional(),
        stack: z.string().max(32768).optional(),
        code: z.string().max(128).optional(),
      })
      .strict()
      .optional(),
    attributes: boundedUnknownRecord.optional(),
    sanitizedContext: boundedUnknownRecord.optional(),
    links: z.array(eventLinkSchema).max(32).optional(),
    sourceRevision: z
      .object({
        repository: z.string().max(512).optional(),
        commitSha: z
          .string()
          .regex(/^[0-9a-f]{7,64}$/)
          .optional(),
        branch: z.string().max(256).optional(),
        deploymentId: z.string().max(256).optional(),
        buildId: z.string().max(256).optional(),
        release: z.string().max(128).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const eventBatchSchema = z
  .object({ events: z.array(errorGraphEventSchema).min(1).max(MAX_BATCH_SIZE) })
  .strict();
export type ErrorGraphEventInput = z.input<typeof errorGraphEventSchema>;
export type ErrorGraphEvent = z.output<typeof errorGraphEventSchema>;
export type EventType = z.infer<typeof eventTypeSchema>;
export type Severity = z.infer<typeof severitySchema>;
export type GraphLayer = z.infer<typeof graphLayerSchema>;
export type EdgeRelation = z.infer<typeof edgeRelationSchema>;

export type FailureRole = "none" | "root_cause" | "propagation" | "symptom";
export interface ErrorGraphNode {
  id: string;
  type: EventType;
  service: string;
  layer: GraphLayer;
  timestamp: string;
  status: "normal" | "warning" | "failed";
  failureRole: FailureRole;
  rootCauseProbability?: number;
  metadata: Record<string, unknown>;
}
export interface ErrorGraphEdge {
  id: string;
  source: string;
  target: string;
  relation: EdgeRelation;
  correlationConfidence: number;
  causalConfidence: number;
  evidence: string[];
  provenance: "explicit" | "trace_context" | "request_context" | "message_context";
}
export interface ErrorGraph {
  nodes: ErrorGraphNode[];
  edges: ErrorGraphEdge[];
}
export interface RootCauseCandidate {
  nodeId: string;
  confidence: number;
  evidence: string[];
}
export interface RootCauseResult {
  primaryRootCause: string;
  confidence: number;
  evidence: string[];
  alternatives: RootCauseCandidate[];
}
export interface ClassificationResult {
  category: string;
  confidence: number;
  evidence: string[];
}
export interface FailureAnalysis {
  graph: ErrorGraph;
  rootCause: RootCauseResult;
  classification: ClassificationResult;
  fingerprint: string;
}
export interface Incident {
  id: string;
  projectId: string;
  fingerprint: string;
  title: string;
  status: "open" | "resolved";
  firstSeen: string;
  lastSeen: string;
  occurrences: number;
  analysis: FailureAnalysis;
  events: ErrorGraphEvent[];
}

const DEFAULT_SENSITIVE_KEYS = [
  "password",
  "passwd",
  "authorization",
  "cookie",
  "set-cookie",
  "access_token",
  "refresh_token",
  "api_key",
  "apikey",
  "secret",
  "private_key",
  "credit_card",
];
const SECRET_PATTERNS = [
  /(?:ghp|github_pat)_[A-Za-z0-9_]{10,}/gi,
  /(?:^|\s)Bearer\s+[A-Za-z0-9._~+/-]+=*(?=\s|$)/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
];

export interface RedactionOptions {
  sensitiveKeys?: string[];
  maxDepth?: number;
  maxArrayLength?: number;
  maxStringLength?: number;
  maxObjectKeys?: number;
}

export function redactTelemetry(value: unknown, options: RedactionOptions = {}): unknown {
  const sensitive = new Set(
    [...(options.sensitiveKeys ?? []), ...DEFAULT_SENSITIVE_KEYS].map(normalizeKey),
  );
  const maxDepth = options.maxDepth ?? 5;
  const maxArrayLength = options.maxArrayLength ?? 100;
  const maxStringLength = options.maxStringLength ?? 32_768;
  const maxObjectKeys = options.maxObjectKeys ?? 100;
  const visit = (current: unknown, depth: number, ancestors: ReadonlySet<object>): unknown => {
    if (depth > maxDepth) return "[TRUNCATED_DEPTH]";
    if (typeof current === "string") {
      let result = current.slice(0, maxStringLength);
      for (const pattern of SECRET_PATTERNS) result = result.replace(pattern, REDACTED_VALUE);
      return result;
    }
    if (current === null || typeof current === "number" || typeof current === "boolean")
      return current;
    if (typeof current === "bigint") return current.toString();
    if (typeof current === "undefined") return null;
    if (typeof current === "symbol") return current.description ?? "[SYMBOL]";
    if (typeof current === "function") return `[FUNCTION:${current.name || "anonymous"}]`;
    if (ancestors.has(current)) return "[CIRCULAR]";
    const nestedAncestors = new Set(ancestors);
    nestedAncestors.add(current);
    if (Array.isArray(current)) {
      return current
        .slice(0, maxArrayLength)
        .map((item) => (item === current ? "[CIRCULAR]" : visit(item, depth + 1, nestedAncestors)));
    }
    const output: Record<string, unknown> = {};
    const descriptors = Object.entries(Object.getOwnPropertyDescriptors(current))
      .filter(([, descriptor]) => descriptor.enumerable)
      .slice(0, maxObjectKeys);
    for (const [key, descriptor] of descriptors) {
      if (!("value" in descriptor)) {
        output[key] = "[ACCESSOR_OMITTED]";
        continue;
      }
      const item = descriptor.value as unknown;
      output[key] = sensitive.has(normalizeKey(key))
        ? REDACTED_VALUE
        : item === current
          ? "[CIRCULAR]"
          : visit(item, depth + 1, nestedAncestors);
    }
    const omitted =
      Object.keys(Object.getOwnPropertyDescriptors(current)).length - descriptors.length;
    if (omitted > 0) output["[TRUNCATED_KEYS]"] = omitted;
    return output;
  };
  return visit(value, 0, new Set());
}

function normalizeKey(key: string): string {
  return key.toLowerCase().replace(/[.-]/g, "_");
}

export interface TraceContext {
  traceId: string;
  spanId: string;
  sampled: boolean;
}
export function parseTraceparent(value: string | undefined): TraceContext | undefined {
  if (!value) return undefined;
  const match = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/i.exec(value.trim());
  if (!match?.[1] || !match[2] || !match[3] || /^0+$/.test(match[1]) || /^0+$/.test(match[2]))
    return undefined;
  return {
    traceId: match[1].toLowerCase(),
    spanId: match[2].toLowerCase(),
    sampled: (Number.parseInt(match[3], 16) & 1) === 1,
  };
}
export function formatTraceparent(context: TraceContext): string {
  return `00-${context.traceId}-${context.spanId}-${context.sampled ? "01" : "00"}`;
}
export function randomHex(bytes: number): string {
  const data = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(data);
  return Array.from(data, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
export function createTraceContext(traceId = randomHex(16), sampled = true): TraceContext {
  return { traceId, spanId: randomHex(8), sampled };
}
