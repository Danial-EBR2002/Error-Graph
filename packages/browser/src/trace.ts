export interface PropagationPolicy {
  propagateTo: string[];
  propagateSameOrigin: boolean;
  sameOrigin?: string;
}

/**
 * Builds a predicate deciding whether `traceparent` should be attached to a given request.
 * By default only same-origin requests receive trace context so it is never leaked to
 * third-party origins.
 */
export function makeShouldPropagate(
  policy: PropagationPolicy,
): (input: RequestInfo | URL, init?: RequestInit) => boolean {
  const allowAll = policy.propagateTo.includes("*");
  const allowed = new Set(policy.propagateTo);
  const sameOrigin = normalizeOrigin(policy.sameOrigin ?? locationOrigin());
  return (input) => {
    const url = toUrl(input, sameOrigin);
    if (!url) return false;
    if (allowAll) return true;
    if (allowed.has(url.origin) || allowed.has(url.host) || allowed.has(url.hostname)) return true;
    if (policy.propagateSameOrigin && sameOrigin && url.origin === sameOrigin)
      return true;
    return false;
  };
}

export interface WrapFetchOptions {
  original: typeof fetch;
  getTraceparent: () => string;
  shouldPropagate: (input: RequestInfo | URL, init?: RequestInit) => boolean;
}

/** Wraps `fetch` to attach a W3C `traceparent` header to allowed requests without reading bodies. */
export function wrapFetch(options: WrapFetchOptions): typeof fetch {
  const wrapped: typeof fetch = (input, init) => {
    if (options.shouldPropagate(input, init)) {
      const headers = new Headers(init?.headers);
      if (!headers.has("traceparent")) headers.set("traceparent", options.getTraceparent());
      const nextInit: RequestInit = { ...(init ?? {}), headers };
      return options.original(input, nextInit);
    }
    return options.original(input, init);
  };
  return wrapped;
}

function toUrl(input: RequestInfo | URL, baseOrigin?: string): URL | undefined {
  try {
    if (typeof input === "string") return new URL(input, baseOrigin ?? "http://localhost");
    if (input instanceof URL) return input;
    if (typeof input === "object" && "url" in input)
      return new URL(input.url, baseOrigin ?? "http://localhost");
    return undefined;
  } catch {
    return undefined;
  }
}

function normalizeOrigin(origin: string | undefined): string | undefined {
  if (!origin) return undefined;
  try {
    return new URL(origin).origin;
  } catch {
    return undefined;
  }
}

function locationOrigin(): string | undefined {
  const location = (globalThis as { location?: { origin?: string } }).location;
  return normalizeOrigin(location?.origin);
}
