import { describe, expect, it } from "vitest";
import { processBatch } from "../processor.js";
import { failingEvents } from "../test-helpers.js";
import { MemoryIncidentStore } from "./memory.js";

describe("MemoryIncidentStore", () => {
  it("groups repeated failures by fingerprint", async () => {
    const store = new MemoryIncidentStore();
    const first = await processBatch(store, "proj", failingEvents());
    const second = await processBatch(store, "proj", failingEvents());
    expect(first.recorded).toBe(true);
    expect(second.recorded).toBe(true);
    expect(first.results[0]?.id).toBe(second.results[0]?.id);
    expect(second.results[0]?.occurrences).toBe(2);
    expect(second.results[0]?.created).toBe(false);
    const list = await store.listIncidents("proj");
    expect(list).toHaveLength(1);
    expect(list[0]?.occurrences).toBe(2);
  });

  it("keeps raw occurrence events but replaces the representative graph", async () => {
    const store = new MemoryIncidentStore();
    await processBatch(store, "proj", failingEvents());
    const repeated = failingEvents().map((event) => {
      const links = event.links?.map((link) => ({ ...link, eventId: `${link.eventId}_latest` }));
      return {
        ...event,
        eventId: `${event.eventId}_latest`,
        ...(links ? { links } : {}),
      };
    });
    const result = await processBatch(store, "proj", repeated);
    const id = result.results[0]?.id;
    expect(id).toBeDefined();
    if (!id) return;

    expect((await store.getEvents("proj", id))?.map((event) => event.eventId)).toHaveLength(4);
    expect((await store.getGraph("proj", id))?.nodes.map((node) => node.id).sort()).toEqual([
      "evt_db_latest",
      "evt_exc_latest",
    ]);
    expect((await store.getRootCause("proj", id))?.primaryRootCause).toBe("evt_db_latest");
  });

  it("produces a deterministic incident id for the same fingerprint", async () => {
    const a = new MemoryIncidentStore();
    const b = new MemoryIncidentStore();
    const resultA = await processBatch(a, "proj", failingEvents());
    const resultB = await processBatch(b, "proj", failingEvents());
    expect(resultA.results[0]?.id).toBe(resultB.results[0]?.id);
  });

  it("isolates incidents between projects", async () => {
    const store = new MemoryIncidentStore();
    const resultA = await processBatch(store, "project-a", failingEvents());
    const resultB = await processBatch(store, "project-b", failingEvents());
    const idA = resultA.results[0]?.id;
    const idB = resultB.results[0]?.id;
    expect(idA).toBeDefined();
    expect(idB).toBeDefined();
    if (!idA || !idB) return;

    const listA = await store.listIncidents("project-a");
    expect(listA.map((incident) => incident.id)).toEqual([idA]);
    expect(await store.getIncident("project-a", idB)).toBeUndefined();
    expect(await store.getGraph("project-a", idB)).toBeUndefined();
    expect(await store.getEvents("project-a", idB)).toBeUndefined();
    expect(await store.getTimeline("project-a", idB)).toBeUndefined();
    expect(await store.getAgentContext("project-a", idB)).toBeUndefined();
  });

  it("serves the full read surface from a recorded incident", async () => {
    const store = new MemoryIncidentStore();
    const result = await processBatch(store, "proj", failingEvents());
    const id = result.results[0]?.id;
    expect(id).toBeDefined();
    if (!id) return;

    const incident = await store.getIncident("proj", id);
    expect(incident?.occurrences).toBe(1);
    expect(incident?.analysis.rootCause.primaryRootCause).toBe("evt_db");

    const graph = await store.getGraph("proj", id);
    expect(graph?.nodes).toHaveLength(2);
    expect(graph?.edges.length ?? 0).toBeGreaterThan(0);

    const timeline = await store.getTimeline("proj", id);
    expect(timeline?.map((entry) => entry.eventId).sort()).toEqual(["evt_db", "evt_exc"]);

    const events = await store.getEvents("proj", id);
    expect(events?.map((event) => event.eventId).sort()).toEqual(["evt_db", "evt_exc"]);

    const context = await store.getAgentContext("proj", id);
    expect(context?.incidentId).toBe(id);
    expect(context?.rootCause.nodeId).toBe("evt_db");
  });

  it("returns empty results for unknown projects and incidents", async () => {
    const store = new MemoryIncidentStore();
    expect(await store.listIncidents("unknown")).toEqual([]);
    expect(await store.getIncident("unknown", "nope")).toBeUndefined();
  });
});
