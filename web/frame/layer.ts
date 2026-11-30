// Pablo's layer on a page Pablo did not build.
//
// A project session shows the project's own page, served by its own dev server.
// This script is added to that page on its way through Pablo's proxy. It gives
// the page what the scratch canvas has: pointing and selecting, measurements,
// Pablo's keys, and a way to say that an edit broke something. It knows nothing
// about the framework the page was built with: it only looks at the DOM.
import { forwardKeys } from "./keys";
import { setupPointer } from "./pointer";
import { setupSolo } from "./solo";

const post = (message: Record<string, unknown>) => window.parent.postMessage(message, "*");

// -- errors: an edit that broke the page ---------------------------------------------------

let errors: string[] = [];
window.addEventListener("error", (event) => errors.push(event.message || String(event.error)));
window.addEventListener("unhandledrejection", (event) => errors.push(String(event.reason?.message ?? event.reason)));

const squeeze = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, 700);

/** What a dev server's own error overlay says, when one is showing. */
function overlayError(): string | null {
  const vite = document.querySelector("vite-error-overlay");
  if (vite) return squeeze((vite.shadowRoot ?? vite).textContent) || "The build failed.";
  if (document.getElementById("webpack-dev-server-client-overlay")) return "The build failed.";
  // Next.js keeps its portal in the page all the time, and its text starts with
  // a long stylesheet. Only the error dialog inside it counts.
  for (const portal of document.querySelectorAll("nextjs-portal")) {
    const dialog = (portal.shadowRoot ?? portal).querySelector("[data-nextjs-dialog], [role='dialog']");
    if (dialog) return squeeze(dialog.textContent) || "The build failed.";
  }
  return null;
}

const currentError = () => overlayError() ?? (errors.length ? squeeze(errors.join(" | ")) : null);

// -- the layer ------------------------------------------------------------------------------

function start() {
  const pointer = setupPointer({ root: document.body, post, sourceLine: () => "", tagged: false });
  const solo = setupSolo(post);
  forwardKeys(post);

  // The page changes under the pointer whenever the project hot-reloads an edit.
  let pending = 0;
  new MutationObserver(() => {
    clearTimeout(pending);
    pending = window.setTimeout(() => {
      pointer.refresh();
      solo.refresh();
    }, 120);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const message = event.data as
      | { type?: string; n?: number; picking?: boolean; talking?: boolean; names?: string[]; file?: string; surface?: string }
      | undefined;
    if (message?.type === "ping") post({ type: "ready" });
    else if (message?.type === "pointing") pointer.configure(message);
    else if (message?.type === "unpin") pointer.unpin();
    // One component on its own, or the whole page again.
    else if (message?.type === "solo") solo.show(message.names ?? [], message.file ?? "", message.surface ?? "#fff");
    else if (message?.type === "unsolo") solo.clear();
    // Before an edit, forget earlier errors. After it, say whether there is one now.
    else if (message?.type === "mark") errors = [];
    else if (message?.type === "check") post({ type: "checked", n: message.n, error: currentError() });
  });
  post({ type: "ready" });
}

// Only inside Pablo's canvas, and only once the page has settled: adding
// anything to a page while its framework is still starting up can upset it.
if (window.top !== window) {
  const settled = () => window.setTimeout(start, 250);
  if (document.readyState === "complete") settled();
  else window.addEventListener("load", settled);
}
