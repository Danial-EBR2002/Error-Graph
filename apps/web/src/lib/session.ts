export const READ_KEY_STORAGE_KEY = "errorgraph.readKey";

export interface KeyStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function resolveStorage(storage: KeyStorage | undefined): KeyStorage | undefined {
  if (storage) return storage;
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

export function getStoredReadKey(storage?: KeyStorage): string | null {
  const target = resolveStorage(storage);
  if (!target) return null;
  try {
    return target.getItem(READ_KEY_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredReadKey(value: string, storage?: KeyStorage): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.setItem(READ_KEY_STORAGE_KEY, value);
  } catch {
    // Storage unavailable; the key remains in memory only.
  }
}

export function clearStoredReadKey(storage?: KeyStorage): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.removeItem(READ_KEY_STORAGE_KEY);
  } catch {
    // Ignore.
  }
}
