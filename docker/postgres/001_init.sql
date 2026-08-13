BEGIN;

CREATE TABLE projects (
  id UUID PRIMARY KEY,
  name TEXT NOT NULL,
  ingest_key_hash TEXT NOT NULL UNIQUE,
  read_key_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE events (
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  trace_id CHAR(32),
  span_id CHAR(16),
  parent_span_id CHAR(16),
  request_id TEXT,
  service_name TEXT NOT NULL,
  event_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  payload JSONB NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, event_id),
  CHECK (octet_length(payload::text) <= 65536)
);
CREATE INDEX events_project_trace_time_idx ON events (project_id, trace_id, occurred_at) WHERE trace_id IS NOT NULL;
CREATE INDEX events_project_request_time_idx ON events (project_id, request_id, occurred_at) WHERE request_id IS NOT NULL;
CREATE INDEX events_project_service_time_idx ON events (project_id, service_name, occurred_at DESC);

-- Development demo target. The API exercises this real unique constraint only
-- when ERROR_GRAPH_ALLOW_DEMO=true; production deployments should disable it.
CREATE TABLE demo_users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE incidents (
  id UUID PRIMARY KEY,
  project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  primary_root_cause TEXT NOT NULL,
  root_cause_confidence DOUBLE PRECISION NOT NULL CHECK (root_cause_confidence BETWEEN 0 AND 1),
  first_seen TIMESTAMPTZ NOT NULL,
  last_seen TIMESTAMPTZ NOT NULL,
  occurrences INTEGER NOT NULL DEFAULT 1 CHECK (occurrences > 0),
  analysis JSONB NOT NULL,
  UNIQUE (project_id, id),
  UNIQUE (project_id, fingerprint)
);
CREATE INDEX incidents_project_last_seen_idx ON incidents (project_id, last_seen DESC);
CREATE INDEX incidents_project_category_idx ON incidents (project_id, category, last_seen DESC);

CREATE TABLE incident_events (
  project_id UUID NOT NULL,
  incident_id UUID NOT NULL,
  event_id TEXT NOT NULL,
  PRIMARY KEY (project_id, incident_id, event_id),
  FOREIGN KEY (project_id, incident_id) REFERENCES incidents(project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, event_id) REFERENCES events(project_id, event_id) ON DELETE CASCADE
);

CREATE TABLE graph_nodes (
  project_id UUID NOT NULL,
  incident_id UUID NOT NULL,
  node_id TEXT NOT NULL,
  node_type TEXT NOT NULL,
  service_name TEXT NOT NULL,
  layer TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL,
  failure_role TEXT NOT NULL,
  root_cause_probability DOUBLE PRECISION CHECK (root_cause_probability BETWEEN 0 AND 1),
  metadata JSONB NOT NULL,
  PRIMARY KEY (project_id, incident_id, node_id),
  UNIQUE (project_id, incident_id, node_id),
  UNIQUE (incident_id, node_id),
  FOREIGN KEY (project_id, incident_id) REFERENCES incidents(project_id, id) ON DELETE CASCADE
);
CREATE INDEX graph_nodes_incident_time_idx ON graph_nodes (incident_id, occurred_at);

CREATE TABLE graph_edges (
  project_id UUID NOT NULL,
  incident_id UUID NOT NULL,
  edge_id TEXT NOT NULL,
  source_node_id TEXT NOT NULL,
  target_node_id TEXT NOT NULL,
  relation TEXT NOT NULL,
  correlation_confidence DOUBLE PRECISION NOT NULL CHECK (correlation_confidence BETWEEN 0 AND 1),
  causal_confidence DOUBLE PRECISION NOT NULL CHECK (causal_confidence BETWEEN 0 AND 1),
  evidence JSONB NOT NULL,
  provenance TEXT NOT NULL,
  PRIMARY KEY (project_id, incident_id, edge_id),
  UNIQUE (incident_id, edge_id),
  FOREIGN KEY (project_id, incident_id) REFERENCES incidents(project_id, id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, incident_id, source_node_id) REFERENCES graph_nodes(project_id, incident_id, node_id) ON DELETE CASCADE,
  FOREIGN KEY (project_id, incident_id, target_node_id) REFERENCES graph_nodes(project_id, incident_id, node_id) ON DELETE CASCADE
);
CREATE INDEX graph_edges_incident_source_idx ON graph_edges (incident_id, source_node_id);
CREATE INDEX graph_edges_incident_target_idx ON graph_edges (incident_id, target_node_id);

INSERT INTO projects (id, name, ingest_key_hash, read_key_hash)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'Local development',
  '047cba445f2ead596e012c384a0bfaf82f98087389e46c76d5aeaca8530a7dfd',
  'a14e654767d3bb4fcba2837120f764e228634405d2d06d8cffa31eee5d7ed1db'
);

INSERT INTO demo_users (id, email)
VALUES ('00000000-0000-4000-8000-000000000010', 'duplicate@example.test');

COMMIT;
