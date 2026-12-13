// What the mode puts on the designer's own page. page.ts serves this file, and the app's page brings it in
// with one tag:
//
//   <script src="http://127.0.0.1:3418/pablo.js" async></script>
//
// It listens to pi, says hello back, and keeps how things stand where anything drawn on the page can read it.
// For now it draws one thing: a small badge in a corner that says whether pi is working and what changed
// last. That is a stand-in to show the channel works; what is really to be shown is built on `pablo` below.
//
// It touches nothing of the page's own: what it draws is in a shadow root on one element of its own, and
// when pi is not there it draws nothing and quietly keeps trying.
(() => {
  if (window.__pablo) return;
  const base = new URL(document.currentScript.src).origin;

  const followers = new Set();
  const pablo = {
    /** How things stand in pi, or null while pi is not there: { working, file, line }. */
    state: null,
    /** Calls `fn(state)` now and each time the state changes. Gives a function that stops it. */
    follow(fn) {
      followers.add(fn);
      fn(pablo.state);
      return () => followers.delete(fn);
    },
    /** Says something to pi: a kind, and whatever goes with it. */
    say(type, more = {}) {
      // Sent as plain text so the browser asks no leave first; pi reads it as JSON.
      return fetch(`${base}/say`, { method: "POST", body: JSON.stringify({ ...more, type }) }).then((response) => response.ok, () => false);
    },
  };
  window.__pablo = pablo;

  function set(state) {
    pablo.state = state;
    for (const fn of followers) fn(state);
  }

  // EventSource tries again by itself when pi goes away or is reloaded.
  const source = new EventSource(`${base}/events`);
  source.onopen = () => pablo.say("hello", { url: location.href });
  source.onmessage = (event) => set(JSON.parse(event.data));
  source.onerror = () => set(null);

  // The stand-in: one badge, bottom right.
  const host = document.createElement("pablo-overlay");
  host.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:2147483647;pointer-events:none;";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      .badge { display: none; align-items: center; gap: 6px; padding: 4px 9px; border-radius: 999px;
        font: 12px/1.4 ui-sans-serif, system-ui, sans-serif; color: #fff; background: rgba(20, 20, 20, 0.82);
        max-width: 60vw; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .badge[data-state] { display: inline-flex; }
      .dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: #6b7280; }
      [data-state="working"] .dot { background: #f59e0b; animation: pulse 0.9s ease-in-out infinite; }
      [data-state="done"] .dot { background: #22c55e; }
      @keyframes pulse { 50% { opacity: 0.25; } }
      @media (prefers-reduced-motion: reduce) { .dot { animation: none !important; } }
    </style>
    <div class="badge" part="badge"><span class="dot"></span><span class="words"></span></div>`;
  const badge = root.querySelector(".badge");
  const words = root.querySelector(".words");
  pablo.follow((state) => {
    if (!state) return badge.removeAttribute("data-state");
    badge.dataset.state = state.working ? "working" : state.line ? "done" : "idle";
    words.textContent = state.working ? "Working" : state.line || "Pablo";
  });
  const mount = () => document.documentElement.appendChild(host);
  if (document.documentElement) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
