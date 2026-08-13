// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiProvider } from "../api/context";
import { INCIDENT_ID, makeClient, sampleIncident } from "../testing/fixtures";
import { IncidentDetail } from "./IncidentDetail";

vi.mock("@xyflow/react", () => import("../testing/xyflowMock"));

afterEach(cleanup);

function renderDetail(client: ReturnType<typeof makeClient>) {
  return render(
    <ApiProvider client={client}>
      <IncidentDetail incidentId={INCIDENT_ID} />
    </ApiProvider>,
  );
}

describe("IncidentDetail", () => {
  it("renders the incident header", async () => {
    renderDetail(makeClient());
    expect(await screen.findByRole("heading", { name: sampleIncident.title })).toBeInTheDocument();
    expect(screen.getByText("Database.Constraint")).toBeInTheDocument();
    expect(screen.getByText(/3 occurrences/i)).toBeInTheDocument();
  });

  it("defaults to the Graph tab", async () => {
    renderDetail(makeClient());
    await screen.findByRole("heading", { name: sampleIncident.title });
    expect(screen.getByRole("tab", { name: "Graph" })).toHaveAttribute("aria-selected", "true");
  });

  it("switches to the Raw Events tab", async () => {
    renderDetail(makeClient());
    await screen.findByRole("heading", { name: sampleIncident.title });
    fireEvent.click(screen.getByRole("tab", { name: "Raw Events" }));
    expect(await screen.findByText("evt_database")).toBeInTheDocument();
  });

  it("switches to the AI Context tab", async () => {
    renderDetail(makeClient());
    await screen.findByRole("heading", { name: sampleIncident.title });
    fireEvent.click(screen.getByRole("tab", { name: "AI Context" }));
    expect(await screen.findByText(/users-api failed in insert/)).toBeInTheDocument();
  });
});
