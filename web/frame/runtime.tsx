// Runs inside the sandboxed canvas frame.
//
// The parent posts `apply` messages with a state id and its source. New
// states are first rendered off-screen; only if that succeeds is the live
// design updated, and it is updated in place through react-refresh so the
// DOM, scroll position and component state survive the change.
import RefreshRuntime from "./refresh-setup";
import * as React from "react";
import { createRoot } from "react-dom/client";
import { compile, evaluate, type Compiled, type Evaluated } from "./compile";

type ApplyMessage = { type: "apply"; id: string; code: string; validate: boolean };

class Boundary extends React.Component<
  { onError: (error: unknown) => void; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const post = (message: Record<string, unknown>) => window.parent.postMessage(message, "*");

const describe = (error: unknown): string => {
  if (error instanceof Error) return `${error.name}: ${error.message}`.slice(0, 1200);
  return String(error).slice(0, 1200);
};

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

// -- live root ---------------------------------------------------------------

const liveRoot = createRoot(document.getElementById("root")!, {
  // Errors are handled by the boundary and reported to the parent.
  onCaughtError: () => {},
  onUncaughtError: (error) => post({ type: "runtime-error", id: current?.id ?? null, error: describe(error) }),
});

type Committed = { id: string; compiled: Compiled };
const cache = new Map<string, Compiled>();
let RootComponent: React.ComponentType | null = null;
let epoch = 0;
let current: Committed | null = null;
let lastGood: Committed | null = null;
let liveFailed = false;

function onLiveError(error: unknown) {
  const failedId = current?.id ?? null;
  liveFailed = true;
  post({ type: "runtime-error", id: failedId, error: describe(error) });
  // Put the previous working state back so the designer never sees a blank.
  const fallback = lastGood;
  if (fallback && fallback.id !== failedId) {
    queueMicrotask(() => {
      try {
        commit(fallback.id, fallback.compiled, evaluate(fallback.compiled));
      } catch {
        /* nothing more to fall back to */
      }
    });
  }
}

function renderLive() {
  if (!RootComponent) return;
  const Root = RootComponent;
  liveRoot.render(
    <Boundary key={epoch} onError={onLiveError}>
      <Root />
    </Boundary>,
  );
}

function commit(id: string, compiled: Compiled, evaluated: Evaluated) {
  // The default export is always the root family, whatever it is named.
  RefreshRuntime.register(evaluated.App, "__root__");
  RefreshRuntime.setSignature(evaluated.App, compiled.signature);
  for (const [name, type] of evaluated.registry) {
    if (!RefreshRuntime.isLikelyComponentType(type)) continue;
    RefreshRuntime.register(type, name);
    RefreshRuntime.setSignature(type, compiled.signature);
  }

  if (current && current.id !== id && !liveFailed) lastGood = current;
  current = { id, compiled };

  if (!RootComponent || liveFailed) {
    // First mount, or recovering from a failed render: start a fresh tree.
    liveFailed = false;
    RootComponent = evaluated.App;
    epoch += 1;
    renderLive();
  } else {
    RefreshRuntime.performReactRefresh();
  }
}

// -- off-screen validation -----------------------------------------------------

async function validate(App: React.ComponentType): Promise<void> {
  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    "position:fixed;left:0;top:0;width:100vw;height:100vh;overflow:hidden;" +
    "visibility:hidden;pointer-events:none;z-index:-1;contain:strict;";
  document.body.appendChild(host);

  let failure: unknown = null;
  const fail = (error: unknown) => {
    failure ??= error ?? new Error("Unknown render error");
  };
  const onError = (event: ErrorEvent) => fail(event.error ?? new Error(event.message));
  const onRejection = (event: PromiseRejectionEvent) => fail(event.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);

  const root = createRoot(host, { onCaughtError: () => {}, onUncaughtError: fail });
  try {
    root.render(
      <Boundary onError={fail}>
        <App />
      </Boundary>,
    );
    // Two frames: effects run, and Tailwind generates styles for new classes
    // before the live design starts using them.
    await nextFrame();
    await nextFrame();
  } finally {
    root.unmount();
    host.remove();
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  }
  if (failure) throw failure;
}

// -- messages --------------------------------------------------------------------

async function apply(message: ApplyMessage) {
  try {
    const compiled = cache.get(message.id) ?? compile(message.code);
    const evaluated = evaluate(compiled);
    if (message.validate) await validate(evaluated.App);
    cache.set(message.id, compiled);
    commit(message.id, compiled, evaluated);
    post({ type: "applied", id: message.id, ok: true });
  } catch (error) {
    post({ type: "applied", id: message.id, ok: false, error: describe(error) });
  }
}

let queue: Promise<void> = Promise.resolve();

window.addEventListener("message", (event) => {
  if (event.source !== window.parent) return;
  const message = event.data as ApplyMessage | { type: "ping" } | undefined;
  if (message?.type === "apply") queue = queue.then(() => apply(message));
  else if (message?.type === "ping") // Undo and redo belong to Pablo's history, wherever the keyboard focus is. The
// one exception is a field in the design that is being typed in, which keeps
// its own undo.
window.addEventListener("keydown", (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key !== "z" && key !== "y") return;
  const target = event.target as Element | null;
  if (target?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
  event.preventDefault();
  post({ type: "key", key, shift: event.shiftKey });
});

post({ type: "ready" });
});

// Undo and redo belong to Pablo's history, wherever the keyboard focus is. The
// one exception is a field in the design that is being typed in, which keeps
// its own undo.
window.addEventListener("keydown", (event) => {
  if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
  const key = event.key.toLowerCase();
  if (key !== "z" && key !== "y") return;
  const target = event.target as Element | null;
  if (target?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return;
  event.preventDefault();
  post({ type: "key", key, shift: event.shiftKey });
});

post({ type: "ready" });
