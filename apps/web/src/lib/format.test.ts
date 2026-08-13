import { describe, expect, it } from "vitest";
import {
  formatBytes,
  formatConfidence,
  formatDateTime,
  formatRelative,
  formatTime,
  shortId,
  truncate,
} from "./format";

describe("formatDateTime", () => {
  it("renders an ISO timestamp as UTC date and time", () => {
    expect(formatDateTime("2025-01-01T12:00:00.100Z")).toBe("2025-01-01 12:00:00");
  });

  it("returns the original value when the date is not parseable", () => {
    expect(formatDateTime("not-a-date")).toBe("not-a-date");
  });
});

describe("formatTime", () => {
  it("renders only the UTC time portion", () => {
    expect(formatTime("2025-01-01T12:00:00.100Z")).toBe("12:00:00");
  });
});

describe("formatRelative", () => {
  const now = "2025-01-01T12:00:00.000Z";

  it("reports sub-second differences as just now", () => {
    expect(formatRelative("2025-01-01T12:00:00.000Z", now)).toBe("just now");
  });

  it("reports seconds", () => {
    expect(formatRelative("2025-01-01T11:59:15.000Z", now)).toBe("45s ago");
  });

  it("reports minutes", () => {
    expect(formatRelative("2025-01-01T11:58:00.000Z", now)).toBe("2m ago");
  });

  it("reports hours", () => {
    expect(formatRelative("2025-01-01T10:00:00.000Z", now)).toBe("2h ago");
  });

  it("reports days", () => {
    expect(formatRelative("2024-12-31T12:00:00.000Z", now)).toBe("1d ago");
  });
});

describe("formatConfidence", () => {
  it("rounds a fraction to a percentage", () => {
    expect(formatConfidence(0.84)).toBe("84%");
    expect(formatConfidence(0.845)).toBe("85%");
  });

  it("clamps to the 0..1 range", () => {
    expect(formatConfidence(1.5)).toBe("100%");
    expect(formatConfidence(-0.2)).toBe("0%");
  });
});

describe("formatBytes", () => {
  it("renders byte, kilobyte, and megabyte magnitudes", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1024)).toBe("1.0 KB");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(1048576)).toBe("1.0 MB");
  });
});

describe("shortId", () => {
  it("leaves short ids untouched", () => {
    expect(shortId("abc")).toBe("abc");
  });

  it("truncates long ids with an ellipsis", () => {
    expect(shortId("1234567890abcdef")).toBe("12345678…");
  });
});

describe("truncate", () => {
  it("leaves short text untouched", () => {
    expect(truncate("hello world", 20)).toBe("hello world");
  });

  it("truncates long text with an ellipsis", () => {
    expect(truncate("hello world", 8)).toBe("hello w…");
  });
});
