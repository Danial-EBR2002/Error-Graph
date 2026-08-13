// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { IncidentSummary } from "../api/types";
import { ApiProvider } from "../api/context";
import { makeClient, sampleSummaries } from "../testing/fixtures";
import { IncidentList } from "./IncidentList";

afterEach(cleanup);

function renderList(client: ReturnType<typeof makeClient>, onSelect = vi.fn()) {
  return render(
    <ApiProvider client={client}>
      <IncidentList onSelect={onSelect} />
    </ApiProvider>,
  );
}

describe("IncidentList", () => {
  it("renders incident summaries", async () => {
    renderList(makeClient());
    expect(await screen.findByText(sampleSummaries[0]!.title)).toBeInTheDocument();
    expect(screen.getByText("Database.Constraint")).toBeInTheDocument();
    expect(screen.getByText(/3 occurrences/i)).toBeInTheDocument();
  });

  it("selects an incident when its row is clicked", async () => {
    const onSelect = vi.fn();
    renderList(makeClient(), onSelect);
    await screen.findByText(sampleSummaries[0]!.title);
    fireEvent.click(screen.getByRole("button", { name: /duplicate key/i }));
    expect(onSelect).toHaveBeenCalledWith(sampleSummaries[0]!.id);
  });

  it("shows a loading state", () => {
    renderList(makeClient({ listIncidents: () => new Promise(() => {}) }));
    expect(screen.getByRole("status")).toHaveTextContent(/loading incidents/i);
  });

  it("shows an empty state", async () => {
    renderList(makeClient({ listIncidents: () => Promise.resolve([]) }));
    expect(await screen.findByText(/no incidents/i)).toBeInTheDocument();
  });

  it("shows an error state and retries", async () => {
    const listIncidents = vi
      .fn<() => Promise<IncidentSummary[]>>()
      .mockRejectedValueOnce(new Error("nope"))
      .mockResolvedValueOnce(sampleSummaries);
    renderList(makeClient({ listIncidents }));
    expect(await screen.findByText(/failed to load incidents/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(sampleSummaries[0]!.title)).toBeInTheDocument();
    expect(listIncidents).toHaveBeenCalledTimes(2);
  });

  it("triggers the real demo failure from the dashboard", async () => {
    const triggerDemo = vi.fn().mockResolvedValue({ accepted: true as const, count: 4 });
    renderList(makeClient({ triggerDemo }));

    await screen.findByText(sampleSummaries[0]!.title);
    fireEvent.click(screen.getByRole("button", { name: /trigger database failure/i }));

    expect(triggerDemo).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("status")).toHaveTextContent(/failure accepted/i);
  });
});
