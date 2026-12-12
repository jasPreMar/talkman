// What the mode puts on the designer's own page. page.ts serves this file, and the app's page brings it in
// with one tag:
//
//   <script src="http://127.0.0.1:3418/pablo.js" async></script>
//
// It listens to pi, says hello back, and keeps how things stand where anything drawn on the page can read it.
// It draws two things. A small badge in a corner says whether pi is working and what changed last. And while
// pi edits, an outline lies over whatever on the page is drawn from the lines being edited.
//
// Which element comes from which lines is asked of the framework that drew the page, through a small library
// pi serves beside this file (vendor/element-source.js). Nothing is added to the app's build for it.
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
    /**
     * Where in the code an element was written: gives a promise of { filePath, lineNumber }, or of null when
     * that is not known. It is the library's answer unless something else is put here.
     */
    sourceOf(element) {
      return window.ElementSource ? window.ElementSource.resolveSource(element) : Promise.resolve(null);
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

  // The library that knows where elements were written. Asking once about everything, when it has loaded,
  // means the first outline does not wait for what the library has to fetch.
  const library = document.createElement("script");
  library.src = `${base}/element-source.js`;
  library.async = true;
  library.onload = () => {
    for (const element of document.querySelectorAll("body *")) pablo.sourceOf(element).catch(() => {});
    library.remove();
  };
  (document.head || document.documentElement).appendChild(library);

  // One badge, bottom right, and the outlines, which lie wherever their elements are.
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
      .mark { position: fixed; box-sizing: border-box; border-radius: 4px; outline: 2px solid #f59e0b; outline-offset: 2px;
        box-shadow: 0 0 0 5px rgba(245, 158, 11, 0.22); opacity: 1; transition: opacity 0.35s ease-out, outline-color 0.2s, box-shadow 0.2s;
        animation: glow 1.1s ease-in-out infinite; }
      .mark.written { outline-color: #22c55e; box-shadow: 0 0 0 5px rgba(34, 197, 94, 0.22); animation: none; }
      .mark.out { opacity: 0; }
      @keyframes glow { 50% { box-shadow: 0 0 0 9px rgba(245, 158, 11, 0.08); } }
      @media (prefers-reduced-motion: reduce) { .dot, .mark { animation: none !important; } }
    </style>
    <div class="badge" part="badge"><span class="dot"></span><span class="words"></span></div>`;
  const badge = root.querySelector(".badge");
  const words = root.querySelector(".words");
  pablo.follow((state) => {
    if (!state) return badge.removeAttribute("data-state");
    badge.dataset.state = state.working ? "working" : state.line ? "done" : "idle";
    words.textContent = state.working ? "Working" : state.line || "Pablo";
  });

  // The outlines. `target` is where pi says the edit is. It is kept a little past the end of a run, so that
  // what was changed is seen once the page has drawn it, and then the outlines fade.
  /** How long the outlines stay once pi says nothing more of where, in milliseconds. */
  const STAY = 1600;
  /** How long lines already written wait for the page to draw them before they are looked for anyway. */
  const DRAWN_WAIT = 700;
  /** How long after the page last changed it is looked at again. */
  const SETTLE = 50;
  /** The most outlines at once, and the most elements asked about. */
  const MOST_MARKS = 40;
  const MOST_ELEMENTS = 6000;
  let target = null;
  /** The outlined elements, each with the outline drawn for it. */
  let marks = new Map();
  let looks = 0;
  let again = 0;
  let leave = 0;
  let frame = 0;

  /** A path as its parts, whichever way its slashes lean and wherever it claims to start. */
  const parts = (path) => String(path).replace(/[?#].*$/, "").replace(/\\/g, "/").replace(/^[a-z-]+:\/\/+/i, "").split("/").filter((part) => part && part !== ".");
  /**
   * How surely an element's file is the one being edited: 3 when the paths are the same, 2 when the element's
   * is the end of the whole path (it is told from some folder above the file), 1 when it only ends as the
   * path from the project's folder does, and 0 when it is another file.
   */
  function sameFile(theirs, at) {
    const a = parts(theirs);
    const whole = parts(at.path);
    const short = parts(at.file);
    const ends = (long, end) => end.length > 0 && end.length <= long.length && end.every((part, i) => part === long[long.length - end.length + i]);
    if (a.length === whole.length && ends(a, whole)) return 3;
    if (ends(whole, a)) return 2;
    return ends(a, short) ? 1 : 0;
  }

  /** The elements drawn from the lines: for each range those that start in it, or else the nearest that starts before it. */
  function pick(placed, lines) {
    const chosen = new Set();
    for (const [from, to] of lines) {
      const inside = placed.filter(([, line]) => line >= from && line <= to);
      if (inside.length) for (const [element] of inside) chosen.add(element);
      else {
        const before = Math.max(-1, ...placed.filter(([, line]) => line < from).map(([, line]) => line));
        for (const [element, line] of placed) if (line === before) chosen.add(element);
      }
    }
    // One outline around the outermost says it all: what is inside an outlined element is not outlined again.
    return [...chosen].filter((element) => { for (let up = element.parentElement; up; up = up.parentElement) if (chosen.has(up)) return false; return true; }).slice(0, MOST_MARKS);
  }

  /** Finds the elements the target's lines draw, and outlines those and no others. */
  async function look() {
    const mine = ++looks;
    const at = target;
    if (!at || !document.body) return;
    const found = [];
    await Promise.all([...document.body.querySelectorAll("*")].slice(0, MOST_ELEMENTS).map(async (element) => {
      if (element === host) return;
      try {
        const source = await pablo.sourceOf(element);
        const sure = source && source.lineNumber ? sameFile(source.filePath, at) : 0;
        if (sure) found.push([element, source.lineNumber, sure]);
      } catch {
        // Not known for this one.
      }
    }));
    if (mine !== looks || at !== target) return;
    const surest = Math.max(0, ...found.map(([, , sure]) => sure));
    const chosen = new Set(pick(found.filter(([, , sure]) => sure === surest), at.lines));
    for (const [element, mark] of marks) if (!chosen.has(element)) drop(element, mark);
    for (const element of chosen) {
      if (marks.has(element)) continue;
      const mark = document.createElement("div");
      mark.className = "mark";
      marks.set(element, mark);
      root.appendChild(mark);
    }
    for (const mark of marks.values()) mark.classList.toggle("written", at.written);
    place();
  }

  function drop(element, mark) {
    marks.delete(element);
    mark.classList.add("out");
    setTimeout(() => mark.remove(), 400);
  }

  /** Puts each outline over its element, every frame while there are any: the page may scroll or move. */
  function place() {
    cancelAnimationFrame(frame);
    for (const [element, mark] of marks) {
      const box = element.isConnected ? element.getBoundingClientRect() : null;
      const there = box && (box.width > 0 || box.height > 0);
      mark.style.display = there ? "" : "none";
      if (there) Object.assign(mark.style, { left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` });
    }
    if (marks.size) frame = requestAnimationFrame(place);
  }

  // While there is a target, the page is looked at again whenever it changes: that is how a change just
  // written is found once it is drawn. What this script draws is in its own shadow root, which is not watched.
  const watcher = new MutationObserver(() => {
    clearTimeout(again);
    again = setTimeout(look, SETTLE);
  });

  pablo.follow((state) => {
    const at = state && state.file && state.at ? { file: state.file, ...state.at } : null;
    if (at) {
      clearTimeout(leave);
      clearTimeout(again);
      const first = !target;
      target = at;
      if (first) watcher.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
      // Lines already written are of a file the page has not drawn yet: wait for it to change, though not for long.
      if (at.written) again = setTimeout(look, DRAWN_WAIT);
      else look();
    } else if (target) {
      clearTimeout(leave);
      leave = setTimeout(() => {
        target = null;
        watcher.disconnect();
        clearTimeout(again);
        looks += 1;
        for (const [element, mark] of marks) drop(element, mark);
      }, state ? STAY : 0);
    }
  });

  const mount = () => document.documentElement.appendChild(host);
  if (document.documentElement) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
