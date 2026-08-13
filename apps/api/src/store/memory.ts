import { createAgentContext } from "@error-graph/ai-context";
import type { AgentContext } from "@error-graph/ai-context";
import type {
  ErrorGraph,
  ErrorGraphEvent,
  FailureAnalysis,
  RootCauseResult,
} from "@error-graph/shared";
import { deterministicUuid } from "../crypto.js";
import { buildTimeline, fromStoredGraph, toStoredEdges, toStoredNodes } from "./graph-mapping.js";
import type {
  IncidentDetail,
  IncidentStore,
  IncidentSummary,
  ListOptions,
  ProcessedBatch,
  StoredEdge,
  StoredNode,
  TimelineEntry,
  UpsertResult,
} from "./types.js";

interface StoredIncident {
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
  analysis: FailureAnalysis;
  eventIds: string[];
  nodes: StoredNode[];
  edges: StoredEdge[];
}

interface ProjectState {
  events: Map<string, ErrorGraphEvent>;
  incidentsById: Map<string, StoredIncident>;
  incidentByFingerprint: Map<string, string>;
}

function toSummary(incident: StoredIncident): IncidentSummary {
  return {
    id: incident.id,
    fingerprint: incident.fingerprint,
    title: incident.title,
    category: incident.category,
    status: incident.status,
    primaryRootCause: incident.primaryRootCause,
    rootCauseConfidence: incident.rootCauseConfidence,
    firstSeen: incident.firstSeen,
    lastSeen: incident.lastSeen,
    occurrences: incident.occurrences,
  };
}

function earlierOf(a: string, b: string): string {
  return Date.parse(a) <= Date.parse(b) ? a : b;
}

function laterOf(a: string, b: string): string {
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

/**
 * Deterministic in-memory adapter. Incident ids are derived from project +
 * fingerprint so repeated runs (and tests) are reproducible. Used for local
 * development and unit integration when no `DATABASE_URL` is configured.
 */
export class MemoryIncidentStore implements IncidentStore {
  private readonly projects = new Map<string, ProjectState>();

  private state(projectId: string): ProjectState {
    let project = this.projects.get(projectId);
    if (!project) {
      project = { events: new Map(), incidentsById: new Map(), incidentByFingerprint: new Map() };
      this.projects.set(projectId, project);
    }
    return project;
  }

  async recordIncident(projectId: string, batch: ProcessedBatch): Promise<UpsertResult> {
    const project = this.state(projectId);
    for (const event of batch.events) {
      if (!project.events.has(event.eventId)) project.events.set(event.eventId, event);
    }

    const nodes = toStoredNodes(batch.analysis.graph);
    const edges = toStoredEdges(batch.analysis.graph);
    const existingId = project.incidentByFingerprint.get(batch.fingerprint);

    if (existingId) {
      const incident = project.incidentsById.get(existingId);
      if (!incident) throw new Error(`Incident ${existingId} is missing from the in-memory index`);
      incident.occurrences += 1;
      incident.firstSeen = earlierOf(incident.firstSeen, batch.firstSeen);
      incident.lastSeen = laterOf(incident.lastSeen, batch.lastSeen);
      incident.title = batch.title;
      incident.category = batch.category;
      incident.primaryRootCause = batch.primaryRootCause;
      incident.rootCauseConfidence = batch.rootCauseConfidence;
      incident.analysis = batch.analysis;
      const knownEventIds = new Set(incident.eventIds);
      for (const event of batch.events) {
        if (!knownEventIds.has(event.eventId)) incident.eventIds.push(event.eventId);
      }
      // Incidents aggregate raw occurrences, but expose one coherent exemplar
      // graph. A union would render independent executions as one causal path.
      incident.nodes = nodes;
      incident.edges = edges;
      return { id: incident.id, occurrences: incident.occurrences, created: false };
    }

    const id = deterministicUuid(`${projectId}:${batch.fingerprint}`);
    const incident: StoredIncident = {
      id,
      fingerprint: batch.fingerprint,
      title: batch.title,
      category: batch.category,
      status: "open",
      primaryRootCause: batch.primaryRootCause,
      rootCauseConfidence: batch.rootCauseConfidence,
      firstSeen: batch.firstSeen,
      lastSeen: batch.lastSeen,
      occurrences: 1,
      analysis: batch.analysis,
      eventIds: batch.events.map((event) => event.eventId),
      nodes,
      edges,
    };
    project.incidentsById.set(id, incident);
    project.incidentByFingerprint.set(batch.fingerprint, id);
    return { id, occurrences: 1, created: true };
  }

  async listIncidents(projectId: string, options: ListOptions = {}): Promise<IncidentSummary[]> {
    const project = this.projects.get(projectId);
    if (!project) return [];
    const limit = options.limit ?? 100;
    const offset = options.offset ?? 0;
    return [...project.incidentsById.values()]
      .map(toSummary)
      .sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen) || a.id.localeCompare(b.id))
      .slice(offset, offset + limit);
  }

  private find(projectId: string, incidentId: string): StoredIncident | undefined {
    return this.projects.get(projectId)?.incidentsById.get(incidentId);
  }

  private eventsFor(projectId: string, incidentId: string): ErrorGraphEvent[] {
    const incident = this.find(projectId, incidentId);
    if (!incident) return [];
    const project = this.projects.get(projectId);
    if (!project) return [];
    return incident.eventIds
      .map((id) => project.events.get(id))
      .filter((event): event is ErrorGraphEvent => Boolean(event));
  }

  async getIncident(projectId: string, incidentId: string): Promise<IncidentDetail | undefined> {
    const incident = this.find(projectId, incidentId);
    if (!incident) return undefined;
    return { ...toSummary(incident), analysis: incident.analysis };
  }

  async getGraph(projectId: string, incidentId: string): Promise<ErrorGraph | undefined> {
    const incident = this.find(projectId, incidentId);
    if (!incident) return undefined;
    return fromStoredGraph(incident.nodes, incident.edges);
  }

  async getRootCause(projectId: string, incidentId: string): Promise<RootCauseResult | undefined> {
    const incident = this.find(projectId, incidentId);
    if (!incident) return undefined;
    return incident.analysis.rootCause;
  }

  async getTimeline(projectId: string, incidentId: string): Promise<TimelineEntry[] | undefined> {
    const incident = this.find(projectId, incidentId);
    if (!incident) return undefined;
    const events = this.eventsFor(projectId, incidentId);
    return buildTimeline(events, fromStoredGraph(incident.nodes, incident.edges));
  }

  async getEvents(projectId: string, incidentId: string): Promise<ErrorGraphEvent[] | undefined> {
    const incident = this.find(projectId, incidentId);
    if (!incident) return undefined;
    const events = this.eventsFor(projectId, incidentId);
    return events
      .slice()
      .sort(
        (a, b) =>
          Date.parse(a.timestamp) - Date.parse(b.timestamp) || a.eventId.localeCompare(b.eventId),
      );
  }

  async getAgentContext(projectId: string, incidentId: string): Promise<AgentContext | undefined> {
    const incident = this.find(projectId, incidentId);
    if (!incident) return undefined;
    return createAgentContext(incident.id, incident.analysis);
  }

  async close(): Promise<void> {
    this.projects.clear();
  }
}
