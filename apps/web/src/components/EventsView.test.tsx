// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ApiProvider } from "../api/context";
import { makeClient } from "../testing/fixtures";
import { EventsView } from "./EventsView";

afterEach(cleanup);

function renderEvents(client: ReturnType<typeof makeClient>) {
  return render(
    <ApiProvider client={client}>
      <EventsView incidentId="inc-1" />
    </ApiProvider>,
  );
}

describe("EventsView", () => {
  it("renders raw event fields as text", async () => {
    renderEvents(makeClient());
    expect(await screen.findByText("evt_database")).toBeInTheDocument();
    expect(screen.getByText("PostgresError")).toBeInTheDocument();
    expect(screen.getByText(/src\/user-repository\.ts/)).toBeInTheDocument();
  });

  it("renders untrusted telemetry as literal text, never HTML", async () => {
    const evil = "<script>alert('xss')</script>";
    renderEvents(
      makeClient({
        getEvents: () =>
          Promise.resolve([
            {
              eventId: "evt_x",
              timestamp: "2025-01-01T12:00:00.000Z",
              service: { name: "svc" },
              eventType: "exception",
              severity: "error",
              error: { type: "Evil", message: evil },
            },
          ]),
      }),
    );
    expect(await screen.findByText(evil)).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
  });
});
