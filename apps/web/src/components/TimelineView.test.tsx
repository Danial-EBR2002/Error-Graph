// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ApiProvider } from "../api/context";
import { makeClient } from "../testing/fixtures";
import { TimelineView } from "./TimelineView";

afterEach(cleanup);

function renderTimeline(client: ReturnType<typeof makeClient>) {
  return render(
    <ApiProvider client={client}>
      <TimelineView incidentId="inc-1" />
    </ApiProvider>,
  );
}

describe("TimelineView", () => {
  it("renders timeline entries with roles", async () => {
    renderTimeline(makeClient());
    expect(await screen.findByText("database_query")).toBeInTheDocument();
    expect(screen.getByText(/root cause/i)).toBeInTheDocument();
    expect(screen.getAllByText("users-api").length).toBeGreaterThan(0);
  });

  it("shows an empty state", async () => {
    renderTimeline(makeClient({ getTimeline: () => Promise.resolve([]) }));
    expect(await screen.findByText(/no events/i)).toBeInTheDocument();
  });
});
