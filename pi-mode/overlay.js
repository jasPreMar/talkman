// What the mode puts on the designer's own page. page.ts serves this file, and the app's page brings it in
// with one tag:
//
//   <script src="http://127.0.0.1:3418/pablo.js" async></script>
//
// It listens to pi, says hello back, and keeps how things stand where anything drawn on the page can read it.
// It draws two things. A small badge in a corner says whether pi is working and what changed last. And while
// pi edits, an outline lies over whatever on the page is drawn from the lines being edited.
//
// Which element comes from which lines is read on the page where it can be: from the code of the component
// that writes the element, which a build for development marks with the file and line of each. Where that
// cannot be had, React is asked for the place in the built code where the element was written, and the
// app's own development server, or a small library pi serves beside this file (vendor/bippy.js), turns it
// back into a line of the file. Nothing is added to the app's build for it.
//
// And with pointing switched on, what is under the pointer has a box and a label, a click holds it, and
// what is pointed at is said to pi, to go with what is next asked.
//
// And while pi draws a change a piece at a time, before the edit is made, it tells pi when the page fails.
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
      const held = fiberOf(element);
      if (!held) return null;
      const fiber = latest(held);
      // First what can be read on the page itself, which is of the code as it now is.
      const read = readOf(fiber);
      if (read.found) return read.found;
      // Then a development server that knows its own built code: it is right about code it drew itself,
      // which is not on the page to be read, and which a source map fetched from here is wrong about.
      const place = placeOf(read.kept);
      const asked = place && read.kept && (await original(place, read.kept));
      // Where the component's code says what lines it writes elements on, an answer that is none of them is wrong.
      if (asked && read.lines && !read.lines.includes(asked.lineNumber)) return null;
      if (asked || (place && unanswered === false) || read.lines) return asked || null;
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

  // EventSource tries again by itself when pi goes away or is reloaded.
  const source = new EventSource(`${base}/events`);
  source.onopen = () => pablo.say("hello", { url: location.href });
  source.onmessage = (event) => set(JSON.parse(event.data));
  source.onerror = () => set(null);

  // A change drawn a piece at a time (`at.early`) is code the model has not finished typing, put in the file
  // for the page to draw. If the page fails on a piece, pi is told, and takes back what it drew: the edit is
  // then made when it is whole. What counts as failing: an error no one caught, a promise that failed with
  // no one to catch it, and the development server's own error dialog coming up, which Next.js shows for an
  // error while drawing and Vite for code it cannot build. At any other time these are the app's own, and
  // nothing is said of them.
  const drawing = () => Boolean(pablo.state && pablo.state.at && pablo.state.at.early);
  const failed = (message) => {
    if (drawing()) pablo.say("error", { message: String(message).slice(0, 300) });
  };
  addEventListener("error", (event) => failed(event.message));
  addEventListener("unhandledrejection", (event) => failed((event.reason && event.reason.message) || event.reason));
  /** Whether the development server's error dialog is up. */
  function dialog() {
    const next = document.querySelector("nextjs-portal");
    return Boolean((next && next.shadowRoot && next.shadowRoot.querySelector("[data-nextjs-dialog]")) || document.querySelector("vite-error-overlay"));
  }
  /** How often the dialog is looked for while a change is being drawn, in milliseconds. */
  const DIALOG_EVERY = 100;
  let watchingDialog = 0;
  pablo.follow(() => {
    if (!drawing()) {
      clearInterval(watchingDialog);
      watchingDialog = 0;
    } else if (!watchingDialog) {
      // One already up when the change began to be drawn is not this change's doing.
      let up = dialog();
      watchingDialog = setInterval(() => {
        const now = dialog();
        if (now && !up) failed("The development server is showing an error.");
        up = now;
      }, DIALOG_EVERY);
    }
  });

  // Where React says an element was written is a place in built code: an address, a line and a column.
  const BUILT = /^(https?|about|rsc|file):/;
  /** What React keeps on an element it drew, or null for an element React did not draw. */
  function fiberOf(element) {
    for (const key of Object.keys(element)) if (key.startsWith("__reactFiber$") || key.startsWith("__reactInternalInstance$")) return element[key];
    return null;
  }
  /**
   * The fiber as it now is. React keeps two of each, the page as drawn and the one before, and an element
   * may hold either. Which is which is sure only at the top, so it is found from there down: the one of
   * the two that is among the children of its parent as that now is.
   */
  function latest(fiber) {
    if (!fiber.alternate) return fiber;
    if (!fiber.return) return fiber.stateNode && fiber.stateNode.current === fiber.alternate ? fiber.alternate : fiber;
    for (let child = latest(fiber.return).child; child; child = child.sibling) if (child === fiber || child === fiber.alternate) return child;
    return fiber;
  }

  // React keeps, for an element, the place it was written at when it was FIRST drawn, and does not renew it
  // when the code is edited and the element is kept on the page. Asked later, that place is of built code
  // that is no longer there, and turns back into a wrong line. Two things on the page are always of the
  // code as it now is, and are looked at first: what the element's parent was last given to draw, and the
  // code of the component that drew it.
  const FRAGMENT = Symbol.for("react.fragment");
  const LAZY = Symbol.for("react.lazy");
  /** How deep into lists within lists a parent's children are searched. */
  const DEEP = 6;
  /** Among what a parent was given to draw, the one this fiber is drawn from: it has the fiber's own properties. */
  function given(children, props, deep = 0) {
    if (!children || typeof children !== "object" || deep > DEEP) return null;
    if (Array.isArray(children)) {
      for (const child of children) {
        const found = given(child, props, deep + 1);
        if (found) return found;
      }
      return null;
    }
    // What a server sent may still be wrapped, as something that arrives later.
    if (children.$$typeof === LAZY) return children._payload && children._payload.status === "fulfilled" ? given(children._payload.value, props, deep + 1) : null;
    if (!children.props) return null;
    if (children.props === props) return children;
    return children.type === FRAGMENT ? given(children.props.children, props, deep + 1) : null;
  }

  // A build for development writes, beside every element in a component's code, the file and line it is
  // on. React no longer reads them, but they are there in the component's code, which is new after every
  // edit, and the code is on the page to be read. So where an element is written can be read here, with no
  // server asked: among the elements the component's code writes, it is the one that begins with this
  // element's name, and, where several do, the one written as far down the code as React says this element
  // was made. React counts lines from the top of the built file and the code from its own top; how far
  // apart those are is one number for a component, found from all of its elements on the page together.
  const WRITTEN = /\{\s*fileName:\s*"((?:[^"\\]|\\.)*)"\s*,\s*lineNumber:\s*(\d+)\s*,\s*columnNumber:\s*\d+\s*\}/y;
  /** The most of a component's code that is read, and the most of the page gone over for one component. */
  const MOST_CODE = 400_000;
  const MOST_FIBERS = 3000;
  const writes = new WeakMap();
  /** The elements a component's code writes: for each, what it begins with, how many lines down the code, how deeply nested, its file and line. */
  function writesOf(component) {
    if (writes.has(component)) return writes.get(component);
    const all = [];
    try {
      const code = Function.prototype.toString.call(component);
      /** Where each bracket still open began, and the line it began on. */
      const open = [];
      let down = 0;
      for (let i = 0; i < code.length && code.length <= MOST_CODE; i++) {
        const c = code[i];
        if (c === "\n") down += 1;
        else if (c === '"' || c === "'" || c === "`") {
          // Words in quotes are passed over whole.
          for (i++; i < code.length && code[i] !== c; i++) {
            if (code[i] === "\\") i++;
            if (code[i] === "\n") down += 1;
          }
        } else if (c === "/" && (code[i + 1] === "*" || code[i + 1] === "/")) {
          const end = code[i + 1] === "*" ? code.indexOf("*/", i + 2) + 1 : code.indexOf("\n", i) - 1;
          const to = end <= 0 ? code.length : end;
          for (let at = i; at <= to && at < code.length; at++) if (code[at] === "\n") down += 1;
          i = to;
        } else if (c === "{") {
          WRITTEN.lastIndex = i;
          const here = WRITTEN.exec(code);
          // The file and line are among what an element is made with: it began at the bracket still open.
          if (here && open.length) {
            const [began, line] = open.at(-1);
            all.push({ deep: open.length, down: line, begins: code.slice(began + 1, began + 400).trimStart(), filePath: JSON.parse(`"${here[1]}"`).replace(/^\[project\]\//, ""), lineNumber: Number(here[2]) });
            for (const within of here[0]) if (within === "\n") down += 1;
            i += here[0].length - 1;
          } else open.push([i, down]);
        } else if (c === "(" || c === "[") open.push([i, down]);
        else if (c === ")" || c === "]" || c === "}") open.pop();
      }
    } catch {
      // Code that cannot be read says nothing.
    }
    writes.set(component, all);
    return all;
  }
  /** The function a fiber's component is, or null: some are wrapped. */
  function componentOf(fiber) {
    const type = fiber && fiber.type;
    if (typeof type === "function") return type;
    if (!type || typeof type !== "object") return null;
    return typeof type.render === "function" ? type.render : typeof type.type === "function" ? type.type : null;
  }
  /** Those of the written elements that begin as this fiber's element does. */
  function fitting(written, fiber) {
    const mine = fiber.type;
    const name = typeof mine === "string" ? mine : mine && (mine.displayName || mine.name || (mine.render && mine.render.name) || (mine.type && mine.type.name));
    if (!name) return [];
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // An element of the page is begun with its name in quotes; a component with its name as the code knows it.
    const begun = typeof mine === "string" ? new RegExp(`^["']${escaped}["']\\s*,`) : new RegExp(`^[^,]*(?<![\\w$])${escaped}(?![\\w$])[^,]*,`);
    return written.filter((one) => begun.test(one.begins));
  }
  /** What a fiber is drawn from as its parent was last given it, or null; and the fiber of the component that wrote it. */
  function madeOf(fiber) {
    const parent = fiber.return && latest(fiber.return);
    // A list within a list has a fiber of its own, which is given the list itself.
    const fresh = parent && parent.memoizedProps ? given(Array.isArray(parent.memoizedProps) ? parent.memoizedProps : parent.memoizedProps.children, fiber.memoizedProps) : null;
    const owner = fresh ? fresh._owner : fiber._debugOwner;
    return { fresh, kept: (fresh && fresh._debugStack) || fiber._debugStack || null, owner: owner && owner.memoizedProps !== undefined ? latest(owner) : null };
  }
  /** How many lines the top of a component's code is down its built file, by its function: only once it is sure. */
  const tops = new WeakMap();
  /** When it was last looked for and not found, so that a page of many elements is not gone over for each. */
  const unsure = new WeakMap();
  const UNSURE_FOR = 300;
  function topOf(owner, component, written) {
    if (tops.has(component)) return tops.get(component);
    if (performance.now() - (unsure.get(component) ?? -Infinity) < UNSURE_FOR) return null;
    // Every element of the component's on the page says what the number may be: one for each written
    // element it may be. The number most say is it, if no other is said as much.
    const said = new Map();
    let gone = 0;
    const over = (fiber) => {
      for (let child = fiber.child; child && gone < MOST_FIBERS; child = child.sibling) {
        gone += 1;
        const made = madeOf(child);
        if (made.owner === owner || (made.owner && made.owner.alternate === owner)) {
          const place = placeOf(made.kept);
          if (place) for (const down of new Set(fitting(written, child).map((one) => one.down))) said.set(place.line - down, (said.get(place.line - down) || 0) + 1);
        }
        over(child);
      }
    };
    over(owner);
    const most = [...said].sort((a, b) => b[1] - a[1]);
    if (!most.length || (most[1] && most[1][1] === most[0][1])) {
      unsure.set(component, performance.now());
      return null;
    }
    tops.set(component, most[0][0]);
    return most[0][0];
  }
  /**
   * What can be read on the page of where a fiber's element is written: `found`, the file and line, when
   * that is sure; `kept`, what React keeps of it, to ask a server with; and `lines`, when the component's
   * code says them, the lines it may be on.
   */
  function readOf(fiber) {
    const made = madeOf(fiber);
    const component = componentOf(made.owner);
    const written = component ? writesOf(component) : [];
    if (!written.length) return { found: null, kept: made.kept, lines: null };
    let fits = fitting(written, fiber);
    // The outermost element a component draws is nested in no other. React may keep an old place for it,
    // since nothing was given it by a parent to tell the new one from.
    if (!made.fresh && fiber.return && (fiber.return === made.owner || fiber.return.alternate === made.owner)) {
      const least = Math.min(...written.map((one) => one.deep));
      const outer = fits.filter((one) => one.deep === least);
      if (outer.length === 1) fits = outer;
    }
    const lines = fits.map((one) => one.lineNumber);
    if (fits.length > 1) {
      const place = placeOf(made.kept);
      const top = place ? topOf(made.owner, component, written) : null;
      fits = top === null ? [] : fits.filter((one) => one.down + top === place.line);
    }
    return { found: fits.length === 1 ? { filePath: fits[0].filePath, lineNumber: fits[0].lineNumber } : null, kept: made.kept, lines: lines.length ? lines : null };
  }

  /** The place an element was written, from what React keeps of it: the first step of its stack past React's own. */
  function placeOf(kept) {
    const stack = kept && typeof kept.stack === "string" ? kept.stack.split("\n") : [];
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
        const outer = fiber && placeOf(fiber._debugStack);
        if (outer && SERVER.test(outer.file)) fileOf(outer);
      }
    }
    const url = new URL(place.file);
    return built && url.pathname.startsWith("/_next/") ? built + url.pathname.slice("/_next/".length) + url.search : "";
  }
  /**
   * What the server answered, for each thing React keeps. The same place in built code is another line of
   * the file after an edit, so an answer is good only for what was asked about: an element written again
   * by an edit is kept by React anew, and is asked about anew.
   */
  const told = new WeakMap();
  function original(place, kept) {
    if (unanswered) return Promise.resolve(null);
    if (told.has(kept)) return told.get(kept);
    // Many elements written at one place, the items of a list, are asked about once at a time.
    const key = `${place.file}:${place.line}:${place.column}`;
    if (!answers.has(key)) {
      answers.set(key, new Promise((done) => {
        if (!asking.length) setTimeout(ask, 0);
        asking.push({ place, done });
      }));
    }
    const answer = answers.get(key);
    told.set(kept, answer);
    // No answer this time is not an answer: it is asked again.
    answer.then((found) => { if (!found && told.get(kept) === answer) told.delete(kept); });
    return answer;
  }
  async function ask() {
    const all = asking.map((one) => ({ ...one, file: fileOf(one.place) }));
    asking = [];
    answers = new Map();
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
      .margin, .padding, .point, .label { position: fixed; box-sizing: border-box; display: none; }
      .margin { background: rgba(246, 178, 107, 0.3); }
      .padding { background: rgba(147, 196, 125, 0.35); }
      .point { outline: 1.5px solid #3b82f6; border-radius: 2px; }
      .point.held { outline-width: 2px; box-shadow: 0 0 0 4px rgba(59, 130, 246, 0.25); }
      .label { font: 11px/1.5 ui-sans-serif, system-ui, sans-serif; color: #fff; background: #3b82f6; padding: 1px 6px;
        border-radius: 3px; white-space: nowrap; max-width: 90vw; overflow: hidden; text-overflow: ellipsis; }
      .label b { font-weight: 600; }
      .label span { opacity: 0.8; margin-left: 3px; }
      @media (prefers-reduced-motion: reduce) { .dot, .mark { animation: none !important; } }
    </style>
    <div class="margin"></div><div class="padding"></div><div class="point"></div><div class="label"></div>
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

  // Pointing. Nothing of it shows, and nothing of the page's is touched, until it is switched on: the switch
  // is pi's (`state.pointing`), and the key here only asks for it to be flipped, as anything else may. With
  // it on, what is under the pointer has a box around it, tinted where its padding and margin are, and a
  // label saying what it is. A click holds it; Escape lets go. What is held, or else what the pointer is
  // over, is said to pi each time it changes, with where it is written, so that "this" can be understood.
  //
  // The part that finds what is under the pointer and draws the box needs only a page. Where the element is
  // written, and what component it is in, is asked of `sourceOf` and of React, and is left out where unknown.
  /** Whether what the pointer is only over counts as pointed at. With false, only a click does. */
  const HOVER_COUNTS = true;
  /** Whether padding and margin are tinted. */
  const TINTS = true;
  /** The key that asks for pointing to be switched, with Alt held. */
  const KEY = "KeyP";
  /** How long the pointer rests on something before it is said, in milliseconds. */
  const REST = 120;
  const [marginBox, paddingBox, pointBox, label] = ["margin", "padding", "point", "label"].map((name) => root.querySelector(`.${name}`));
  let pointing = false;
  /** What the pointer is over, and what a click has held. */
  let aimed = null;
  let held = null;
  let pointFrame = 0;
  let resting = 0;
  /** Counts each telling, so that an older one that took longer says nothing. */
  let tellings = 0;
  let lastSaid = "";

  /** The topmost thing at a place that is of the page and can be seen. */
  function under(x, y) {
    for (const element of document.elementsFromPoint(x, y)) {
      if (element === host || element === document.documentElement) continue;
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || style.opacity === "0") continue;
      // Something clear that lies over the whole page is not what is pointed at.
      const box = element.getBoundingClientRect();
      const clear = style.backgroundColor === "rgba(0, 0, 0, 0)" && style.backgroundImage === "none" && !element.childElementCount && !element.textContent.trim();
      if (clear && box.width >= innerWidth * 0.95 && box.height >= innerHeight * 0.95) continue;
      return element;
    }
    return null;
  }
  /** The name of the component an element is in, as React knows it, or "". */
  function componentName(element) {
    const fiber = fiberOf(element);
    if (!fiber) return "";
    let owner = madeOf(latest(fiber)).owner || fiber._debugOwner;
    for (let up = 0; owner && up < 50; up++, owner = owner._debugOwner || owner.owner) {
      const component = componentOf(owner);
      const name = component ? component.displayName || component.name : typeof owner.name === "string" ? owner.name : "";
      if (name && /^[A-Z]/.test(name)) return name;
    }
    return "";
  }
  const put = (box, left, top, width, height) => Object.assign(box.style, { display: "block", left: `${left}px`, top: `${top}px`, width: `${Math.max(0, width)}px`, height: `${Math.max(0, height)}px` });
  const size = (value) => parseFloat(value) || 0;
  const escaped = (text) => text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

  /** Draws the box, the tints and the label over what is held, or else what the pointer is over; every frame, since the page may scroll or move. */
  function drawPoint() {
    cancelAnimationFrame(pointFrame);
    if (held && !held.isConnected) {
      held = heldAgain();
      tell();
    } else if (held) was.box = held.getBoundingClientRect();
    if (aimed && !aimed.isConnected) aimed = null;
    const element = pointing ? held || aimed : null;
    for (const box of [marginBox, paddingBox, pointBox, label]) box.style.display = "none";
    if (!element) return;
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const sides = ["Top", "Right", "Bottom", "Left"];
    const margin = sides.map((side) => Math.max(0, size(style[`margin${side}`])));
    const padding = sides.map((side) => size(style[`padding${side}`]));
    const inner = sides.map((side, i) => padding[i] + size(style[`border${side}Width`]));
    if (TINTS && margin.some(Boolean)) {
      put(marginBox, rect.left - margin[3], rect.top - margin[0], rect.width + margin[1] + margin[3], rect.height + margin[0] + margin[2]);
      marginBox.style.clipPath = hole(margin, rect.width + margin[1] + margin[3], rect.height + margin[0] + margin[2]);
    }
    if (TINTS && padding.some(Boolean)) {
      put(paddingBox, rect.left, rect.top, rect.width, rect.height);
      paddingBox.style.clipPath = hole(inner, rect.width, rect.height);
    }
    put(pointBox, rect.left, rect.top, rect.width, rect.height);
    pointBox.classList.toggle("held", element === held);
    const name = componentName(element);
    label.innerHTML = `<b>${escaped(element.tagName.toLowerCase())}</b>${name ? ` in ${escaped(name)}` : ""} <span>${Math.round(rect.width)} × ${Math.round(rect.height)}</span>${TINTS && padding.some(Boolean) ? ` <span>padding ${padding.map(Math.round).join(" ")}</span>` : ""}`;
    label.style.display = "block";
    label.style.left = `${Math.max(4, Math.min(rect.left, innerWidth - label.offsetWidth - 4))}px`;
    label.style.top = `${rect.top >= 24 ? rect.top - 22 : Math.min(rect.bottom + 4, innerHeight - 22)}px`;
    pointFrame = requestAnimationFrame(drawPoint);
  }
  // An edit may have the page draw anew what it had, as another element that looks the same. What was held
  // is then looked for again: the same kind of element with the same words, and of several, the nearest.
  /** What was held: its kind, its words, and where it last was. */
  const was = { tag: "", text: "", box: null };
  const wordsOf = (element) => (element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
  function heldAgain() {
    if (!was.tag || !was.box) return null;
    const far = (element) => {
      const box = element.getBoundingClientRect();
      return Math.abs(box.left - was.box.left) + Math.abs(box.top - was.box.top);
    };
    const alike = [...document.querySelectorAll(was.tag)].filter((element) => !host.contains(element) && wordsOf(element) === was.text);
    return alike.sort((a, b) => far(a) - far(b))[0] || null;
  }
  /** A shape that covers a box but for what is inside these edges of it: top, right, bottom, left. */
  const hole = ([top, right, bottom, left], width, height) =>
    `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${left}px ${top}px, ${left}px ${height - bottom}px, ${width - right}px ${height - bottom}px, ${width - right}px ${top}px, ${left}px ${top}px)`;

  /** What is pointed at, as it is said to pi: what it is, its words, and where it is written when that is known. */
  async function recordOf(element) {
    const tag = element.tagName.toLowerCase();
    const record = { tag };
    const text = wordsOf(element);
    if (text) record.text = text;
    const name = componentName(element);
    if (name) record.component = name;
    const source = await pablo.sourceOf(element).catch(() => null);
    if (source && source.filePath) {
      record.file = source.filePath;
      if (source.lineNumber) {
        record.line = source.lineNumber;
        // Others drawn from the same line, the items of a list: which of them this is.
        const same = [];
        await Promise.all([...document.querySelectorAll(tag)].slice(0, MOST_ELEMENTS).map(async (other) => {
          const theirs = other === element ? source : await pablo.sourceOf(other).catch(() => null);
          if (theirs && theirs.filePath === source.filePath && theirs.lineNumber === source.lineNumber) same.push(other);
        }));
        if (same.length > 1) {
          same.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
          record.nth = same.indexOf(element) + 1;
          record.of = same.length;
        }
      }
    }
    const rect = element.getBoundingClientRect();
    record.box = [rect.left, rect.top, rect.width, rect.height].map(Math.round);
    return record;
  }
  /** Says to pi what is now pointed at, if that is not what was last said. */
  async function tell() {
    clearTimeout(resting);
    const mine = ++tellings;
    const element = pointing ? held || (HOVER_COUNTS ? aimed : null) : null;
    const record = element && element.isConnected ? await recordOf(element) : { none: true };
    if (element && element !== held) record.hover = true;
    const saying = JSON.stringify(record);
    if (mine !== tellings || !pointing || saying === lastSaid) return;
    lastSaid = saying;
    pablo.say("pointed", record);
  }
  const tellSoon = (ms = REST) => {
    clearTimeout(resting);
    resting = setTimeout(tell, ms);
  };
  /** Holds an element, or lets go with null. */
  function hold(element) {
    held = element;
    if (element) Object.assign(was, { tag: element.tagName.toLowerCase(), text: wordsOf(element), box: element.getBoundingClientRect() });
    drawPoint();
    tell();
  }

  // While pointing is on, the page is watched: an edit may move what is pointed at to another line, or take it away.
  const pointWatcher = new MutationObserver(() => {
    if (held || aimed) tellSoon(250);
  });
  pablo.follow((state) => {
    const on = Boolean(state && state.pointing);
    if (on === pointing) return;
    pointing = on;
    held = aimed = null;
    lastSaid = "";
    clearTimeout(resting);
    if (on) pointWatcher.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    else pointWatcher.disconnect();
    drawPoint();
  });

  /** Whether something that happened was in this script's own layer. */
  const mine = (event) => event.target === host;
  addEventListener("pointermove", (event) => {
    if (!pointing || held) return;
    const now = under(event.clientX, event.clientY);
    if (now === aimed) return;
    aimed = now;
    drawPoint();
    if (HOVER_COUNTS) tellSoon();
  }, true);
  // With pointing on, a click chooses and does nothing else: it does not reach the app.
  for (const kind of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu"]) {
    addEventListener(kind, (event) => {
      if (!pointing || mine(event)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (kind !== "click") return;
      const now = under(event.clientX, event.clientY);
      aimed = now;
      descent.length = 0;
      hold(now);
    }, true);
  }
  addEventListener("keydown", (event) => {
    if (event.altKey && !event.ctrlKey && !event.metaKey && event.code === KEY) {
      event.preventDefault();
      event.stopImmediatePropagation();
      fetch(`${base}/point`, { method: "POST" }).catch(() => {});
      return;
    }
    if (!pointing || !held) return;
    // The arrows are for when what is wanted is what the held element lies in, or back inside it.
    const next = event.key === "Escape" ? null : event.key === "ArrowUp" ? (held.parentElement && held.parentElement !== document.documentElement ? held.parentElement : held) : event.key === "ArrowDown" ? descent.pop() || held.firstElementChild || held : undefined;
    if (next === undefined) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === "ArrowUp" && next !== held) descent.push(held);
    else if (event.key !== "ArrowDown") descent.length = 0;
    if (next !== held) hold(next);
  }, true);
  /** The elements gone up from with the arrow, so that going down returns by the same way. */
  const descent = [];

  const mount = () => document.documentElement.appendChild(host);
  if (document.documentElement) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
