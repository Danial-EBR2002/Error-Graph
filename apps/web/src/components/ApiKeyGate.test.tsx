// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiKeyGate } from "./ApiKeyGate";

afterEach(cleanup);

describe("ApiKeyGate", () => {
  it("submits a non-empty key", () => {
    const onSubmit = vi.fn();
    render(<ApiKeyGate onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText(/read api key/i), {
      target: { value: "eg_read_local" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save key/i }));
    expect(onSubmit).toHaveBeenCalledWith("eg_read_local");
  });

  it("shows an error instead of submitting an empty key", () => {
    const onSubmit = vi.fn();
    render(<ApiKeyGate onSubmit={onSubmit} />);
    fireEvent.click(screen.getByRole("button", { name: /save key/i }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/enter a read key/i);
  });
});
