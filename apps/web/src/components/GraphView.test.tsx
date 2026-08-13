// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ErrorGraph } from "@error-graph/shared";
import { ApiProvider } from "../api/context";
import { makeClient } from "../testing/fixtures";
import { GraphView } from "./GraphView";

vi.mock("@xyflow/react", () => import("../testing/xyflowMock"));

afterEach(cleanup);

function renderGraph(client: ReturnType<typeof makeClient>) {
  return render(
    <ApiProvider client={client}>
      <GraphView incidentId="inc-1" />
    </ApiProvider>,
  );
}

describe("GraphView", () => {
  it("renders graph nodes from the API", async () => {
    renderGraph(makeClient());
    expect(await screen.findByText(/duplicate key violates unique constraint/)).toBeInTheDocument();
    expect(screen.getByTestId("react-flow")).toBeInTheDocument();
  });

  it("shows an empty state when there are no nodes", async () => {
    renderGraph(makeClient({ getGraph: () => Promise.resolve({ nodes: [], edges: [] }) }));
    expect(await screen.findByText(/no graph data/i)).toBeInTheDocument();
  });

  it("shows an error state and retries", async () => {
    const getGraph = vi
      .fn<() => Promise<ErrorGraph>>()
      .mockRejectedValueOnce(new Error("nope"))
      .mockResolvedValueOnce({ nodes: [], edges: [] });
    renderGraph(makeClient({ getGraph }));
    expect(await screen.findByText(/failed to load graph/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByText(/no graph data/i)).toBeInTheDocument();
    expect(getGraph).toHaveBeenCalledTimes(2);
  });
});
