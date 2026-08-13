export type ConsoleLevel = "error" | "warn" | "info" | "log";

/** Minimal structural target for `addEventListener`/`removeEventListener` (window or similar). */
export interface EventListenerTarget {
  addEventListener(type: string, listener: (event: unknown) => void): void;
  removeEventListener(type: string, listener: (event: unknown) => void): void;
}

export interface ConsoleLike {
  error(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  info?(...args: unknown[]): void;
  log?(...args: unknown[]): void;
}

export interface ErrorEventInfo {
  message?: string;
  error?: unknown;
  filename?: string;
  lineno?: number;
  colno?: number;
}

export interface UserActionInfo {
  action: string;
  tag?: string;
  id?: string;
  name?: string;
  label?: string;
}

interface ErrorEventLike {
  message?: unknown;
  error?: unknown;
  filename?: unknown;
  lineno?: unknown;
  colno?: unknown;
}

interface ElementLike {
  tagName?: unknown;
  id?: unknown;
  name?: unknown;
  getAttribute?: (name: string) => string | null;
}

export function installErrorListener(
  target: EventListenerTarget,
  onError: (info: ErrorEventInfo) => void,
): () => void {
  const listener = (event: unknown) => {
    const e = event as ErrorEventLike;
    onError({
      ...(typeof e.message === "string" ? { message: e.message } : {}),
      error: e.error ?? e.message,
      ...(typeof e.filename === "string" ? { filename: e.filename } : {}),
      ...(typeof e.lineno === "number" ? { lineno: e.lineno } : {}),
      ...(typeof e.colno === "number" ? { colno: e.colno } : {}),
    });
  };
  target.addEventListener("error", listener);
  return () => target.removeEventListener("error", listener);
}

export function installUnhandledRejectionListener(
  target: EventListenerTarget,
  onRejection: (reason: unknown) => void,
): () => void {
  const listener = (event: unknown) => {
    const e = event as { reason?: unknown };
    onRejection(e.reason !== undefined ? e.reason : event);
  };
  target.addEventListener("unhandledrejection", listener);
  return () => target.removeEventListener("unhandledrejection", listener);
}

export function installConsoleHook(
  consoleLike: ConsoleLike,
  levels: ConsoleLevel[],
  onMessage: (level: ConsoleLevel, args: unknown[]) => void,
): () => void {
  const record = consoleLike as ConsoleLike &
    Record<ConsoleLevel, ((...args: unknown[]) => void) | undefined>;
  const wrappedLevels: Array<{ level: ConsoleLevel; original: (...args: unknown[]) => void }> = [];
  for (const level of levels) {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- detaching the logger method is intentional
    const original = record[level];
    if (typeof original !== "function") continue;
    wrappedLevels.push({ level, original });
    record[level] = (...args: unknown[]) => {
      try {
        onMessage(level, args);
      } catch {
        // never break the monitored application
      }
      original.apply(consoleLike, args);
    };
  }
  return () => {
    for (const { level, original } of wrappedLevels) record[level] = original;
  };
}

export function installUserActionListener(
  target: EventListenerTarget,
  onAction: (info: UserActionInfo) => void,
): () => void {
  const listenerFor = (action: string) => (event: unknown) => {
    const element = (event as { target?: ElementLike }).target;
    const label =
      typeof element?.getAttribute === "function" ? element.getAttribute("aria-label") : undefined;
    onAction({
      action,
      ...(element && typeof element.tagName === "string"
        ? { tag: element.tagName.toLowerCase() }
        : {}),
      ...(element && typeof element.id === "string" && element.id !== "" ? { id: element.id } : {}),
      ...(element && typeof element.name === "string" && element.name !== ""
        ? { name: element.name }
        : {}),
      ...(typeof label === "string" && label !== "" ? { label } : {}),
    });
  };
  const click = listenerFor("click");
  const submit = listenerFor("submit");
  target.addEventListener("click", click);
  target.addEventListener("submit", submit);
  return () => {
    target.removeEventListener("click", click);
    target.removeEventListener("submit", submit);
  };
}
