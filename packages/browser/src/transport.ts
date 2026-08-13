import type { EventSender } from "./types.js";

/** Default transport: JSON `POST` of `{ events }` to the collector endpoint. */
export function createDefaultSender(options: {
  endpoint: string;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
}): EventSender {
  const fetchFn = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  return async (batch) => {
    if (batch.length === 0) return;
    const response = await fetchFn(options.endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", ...(options.headers ?? {}) },
      body: JSON.stringify({ events: batch }),
    });
    if (!response.ok) throw new Error(`Event ingestion failed with status ${response.status}`);
  };
}
