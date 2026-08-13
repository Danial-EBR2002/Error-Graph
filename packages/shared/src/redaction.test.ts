import { describe, expect, it } from "vitest";
import { redactTelemetry } from "./index.js";

describe("telemetry redaction", () => {
  it("redacts sensitive keys recursively without mutating input", () => {
    const input = {
      user: { password: "secret", profile: { email: "safe@example.test" } },
      authorization: "Bearer abc",
    };
    const output = redactTelemetry(input);
    expect(output).toEqual({
      user: { password: "[REDACTED]", profile: { email: "safe@example.test" } },
      authorization: "[REDACTED]",
    });
    expect(input.user.password).toBe("secret");
  });

  it("masks secret-shaped values and bounds nesting", () => {
    const output = redactTelemetry({
      note: "token ghp_abcdefghijklmnopqrstuvwxyz1234567890",
      nested: { a: { b: { c: { d: { e: "too deep" } } } } },
    });
    expect((output as { note: string }).note).not.toContain("ghp_");
    expect(JSON.stringify(output)).not.toContain("too deep");
  });

  it("does not invoke telemetry getters and bounds object width", () => {
    let getterCalls = 0;
    const input: Record<string, unknown> = Object.fromEntries(
      Array.from({ length: 5 }, (_, index) => [`field${index}`, index]),
    );
    Object.defineProperty(input, "hostile", {
      enumerable: true,
      get: () => {
        getterCalls += 1;
        throw new Error("captured telemetry must not execute");
      },
    });

    const output = redactTelemetry(input, { maxObjectKeys: 3 });

    expect(getterCalls).toBe(0);
    expect(Object.keys(output as object)).toHaveLength(4);
    expect(output).toMatchObject({ "[TRUNCATED_KEYS]": 3 });
  });

  it("preserves repeated references that are not circular", () => {
    const shared = { status: "safe" };

    expect(redactTelemetry({ first: shared, second: shared })).toEqual({
      first: { status: "safe" },
      second: { status: "safe" },
    });
  });
});
