// What the mode puts on the designer's own page. page.ts serves this file, and the app's page brings it in
// with one tag:
//
//   <script src="http://127.0.0.1:3418/pablo.js" async></script>
//
// It listens to pi, says hello back, and keeps how things stand where anything drawn on the page can read it.
// It draws two things. A small badge in a corner says whether pi is working and what changed last. And while
// pi edits, an outline lies over whatever on the page is drawn from the lines being edited.
//
// Which element comes from which lines is read from React, which while developing keeps for every element
// the place in the built code where it was written. A small library pi serves beside this file
// (vendor/bippy.js) reads that and turns it back into a line of the file, and where it cannot, the app's own
// development server is asked. Nothing is added to the app's build for it.
//
// And while pi draws a change a piece at a time, before the edit is made, it tells pi when the page fails,
// and when the page has drawn a piece without failing: pi waits for that before it writes the next one.
//
// It touches nothing of the page's own: what it draws is in a shadow root on one element of its own, what
// goes wrong on the page it only listens for, and when pi is not there it draws nothing and quietly keeps trying.
(() => {
  if (window.__pablo) return;
  const base = new URL(document.currentScript.src).origin;

  const followers = new Set();
  const pablo = {
    /** How things stand in pi, or null while pi is not there: { working, file, line, at }. */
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
    async sourceOf(element) {
      const fiber = fiberOf(element);
      if (!fiber) return null;
      // A development server that knows its own built code is asked first: it is right about code it drew
      // itself and code it swapped in after an edit, which a source map fetched from here is not.
      const place = placeOf(fiber);
      const asked = place && (await original(place));
      if (asked || (place && unanswered === false)) return asked;
      const library = window.__pabloSource;
      const source = library ? await library.getSource(fiber) : null;
      if (!source || !source.fileName || BUILT.test(source.fileName)) return null;
      return { filePath: library.normalizeFileName(source.fileName), lineNumber: source.lineNumber };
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

  /** Whether the development server's error dialog is up. */
  function dialog() {
    const next = document.querySelector("nextjs-portal");
    return Boolean((next && next.shadowRoot && next.shadowRoot.querySelector("[data-nextjs-dialog]")) || document.querySelector("vite-error-overlay"));
  }
  /** Whether the dialog was up when last looked for. pi is told each time that changes, and with each hello. */
  let failing = false;

  // EventSource tries again by itself when pi goes away or is reloaded.
  const source = new EventSource(`${base}/events`);
  source.onopen = () => {
    failing = dialog();
    pablo.say("hello", { url: location.href, failing });
  };
  source.onmessage = (event) => set(JSON.parse(event.data));
  source.onerror = () => set(null);

  // A change drawn a piece at a time (`at.early`) is code the model has not finished typing, put in the file
  // for the page to draw. If the page fails on a piece, pi is told, and takes back what it drew: the edit is
  // then made when it is whole. What counts as failing: an error no one caught, a promise that failed with
  // no one to catch it, and the development server's own error dialog coming up, which Next.js shows for an
  // error and Vite for code it cannot build. At any other time these are the app's own, and no error is told.
  const drawing = () => Boolean(pablo.state && pablo.state.at && pablo.state.at.early);
  /** The piece being drawn, as pi numbers them. 0: none is. */
  const piece = () => (drawing() && pablo.state.at.piece) || 0;
  /** The last piece the page failed on. */
  let failedOn = 0;
  const failed = (message) => {
    if (!drawing()) return;
    failedOn = piece();
    pablo.say("error", { message: String(message).slice(0, 300) });
  };
  addEventListener("error", (event) => failed(event.message));
  addEventListener("unhandledrejection", (event) => failed((event.reason && event.reason.message) || event.reason));

  // The dialog is looked for all the while pi is there, and pi is told when it comes up and when it goes.
  // While it is up pi draws nothing a piece at a time. A development server that shows an error may load the
  // page afresh at the next change to a file, and a page loaded while a piece it fails on is in the file is
  // the app's error page, which does not come back by itself: so the next change is made whole.
  /** How often the dialog is looked for, in milliseconds. */
  const DIALOG_EVERY = 100;
  /** Looks for the dialog. With `mine`, one that has come up is taken for the doing of the change being drawn. */
  function lookForDialog(mine) {
    const now = dialog();
    if (now === failing) return;
    failing = now;
    if (now && mine) failed("The development server is showing an error.");
    pablo.say("page", { failing });
  }
  setInterval(() => {
    if (pablo.state) lookForDialog(true);
  }, DIALOG_EVERY);
  // One already up when a change begins to be drawn is not that change's doing.
  let wasDrawing = false;
  pablo.follow(() => {
    if (drawing() && !wasDrawing) lookForDialog(false);
    wasDrawing = drawing();
  });

  // pi does not write the next piece until it hears that the page drew the last one, or a while has passed
  // with no word. So a piece the page fails on is the last thing put in the file before pi takes it back,
  // and whatever loads the page afresh after the error finds a file that draws. A piece is drawn when the
  // page's own body has changed after the piece came and, a moment later, nothing has failed. What changes
  // outside the body does not count (a style sheet arrives before what it is for), nor does what this script
  // draws, which is not in the body. A piece that changes nothing to see is never said to be drawn.
  /** How long after the page changed a piece is said to be drawn, in milliseconds: an error has shown by then. */
  const DRAWN_AFTER = 50;
  /** The piece the page was last seen to change after. */
  let changedOn = 0;
  const drew = new MutationObserver((records) => {
    const now = piece();
    const body = document.body;
    if (!now || now === changedOn || !body || !records.some((record) => body.contains(record.target))) return;
    changedOn = now;
    setTimeout(() => {
      if (piece() !== now || failedOn === now) return;
      lookForDialog(true);
      if (!failing && failedOn !== now) pablo.say("drawn", { piece: now });
    }, DRAWN_AFTER);
  });
  pablo.follow(() => {
    if (drawing()) drew.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    else drew.disconnect();
  });

  // Where React says an element was written is a place in built code: an address, a line and a column.
  const BUILT = /^(https?|about|rsc|file):/;
  /** What React keeps on an element it drew, or null for an element React did not draw. */
  function fiberOf(element) {
    for (const key of Object.keys(element)) if (key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$")) return element[key];
    return null;
  }
  /** The place a fiber's element was written, as React keeps it: the first step of its stack past React's own. */
  function placeOf(fiber) {
    const stack = fiber._debugStack && typeof fiber._debugStack.stack === "string" ? fiber._debugStack.stack.split("\n") : [];
    const found = /^\s*at (?:(\S+) \()?((?:https?|about|rsc|file):.*):(\d+):(\d+)\)?$/.exec(stack[2] || "");
    return found ? { name: found[1] || "<unknown>", file: found[2], line: Number(found[3]), column: Number(found[4]) } : null;
  }

  // The development server of Next.js turns such places back into lines of files, many at once, at this
  // address. It wants each as a file in its own build folder. For code the server drew, React gives that
  // file with its own words around it. For code the browser was sent, the folder is learned from the first.
  // Where nothing answers here, the library's own way is used: the source maps the browser can fetch.
  const ASK = "/__nextjs_original-stack-frames";
  const SERVER = /^(?:about|rsc):\/\/React\/[^/]*\/(.*?)(?:\?\d+)?$/;
  /** The server's build folder as an address ending in a slash, "" before it is known. */
  let built = "";
  /** Whether nothing answers at the address: null until it has been tried. */
  let unanswered = null;
  let answers = new Map();
  let asking = [];
  /** The file the server knows a place by, or "" when that cannot be said yet. */
  function fileOf(place) {
    const server = SERVER.exec(place.file);
    if (server) {
      const file = decodeURI(server[1]);
      const folder = /^(file:\/\/.*?\/)server\//.exec(file);
      if (folder) built = folder[1];
      return file;
    }
    if (place.file.startsWith("file:")) return place.file;
    if (!built) {
      // The page itself always has something the server drew: its outermost elements.
      for (const element of [document.documentElement, document.body]) {
        const fiber = element && fiberOf(element);
        const outer = fiber && placeOf(fiber);
        if (outer && SERVER.test(outer.file)) fileOf(outer);
      }
    }
    const url = new URL(place.file);
    return built && url.pathname.startsWith("/_next/") ? built + url.pathname.slice("/_next/".length) + url.search : "";
  }
  function original(place) {
    if (unanswered) return Promise.resolve(null);
    const key = `${place.file}:${place.line}:${place.column}`;
    if (!answers.has(key)) {
      answers.set(key, new Promise((done) => {
        if (!asking.length) setTimeout(ask, 0);
        asking.push({ place, done });
      }));
    }
    return answers.get(key);
  }
  async function ask() {
    const all = asking.map((one) => ({ ...one, file: fileOf(one.place) }));
    asking = [];
    for (const server of [true, false]) {
      const some = all.filter(({ place }) => SERVER.test(place.file) === server);
      const sent = some.filter(({ file }) => file);
      let results = [];
      if (sent.length && !unanswered) {
        try {
          const frames = sent.map(({ place, file }) => ({ file, methodName: place.name, line1: place.line, column1: place.column, arguments: [] }));
          const response = await fetch(ASK, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frames, isServer: server, isEdgeServer: false, isAppDirectory: true }) });
          // Only an address that is not there means no such server. Anything else may pass: it is tried again.
          if (response.ok) results = await response.json();
          if (response.ok || response.status === 404 || response.status === 405) unanswered = !response.ok;
        } catch {
          // No answer this time.
        }
      }
      for (const { file, done } of some) {
        const result = file ? results[sent.findIndex((one) => one.file === file && one.done === done)] : null;
        const found = result && result.status === "fulfilled" && result.value ? result.value.originalStackFrame : null;
        // A place it could not turn back comes back as it was sent.
        done(found && found.file && found.line1 && !found.ignored && !BUILT.test(found.file) && !found.file.startsWith("/_next/") ? { filePath: found.file, lineNumber: found.line1 } : null);
      }
    }
  }

  // The library that reads where elements were written. Asking once about everything, when it has loaded,
  // means the first outline does not wait for what the library has to fetch.
  const library = document.createElement("script");
  library.src = `${base}/source.js`;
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
  /** How long the outlines stay once the change is seen drawn: just long enough to be seen turned green. */
  const SEEN = 250;
  /** How long lines already written wait for the page to draw them before they are looked for anyway. */
  const DRAWN_WAIT = 700;
  /** How long after the page last changed it is looked at again. */
  const SETTLE = 50;
  /** The most outlines at once, and the most elements asked about. */
  const MOST_MARKS = 40;
  /** How far inside the page's edge an outline is kept, so that all of its line shows. */
  const EDGE = 6;
  const MOST_ELEMENTS = 6000;
  let target = null;
  /** Counts each time pi says anew where to look. A piece of a change drawn early says nothing new of that. */
  let aim = 0;
  /** The outlined elements, each with the outline drawn for it. */
  let marks = new Map();
  let looks = 0;
  let again = 0;
  let leave = 0;
  /** The change has been seen drawn, and the outlines are on their way out. */
  let seen = false;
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
    const aimed = aim;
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
    // A going over begun before the first piece of a change was drawn still counts: it is of the page as it was.
    if (mine !== looks || aimed !== aim) return;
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
    if (at.written && marks.size && !seen) {
      seen = true;
      clearTimeout(leave);
      leave = setTimeout(over, SEEN);
    }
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
      // An element that fills the page or runs past its edge is outlined just inside the edge: an outline
      // around the whole of it would lie where it cannot be seen. One wholly off the page is not outlined.
      const left = box ? Math.max(box.left, EDGE) : 0;
      const top = box ? Math.max(box.top, EDGE) : 0;
      const right = box ? Math.min(box.right, innerWidth - EDGE) : 0;
      const bottom = box ? Math.min(box.bottom, innerHeight - EDGE) : 0;
      const there = box && (box.width > 0 || box.height > 0) && right >= left && bottom >= top;
      mark.style.display = there ? "" : "none";
      if (there) Object.assign(mark.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
    }
    if (marks.size) frame = requestAnimationFrame(place);
  }

  // While there is a target, the page is looked at again whenever it changes: that is how a change just
  // written is found once it is drawn. What this script draws is in its own shadow root, which is not watched.
  const watcher = new MutationObserver(() => {
    if (target && target.early) return;
    clearTimeout(again);
    again = setTimeout(look, SETTLE);
  });

  /** The outlines go, and the page is no longer watched. */
  function over() {
    target = null;
    seen = false;
    watcher.disconnect();
    clearTimeout(again);
    looks += 1;
    for (const [element, mark] of marks) drop(element, mark);
  }

  pablo.follow((state) => {
    const at = state && state.file && state.at ? { file: state.file, ...state.at } : null;
    if (at) {
      clearTimeout(leave);
      clearTimeout(again);
      seen = false;
      const first = !target;
      target = at;
      // What the server answered before may be of code since changed by hand.
      if (first) answers = new Map();
      if (first) watcher.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
      // A change being drawn a piece at a time: the outlines stay on what they are on, and move with it.
      // The page is not gone over again until the edit is made. Each piece is built and drawn a moment
      // after it is written, so where the server says an element is from would often be of another piece
      // than the one on the page, and asking it of every element for every piece would slow the drawing.
      if (at.early) return;
      aim += 1;
      // Lines already written are of a file the page has not drawn yet: wait for it to change, though not for long.
      if (at.written) {
        // What the server answered was of the code as it was.
        answers = new Map();
        again = setTimeout(look, DRAWN_WAIT);
      } else look();
    } else if (target && (!seen || !state)) {
      clearTimeout(leave);
      leave = setTimeout(over, state ? STAY : 0);
    }
  });

  const mount = () => document.documentElement.appendChild(host);
  if (document.documentElement) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
