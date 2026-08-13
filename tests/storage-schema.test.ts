import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  fileURLToPath(new URL("../docker/postgres/001_init.sql", import.meta.url)),
  "utf8",
);

describe("PostgreSQL project isolation", () => {
  it("binds incident child rows to the owning project at the database boundary", () => {
    expect(migration).toContain("UNIQUE (project_id, id)");
    expect(migration).toContain(
      "FOREIGN KEY (project_id, incident_id) REFERENCES incidents(project_id, id)",
    );
  });

  it("prevents graph edges from linking nodes in another project", () => {
    expect(migration).toContain(
      "FOREIGN KEY (project_id, incident_id, source_node_id) REFERENCES graph_nodes(project_id, incident_id, node_id)",
    );
    expect(migration).toContain(
      "FOREIGN KEY (project_id, incident_id, target_node_id) REFERENCES graph_nodes(project_id, incident_id, node_id)",
    );
  });
});
