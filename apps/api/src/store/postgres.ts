import { randomUUID } from "node:crypto";
import { createAgentContext } from "@error-graph/ai-context";
import type { AgentContext } from "@error-graph/ai-context";
import type { ErrorGraph, ErrorGraphEvent, RootCauseResult } from "@error-graph/shared";
import { Pool } from "pg";
import type { PoolClient, PoolConfig } from "pg";
import { StorageError } from "../errors.js";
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

interface IncidentRow {
  id: string;
  fingerprint: string;
  title: string;
  category: string;
  status: "open" | "resolved";
  primary_root_cause: string;
  root_cause_confidence: number;
  first_seen: Date | string;
  last_seen: Date | string;
  occurrences: number;
  analysis: IncidentDetail["analysis"];
}

interface NodeRow {
  node_id: string;
  node_type: StoredNode["nodeType"];
  service_name: string;
  layer: StoredNode["layer"];
  occurred_at: Date | string;
  status: StoredNode["status"];
  failure_role: StoredNode["failureRole"];
  root_cause_probability: number | null;
  metadata: Record<string, unknown>;
}

interface EdgeRow {
  edge_id: string;
  source_node_id: string;
  target_node_id: string;
  relation: StoredEdge["relation"];
  correlation_confidence: number;
  causal_confidence: number;
  evidence: string[];
  provenance: StoredEdge["provenance"];
}

function toIso(value: Date | string): string {
  return typeof value === "string" ? value : value.toISOString();
}

function rowToSummary(row: IncidentRow): IncidentSummary {
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    title: row.title,
    category: row.category,
    status: row.status,
    primaryRootCause: row.primary_root_cause,
    rootCauseConfidence: row.root_cause_confidence,
    firstSeen: toIso(row.first_seen),
    lastSeen: toIso(row.last_seen),
    occurrences: row.occurrences,
  };
}

function mapNodes(rows: NodeRow[]): StoredNode[] {
  return rows.map((row) => ({
    nodeId: row.node_id,
    nodeType: row.node_type,
    serviceName: row.service_name,
    layer: row.layer,
    occurredAt: toIso(row.occurred_at),
    status: row.status,
    failureRole: row.failure_role,
    rootCauseProbability: row.root_cause_probability,
    metadata: row.metadata,
  }));
}

function mapEdges(rows: EdgeRow[]): StoredEdge[] {
  return rows.map((row) => ({
    edgeId: row.edge_id,
    sourceNodeId: row.source_node_id,
    targetNodeId: row.target_node_id,
    relation: row.relation,
    correlationConfidence: row.correlation_confidence,
    causalConfidence: row.causal_confidence,
    evidence: row.evidence,
    provenance: row.provenance,
  }));
}

/**
 * Production PostgreSQL adapter. Every query is parameterized and scoped by
 * `project_id`; the project id and all values are bound as parameters, never
 * interpolated. Write failures surface as a generic {@link StorageError}.
 */
export class PostgresIncidentStore implements IncidentStore {
  private readonly pool: Pool;

  constructor(poolOrConfig: Pool | PoolConfig) {
    this.pool = isPool(poolOrConfig) ? poolOrConfig : new Pool(poolOrConfig);
  }

  private async withClient<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    let client: PoolClient;
    try {
      client = await this.pool.connect();
    } catch (error) {
      throw new StorageError(error);
    }
    try {
      return await fn(client);
    } catch (error) {
      throw new StorageError(error);
    } finally {
      client.release();
    }
  }

  async recordIncident(projectId: string, batch: ProcessedBatch): Promise<UpsertResult> {
    return this.withClient(async (client) => {
      await client.query("BEGIN");
      try {
        const generatedId = randomUUID();

        for (const event of batch.events) {
          await client.query(
            `INSERT INTO events
               (project_id, event_id, occurred_at, trace_id, span_id, parent_span_id, request_id, service_name, event_type, severity, payload)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             ON CONFLICT (project_id, event_id) DO NOTHING`,
            [
              projectId,
              event.eventId,
              new Date(event.timestamp),
              event.traceId ?? null,
              event.spanId ?? null,
              event.parentSpanId ?? null,
              event.requestId ?? null,
              event.service.name,
              event.eventType,
              event.severity,
              JSON.stringify(event),
            ],
          );
        }

        const upsert = await client.query<{ id: string; occurrences: number }>(
          `INSERT INTO incidents
             (id, project_id, fingerprint, title, category, status, primary_root_cause, root_cause_confidence, first_seen, last_seen, occurrences, analysis)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 1, $11)
           ON CONFLICT (project_id, fingerprint) DO UPDATE SET
             title = EXCLUDED.title,
             category = EXCLUDED.category,
             primary_root_cause = EXCLUDED.primary_root_cause,
             root_cause_confidence = EXCLUDED.root_cause_confidence,
             first_seen = LEAST(incidents.first_seen, EXCLUDED.first_seen),
             last_seen = GREATEST(incidents.last_seen, EXCLUDED.last_seen),
             occurrences = incidents.occurrences + 1,
             analysis = EXCLUDED.analysis
           RETURNING id, occurrences`,
          [
            generatedId,
            projectId,
            batch.fingerprint,
            batch.title,
            batch.category,
            "open",
            batch.primaryRootCause,
            batch.rootCauseConfidence,
            new Date(batch.firstSeen),
            new Date(batch.lastSeen),
            JSON.stringify(batch.analysis),
          ],
        );
        const row = upsert.rows[0];
        const incidentId = row?.id ?? generatedId;
        const occurrences = row ? Number(row.occurrences) : 1;
        const created = incidentId === generatedId;

        for (const event of batch.events) {
          await client.query(
            `INSERT INTO incident_events (project_id, incident_id, event_id)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [projectId, incidentId, event.eventId],
          );
        }

        // Keep all raw occurrence events, but replace the representative
        // graph atomically. Appending graph rows would merge independent
        // executions into one misleading causal chain.
        await client.query(`DELETE FROM graph_edges WHERE project_id = $1 AND incident_id = $2`, [
          projectId,
          incidentId,
        ]);
        await client.query(`DELETE FROM graph_nodes WHERE project_id = $1 AND incident_id = $2`, [
          projectId,
          incidentId,
        ]);

        for (const node of toStoredNodes(batch.analysis.graph)) {
          await client.query(
            `INSERT INTO graph_nodes
               (project_id, incident_id, node_id, node_type, service_name, layer, occurred_at, status, failure_role, root_cause_probability, metadata)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
             ON CONFLICT (project_id, incident_id, node_id) DO NOTHING`,
            [
              projectId,
              incidentId,
              node.nodeId,
              node.nodeType,
              node.serviceName,
              node.layer,
              new Date(node.occurredAt),
              node.status,
              node.failureRole,
              node.rootCauseProbability,
              JSON.stringify(node.metadata),
            ],
          );
        }

        for (const edge of toStoredEdges(batch.analysis.graph)) {
          await client.query(
            `INSERT INTO graph_edges
               (project_id, incident_id, edge_id, source_node_id, target_node_id, relation, correlation_confidence, causal_confidence, evidence, provenance)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
             ON CONFLICT (project_id, incident_id, edge_id) DO NOTHING`,
            [
              projectId,
              incidentId,
              edge.edgeId,
              edge.sourceNodeId,
              edge.targetNodeId,
              edge.relation,
              edge.correlationConfidence,
              edge.causalConfidence,
              JSON.stringify(edge.evidence),
              edge.provenance,
            ],
          );
        }

        await client.query("COMMIT");
        return { id: incidentId, occurrences, created };
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
      }
    });
  }

  async listIncidents(projectId: string, options: ListOptions = {}): Promise<IncidentSummary[]> {
    const limit = Math.min(options.limit ?? 100, 500);
    const offset = options.offset ?? 0;
    return this.withClient(async (client) => {
      const result = await client.query<IncidentRow>(
        `SELECT id, fingerprint, title, category, status, primary_root_cause, root_cause_confidence, first_seen, last_seen, occurrences
         FROM incidents WHERE project_id = $1 ORDER BY last_seen DESC LIMIT $2 OFFSET $3`,
        [projectId, limit, offset],
      );
      return result.rows.map(rowToSummary);
    });
  }

  async getIncident(projectId: string, incidentId: string): Promise<IncidentDetail | undefined> {
    return this.withClient(async (client) => {
      const result = await client.query<IncidentRow>(
        `SELECT id, fingerprint, title, category, status, primary_root_cause, root_cause_confidence, first_seen, last_seen, occurrences, analysis
         FROM incidents WHERE project_id = $1 AND id = $2`,
        [projectId, incidentId],
      );
      const row = result.rows[0];
      if (!row) return undefined;
      return { ...rowToSummary(row), analysis: row.analysis };
    });
  }

  async getGraph(projectId: string, incidentId: string): Promise<ErrorGraph | undefined> {
    return this.withClient(async (client) => {
      const exists = await client.query(
        `SELECT id FROM incidents WHERE project_id = $1 AND id = $2`,
        [projectId, incidentId],
      );
      if (exists.rows.length === 0) return undefined;
      const nodes = await client.query<NodeRow>(
        `SELECT node_id, node_type, service_name, layer, occurred_at, status, failure_role, root_cause_probability, metadata
         FROM graph_nodes WHERE project_id = $1 AND incident_id = $2 ORDER BY occurred_at`,
        [projectId, incidentId],
      );
      const edges = await client.query<EdgeRow>(
        `SELECT edge_id, source_node_id, target_node_id, relation, correlation_confidence, causal_confidence, evidence, provenance
         FROM graph_edges WHERE project_id = $1 AND incident_id = $2`,
        [projectId, incidentId],
      );
      return fromStoredGraph(mapNodes(nodes.rows), mapEdges(edges.rows));
    });
  }

  async getRootCause(projectId: string, incidentId: string): Promise<RootCauseResult | undefined> {
    const detail = await this.getIncident(projectId, incidentId);
    return detail?.analysis.rootCause;
  }

  async getTimeline(projectId: string, incidentId: string): Promise<TimelineEntry[] | undefined> {
    return this.withClient(async (client) => {
      const exists = await client.query(
        `SELECT id FROM incidents WHERE project_id = $1 AND id = $2`,
        [projectId, incidentId],
      );
      if (exists.rows.length === 0) return undefined;
      const nodes = await client.query<NodeRow>(
        `SELECT node_id, node_type, service_name, layer, occurred_at, status, failure_role, root_cause_probability, metadata
         FROM graph_nodes WHERE project_id = $1 AND incident_id = $2`,
        [projectId, incidentId],
      );
      const eventRows = await client.query<{ payload: ErrorGraphEvent }>(
        `SELECT e.payload
         FROM events e
         JOIN incident_events ie ON ie.project_id = e.project_id AND ie.event_id = e.event_id
         WHERE e.project_id = $1 AND ie.incident_id = $2`,
        [projectId, incidentId],
      );
      return buildTimeline(
        eventRows.rows.map((row) => row.payload),
        fromStoredGraph(mapNodes(nodes.rows), []),
      );
    });
  }

  async getEvents(projectId: string, incidentId: string): Promise<ErrorGraphEvent[] | undefined> {
    return this.withClient(async (client) => {
      const exists = await client.query(
        `SELECT id FROM incidents WHERE project_id = $1 AND id = $2`,
        [projectId, incidentId],
      );
      if (exists.rows.length === 0) return undefined;
      const result = await client.query<{ payload: ErrorGraphEvent; occurred_at: Date | string }>(
        `SELECT e.payload, e.occurred_at
         FROM events e
         JOIN incident_events ie ON ie.project_id = e.project_id AND ie.event_id = e.event_id
         WHERE e.project_id = $1 AND ie.incident_id = $2
         ORDER BY e.occurred_at`,
        [projectId, incidentId],
      );
      return result.rows.map((row) => row.payload);
    });
  }

  async getAgentContext(projectId: string, incidentId: string): Promise<AgentContext | undefined> {
    const detail = await this.getIncident(projectId, incidentId);
    if (!detail) return undefined;
    return createAgentContext(detail.id, detail.analysis);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

function isPool(value: Pool | PoolConfig): value is Pool {
  return "connect" in value && typeof value.connect === "function" && "end" in value;
}
