export { ErrorGraphBrowserClient, initErrorGraph } from "./client.js";
export { makeShouldPropagate, wrapFetch } from "./trace.js";
export { createDefaultSender } from "./transport.js";
export {
  installConsoleHook,
  installErrorListener,
  installUnhandledRejectionListener,
  installUserActionListener,
} from "./hooks.js";
export type {
  BrowserInitOptions,
  CaptureInput,
  EventSender,
  ResolvedBrowserOptions,
} from "./types.js";
export type {
  ConsoleLevel,
  ConsoleLike,
  ErrorEventInfo,
  EventListenerTarget,
  UserActionInfo,
} from "./hooks.js";
