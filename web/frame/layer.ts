// Pablo's layer on a page Pablo did not build.
//
// A project session shows the project's own page, served by its own dev server.
// This script is added to that page on its way through Pablo's proxy. It gives
// the page what the scratch canvas has: pointing and selecting, measurements,
// Pablo's keys, and a way to say that an edit broke something. It knows nothing
// about the framework the page was built with: it only looks at the DOM.
import { createErrorWatch } from "./errors";
import { forwardKeys } from "./keys";
import { measureLine, setupLook } from "./look";
import { setupPointer } from "./pointer";
import { setupCentre } from "./centre";
import { ON as ALONE, setupSolo } from "./solo";

const post = (message: Record<string, unknown>) => window.parent.postMessage(message, "*");

// -- errors: an edit that broke the page ---------------------------------------------------

// Only what is new since a change is put down to it: see errors.ts.
const watch = createErrorWatch();
window.addEventListener("error", (event) => watch.saw(event.message || String(event.error)));
window.addEventListener("unhandledrejection", (event) => watch.saw(String(event.reason?.message ?? event.reason)));

const squeeze = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim().slice(0, 700);

/** What a dev server's own error overlay says, when one is showing. */
function overlayError(): string | null {
  const vite = document.querySelector("vite-error-overlay");
  if (vite) return squeeze((vite.shadowRoot ?? vite).textContent) || "The build failed.";
  if (document.getElementById("webpack-dev-server-client-overlay")) return "The build failed.";
  // Next.js keeps its portal in the page all the time, and its text starts with
  // a long stylesheet. Only a dialog inside it counts, and only one that is
  // actually on screen: its dev tools keep panels there, folded away, that are
  // no error at all (a notice about the Next.js version, for one).
  for (const portal of document.querySelectorAll("nextjs-portal")) {
    for (const dialog of (portal.shadowRoot ?? portal).querySelectorAll("[data-nextjs-dialog], [role='dialog']")) {
      if (dialog.getClientRects().length) return squeeze(dialog.textContent) || "The build failed.";
    }
  }
  return null;
}

// -- the layer ------------------------------------------------------------------------------

function start() {
  const pointer = setupPointer({ root: document.body, post, sourceLine: () => "", tagged: false });
  const solo = setupSolo(post);
  const centre = setupCentre(post);
  // What the page looks like before and after a change, so the change is known by what it did here.
  // A component shown on its own sits elsewhere than in the app, and a story moved to the middle
  // elsewhere than where Storybook puts it: readings of the one are not measured against the other.
  const seen = setupLook(document.body, post, () =>
    document.documentElement.hasAttribute(ALONE) ? "alone" : centre.active() ? "centred" : "",
  );
  forwardKeys(post);

  // The page changes under the pointer whenever the project hot-reloads an edit.
  let pending = 0;
  new MutationObserver(() => {
    clearTimeout(pending);
    pending = window.setTimeout(() => {
      pointer.refresh();
      solo.refresh();
      centre.refresh();
    }, 120);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style"] });
  // An edit to a stylesheet changes no element: the styles themselves are swapped, and a
  // new one counts once it has loaded. A component shown alone takes its surface from them.
  let restyled = 0;
  const restyle = () => {
    clearTimeout(restyled);
    restyled = window.setTimeout(() => solo.refresh(), 120);
  };
  new MutationObserver(restyle).observe(document.head, { childList: true, subtree: true, attributes: true, characterData: true });
  new MutationObserver(restyle).observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme"] });
  document.addEventListener("load", (event) => event.target instanceof HTMLLinkElement && restyle(), true);

  window.addEventListener("message", (event) => {
    if (event.source !== window.parent) return;
    const message = event.data as
      | { type?: string; n?: number; line?: number; id?: string; since?: string; picking?: boolean; talking?: boolean; names?: string[]; file?: string; surface?: string; on?: boolean }
      | undefined;
    if (message?.type === "ping") post({ type: "ready" });
    else if (message?.type === "pointing") pointer.configure(message);
    else if (message?.type === "unpin") pointer.unpin();
    else if (message?.type === "keep") pointer.keep();
    else if (message?.type === "away") pointer.away();
    // One component on its own, or the whole page again.
    else if (message?.type === "solo") {
      solo.show(message.names ?? [], message.file ?? "", message.surface ?? "#fff");
      void seen.reread();
    } else if (message?.type === "unsolo") {
      solo.clear();
      void seen.reread();
    }
    // A story in the middle of the canvas, or where Storybook lays it out.
    else if (message?.type === "centre") {
      centre.set(!!message.on);
      void seen.reread();
    }
    // Before an edit, note what the page shows and throws already. After it, say whether there is an error it did not have.
    // The state on screen is named when the page knows it, so a later change can be measured from it.
    else if (message?.type === "mark") {
      watch.mark(overlayError());
      seen.mark(typeof message.id === "string" ? message.id : null);
    }
    // The change has been written and the page has had time to rebuild: say what it did here.
    else if (message?.type === "look" && typeof message.id === "string") {
      void seen.look(message.id, typeof message.since === "string" ? message.since : null);
    }
    else if (message?.type === "measure" && typeof message.line === "number") {
      post({ type: "measured", n: message.n, elements: measureLine(document.body, message.line) });
    }
    else if (message?.type === "check") post({ type: "checked", n: message.n, error: watch.check(overlayError()) });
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
