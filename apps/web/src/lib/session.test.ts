import { describe, expect, it } from "vitest";
import {
  READ_KEY_STORAGE_KEY,
  clearStoredReadKey,
  getStoredReadKey,
  setStoredReadKey,
} from "./session";

function makeStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

describe("read key session storage", () => {
  it("stores and retrieves the read key", () => {
    const storage = makeStorage();
    setStoredReadKey("eg_read_local", storage);
    expect(getStoredReadKey(storage)).toBe("eg_read_local");
    expect(storage.getItem(READ_KEY_STORAGE_KEY)).toBe("eg_read_local");
  });

  it("returns null when no key is stored", () => {
    expect(getStoredReadKey(makeStorage())).toBeNull();
  });

  it("clears a stored key", () => {
    const storage = makeStorage();
    setStoredReadKey("eg_read_local", storage);
    clearStoredReadKey(storage);
    expect(getStoredReadKey(storage)).toBeNull();
  });
});
