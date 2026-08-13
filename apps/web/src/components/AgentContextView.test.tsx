// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ApiProvider } from "../api/context";
import { makeClient } from "../testing/fixtures";
import { AgentContextView } from "./AgentContextView";

afterEach(cleanup);

function renderContext(client: ReturnType<typeof makeClient>) {
  return render(
    <ApiProvider client={client}>
      <AgentContextView incidentId="inc-1" />
    </ApiProvider>,
  );
}

describe("AgentContextView", () => {
  it("renders summary, root cause, confidence, and related data", async () => {
    renderContext(makeClient());
    expect(await screen.findByText(/users-api failed in insert/)).toBeInTheDocument();
    expect(screen.getByText("91%")).toBeInTheDocument();
    expect(screen.getByText("Database.Constraint")).toBeInTheDocument();
    expect(screen.getByText("src/SignupForm.tsx")).toBeInTheDocument();
    expect(screen.getByText("DatabaseError")).toBeInTheDocument();
  });

  it("offers a copy action and reports serialized size", async () => {
    renderContext(makeClient());
    await screen.findByText(/users-api failed in insert/);
    expect(screen.getByRole("button", { name: /copy json/i })).toBeInTheDocument();
    expect(screen.getByText(/serialized/i)).toBeInTheDocument();
  });
});
