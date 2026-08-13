import { describe, expect, it } from "vitest";
import { databaseFailureEvents } from "../../../tests/fixtures/database-failure.js";
import { frontendFailureEvents } from "../../../tests/fixtures/failure-scenarios.js";
import { processBatch } from "./processor.js";
import { MemoryIncidentStore } from "./store/memory.js";

const current = (events: typeof databaseFailureEvents) =>
  events.map((event, index) => ({
    ...event,
    timestamp: new Date(Date.now() + index).toISOString(),
  }));

describe("incident processor", () => {
  it("stores unrelated failing traces as separate incidents", async () => {
    const store = new MemoryIncidentStore();

    const result = await processBatch(store, "project-a", [
      ...current(databaseFailureEvents),
      ...current(frontendFailureEvents),
    ]);

    expect(result.results).toHaveLength(2);
    expect(await store.listIncidents("project-a")).toHaveLength(2);
  });
});
