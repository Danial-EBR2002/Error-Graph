import { describe, expect, it } from "vitest";
import { analyzeFailure } from "@error-graph/graph-engine";
import { databaseFailureEvents } from "../../../tests/fixtures/database-failure.js";
import { createAgentContext, measureSerializedContext } from "./index.js";

describe("agent context", () => {
  it("produces compact evidence-backed context from normalized graph data", () => {
    const analysis = analyzeFailure(databaseFailureEvents);
    const context = createAgentContext("inc_test", analysis);
    expect(context.rootCause.nodeId).toBe("evt_database");
    expect(context.path.at(-1)).toContain("SignupForm.tsx");
    expect(context.affectedFiles).toContain("src/user-repository.ts");
    expect(context.evidence.length).toBeGreaterThan(0);
    expect(measureSerializedContext(context).bytes).toBeGreaterThan(0);
  });
});
