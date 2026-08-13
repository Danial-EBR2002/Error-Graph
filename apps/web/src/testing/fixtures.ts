import type { AgentContext } from "@error-graph/ai-context";
import type { ErrorGraph, ErrorGraphEvent, RootCauseResult } from "@error-graph/shared";
import type { ApiClient } from "../api/client";
import type { IncidentDetail, IncidentSummary, TimelineEntry } from "../api/types";

export const INCIDENT_ID = "11111111-1111-4111-8111-111111111111";

export const sampleSummaries: IncidentSummary[] = [
  {
    id: INCIDENT_ID,
    fingerprint: "eg_abc123",
    title: "Duplicate key violates unique constraint users_email_key",
    status: "open",
    category: "Database.Constraint",
    primaryRootCause: "evt_database",
    rootCauseConfidence: 0.91,
    firstSeen: "2025-01-01T12:00:00.000Z",
    lastSeen: "2025-01-02T09:30:00.000Z",
    occurrences: 3,
  },
];

export const sampleGraph: ErrorGraph = {
  nodes: [
    {
      id: "evt_database",
      type: "database_query",
      service: "users-api",
      layer: "database",
      timestamp: "2025-01-01T12:00:00.200Z",
      status: "failed",
      failureRole: "root_cause",
      rootCauseProbability: 0.91,
      metadata: {
        source: { file: "src/user-repository.ts", function: "insert", line: 61 },
        error: {
          type: "PostgresError",
          message: "duplicate key violates unique constraint users_email_key",
          code: "23505",
        },
        traceId: "11111111111111111111111111111111",
        requestId: "request-a",
      },
    },
    {
      id: "evt_backend_exception",
      type: "exception",
      service: "users-api",
      layer: "backend",
      timestamp: "2025-01-01T12:00:00.210Z",
      status: "failed",
      failureRole: "propagation",
      metadata: {
        error: { type: "DatabaseError", message: "Unable to create user" },
        traceId: "11111111111111111111111111111111",
      },
    },
    {
      id: "evt_ui_error",
      type: "frontend_event",
      service: "demo-web",
      layer: "frontend",
      timestamp: "2025-01-01T12:00:00.260Z",
      status: "failed",
      failureRole: "symptom",
      metadata: {
        source: { file: "src/SignupForm.tsx", function: "renderError", line: 55 },
        attributes: { message: "Signup failed", "errorgraph.visible_failure": true },
      },
    },
  ],
  edges: [
    {
      id: "edge_1",
      source: "evt_database",
      target: "evt_backend_exception",
      relation: "caused",
      correlationConfidence: 1,
      causalConfidence: 0.98,
      evidence: ["explicit event link declared caused"],
      provenance: "explicit",
    },
    {
      id: "edge_2",
      source: "evt_backend_exception",
      target: "evt_ui_error",
      relation: "propagated",
      correlationConfidence: 1,
      causalConfidence: 0.9,
      evidence: ["explicit event link declared propagated"],
      provenance: "explicit",
    },
  ],
};

export const sampleRootCause: RootCauseResult = {
  primaryRootCause: "evt_database",
  confidence: 0.91,
  evidence: [
    "This is the earliest failed event in the correlated execution",
    "No failed causal ancestor was observed",
  ],
  alternatives: [
    {
      nodeId: "evt_backend_exception",
      confidence: 0.6,
      evidence: ["A failed causal ancestor indicates propagation rather than origin"],
    },
  ],
};

export const sampleEvents: ErrorGraphEvent[] = [
  {
    eventId: "evt_database",
    timestamp: "2025-01-01T12:00:00.200Z",
    traceId: "11111111111111111111111111111111",
    spanId: "4444444444444444",
    service: { name: "users-api" },
    eventType: "database_query",
    severity: "error",
    error: {
      type: "PostgresError",
      message: "duplicate key violates unique constraint",
      code: "23505",
    },
    source: { file: "src/user-repository.ts", function: "insert", line: 61 },
  },
  {
    eventId: "evt_backend_exception",
    timestamp: "2025-01-01T12:00:00.210Z",
    traceId: "11111111111111111111111111111111",
    service: { name: "users-api" },
    eventType: "exception",
    severity: "error",
    error: { type: "DatabaseError", message: "Unable to create user" },
  },
  {
    eventId: "evt_ui_error",
    timestamp: "2025-01-01T12:00:00.260Z",
    traceId: "11111111111111111111111111111111",
    service: { name: "demo-web" },
    eventType: "frontend_event",
    severity: "error",
    error: { type: "HttpError", message: "Signup failed" },
    source: { file: "src/SignupForm.tsx", function: "renderError", line: 55 },
  },
];

export const sampleTimeline: TimelineEntry[] = [
  {
    eventId: "evt_database",
    timestamp: "2025-01-01T12:00:00.200Z",
    service: "users-api",
    eventType: "database_query",
    severity: "error",
    status: "failed",
    failureRole: "root_cause",
  },
  {
    eventId: "evt_backend_exception",
    timestamp: "2025-01-01T12:00:00.210Z",
    service: "users-api",
    eventType: "exception",
    severity: "error",
    status: "failed",
    failureRole: "propagation",
  },
  {
    eventId: "evt_ui_error",
    timestamp: "2025-01-01T12:00:00.260Z",
    service: "demo-web",
    eventType: "frontend_event",
    severity: "error",
    status: "failed",
    failureRole: "symptom",
  },
];

export const sampleAgentContext: AgentContext = {
  incidentId: INCIDENT_ID,
  summary: "users-api failed in insert: duplicate key violates unique constraint users_email_key.",
  rootCause: {
    nodeId: "evt_database",
    service: "users-api",
    layer: "database",
    file: "src/user-repository.ts",
    function: "insert",
    line: 61,
    error: "duplicate key violates unique constraint users_email_key",
    confidence: 0.91,
  },
  category: "Database.Constraint",
  path: ["src/user-repository.ts:61:insert", "src/SignupForm.tsx:55:renderError"],
  affectedFiles: ["src/user-repository.ts", "src/SignupForm.tsx"],
  relatedErrors: ["DatabaseError", "HttpError"],
  evidence: ["This is the earliest failed event in the correlated execution"],
  fingerprint: "eg_abc123",
};

export const sampleIncident: IncidentDetail = {
  id: INCIDENT_ID,
  fingerprint: "eg_abc123",
  title: "Duplicate key violates unique constraint users_email_key",
  status: "open",
  category: "Database.Constraint",
  primaryRootCause: "evt_database",
  rootCauseConfidence: 0.91,
  firstSeen: "2025-01-01T12:00:00.000Z",
  lastSeen: "2025-01-02T09:30:00.000Z",
  occurrences: 3,
  analysis: {
    graph: sampleGraph,
    rootCause: sampleRootCause,
    classification: {
      category: "Database.Constraint",
      confidence: 0.99,
      evidence: ["unique constraint matched"],
    },
    fingerprint: "eg_abc123",
  },
};

export function makeClient(overrides: Partial<ApiClient> = {}): ApiClient {
  return {
    listIncidents: () => Promise.resolve(sampleSummaries),
    getIncident: () => Promise.resolve(sampleIncident),
    getGraph: () => Promise.resolve(sampleGraph),
    getRootCause: () => Promise.resolve(sampleRootCause),
    getTimeline: () => Promise.resolve(sampleTimeline),
    getEvents: () => Promise.resolve(sampleEvents),
    getAgentContext: () => Promise.resolve(sampleAgentContext),
    triggerDemo: () => Promise.resolve({ accepted: true, count: 3 }),
    ...overrides,
  };
}
