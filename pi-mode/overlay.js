// What the mode puts on the designer's own page. page.ts serves this file, and the app's page brings it in
// with one tag:
//
//   <script>(function ask(){ ...asks for http://127.0.0.1:3418/talkman.js, and again while pi is not there... })()</script>
//
// (the whole tag is `tag()` in page.ts, and in the README).
//
// It listens to pi, says hello back, and keeps how things stand where anything drawn on the page can read it.
// It draws two things. While pi edits, a filled outline that says "Changing…" lies over whatever on the page
// is drawn from the lines being edited, and says "✓ Changed" once they are written. And a toolbar at the
// bottom, shown while the pointer is near it: its light says whether pi is working and what changed last,
// and its tools choose between the app's own pointer and pointing, switch the listening, take a change back, and leave the mode.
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
// And while pi draws a change a piece at a time, before the edit is made, it tells pi when the page fails,
// and when the page has drawn a piece without failing: pi waits for that before it writes the next one.
//
// More than one pi may be in the mode at once, each for a different app, and every app has this same tag. So
// the address in the tag is only where the page asks which pi is its own app's (GET /mine). It then listens
// and speaks to that one alone. While no Talkman is running for its app it draws nothing, though one may be
// running for another, and asks again every little while.
//
// It touches nothing of the page's own: what it draws is in a shadow root on one element of its own, what
// goes wrong on the page it only listens for, and when pi is not there it draws nothing and quietly keeps trying.
/**
 * The types the check gives this file (typecheck/). They are comments, so the file is served as it is.
 * @typedef {import("./said.ts").State} State
 * @typedef {import("./said.ts").Say} Say
 */
(() => {
  if (window.__talkman) return;
  /**
   * The address in the tag: where the scripts come from, and where the page asks which pi is its own. Where
   * the script is brought in some other way, as Talkman's extension for the browser brings it into a page of
   * any site, whatever brings it says the address (`__talkmanDoor`), and says it is for websites (`__talkmanSite`).
   */
  const door = window.__talkmanDoor ?? new URL(/** @type {HTMLScriptElement} */ (document.currentScript).src).origin;
  const forSites = window.__talkmanSite === true;
  /** Where this page's own pi answers, or null while no Talkman is found for this page's app. */
  let base = null;

  const followers = new Set();
  /** What is told of each line of the status panel pi sends, whichever pi this page comes to listen to. */
  const lineFollowers = new Set();
  /** What is told when pi asks for what is drawn on the page, to go with something asked. */
  const drawFollowers = new Set();
  /** What is told of anything else pi sends under a name of its own, by the name. */
  const named = new Map();
  const hear = (name) => (event) => {
    for (const fn of named.get(name) ?? []) fn(event);
  };
  /** What this page listens to pi with, while it does. */
  let listened = null;
  const talkman = {
    /**
     * How things stand in pi, or null while pi is not there: { working, file, line, at }.
     * @type {State | null}
     */
    state: null,
    /** Calls `fn(state)` now and each time the state changes. Gives a function that stops it. */
    follow(fn) {
      followers.add(fn);
      fn(talkman.state);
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
      const library = window.__talkmanSource;
      const source = library ? await library.getSource(fiber) : null;
      if (!source || !source.fileName || BUILT.test(source.fileName)) return null;
      return { filePath: library.normalizeFileName(source.fileName), lineNumber: source.lineNumber };
    },
    /** Calls `fn(event)` with each thing pi sends under the name `name`, whichever pi this page comes to listen to. Gives a function that stops it. */
    on(name, fn) {
      if (!named.has(name)) {
        named.set(name, new Set());
        listened?.addEventListener(name, hear(name));
      }
      named.get(name).add(fn);
      return () => named.get(name).delete(fn);
    },
    /** Sends JSON to one of this page's pi's addresses. Gives a promise of the answer, or of null when there is no pi or no answer. */
    post(path, body) {
      if (!base) return Promise.resolve(null);
      return fetch(`${base}${path}`, { method: "POST", body: JSON.stringify(body) }).then((response) => (response.ok ? response.json() : null)).catch(() => null);
    },
    /** Anything more a page knows of an element, to go with what is said of it when it is pointed at: a function given the element, or null. */
    extra: null,
    /**
     * Says something to pi: a kind, and whatever goes with it.
     * @type {Say}
     */
    say(type, more) {
      // Sent as plain text so the browser asks no leave first; pi reads it as JSON.
      if (!base) return Promise.resolve(false);
      // A dial move not yet told is told first, and what is said waits for it, so pi hears them in order.
      const first = talkman.before ? talkman.before() : null;
      const send = () => fetch(`${base}/say`, { method: "POST", body: JSON.stringify({ ...more, type }) }).then((response) => response.ok, () => false);
      return first ? first.then(send, send) : send();
    },
    /** What must reach pi before anything said: a promise, or null. */
    before: null,
  };
  window.__talkman = talkman;

  function set(state) {
    talkman.state = state;
    for (const fn of followers) fn(state);
  }

  /** Whether the development server's error dialog is up. */
  function dialog() {
    const next = document.querySelector("nextjs-portal");
    return Boolean((next && next.shadowRoot && next.shadowRoot.querySelector("[data-nextjs-dialog]")) || document.querySelector("vite-error-overlay"));
  }
  /** Whether the dialog was up when last looked for. pi is told each time that changes, and with each hello. */
  let failing = false;

  /** How long until the page asks again which pi is its own, in ms: when it has none, and when the one it had is gone. */
  const ASK_AGAIN = 2000;
  const LOST = 1000;
  /** The next ask, while one is waited for, and whether an ask is under way. */
  let nextAsk = null;
  let finding = false;
  /**
   * Asks at the tag's address which pi is this page's app's, and listens to it. With none, or no answer, asks
   * again later. On a site the address is the hub's, which has a pi for each tab of the browser: the page says
   * which tab it is (`__talkmanTab`, given by the extension), and whether it is in view, as only a tab in view
   * has a pi started for it.
   */
  async function find() {
    clearTimeout(nextAsk);
    nextAsk = null;
    finding = true;
    let port = null;
    const asked = forSites ? `?site=1${window.__talkmanTab ? `&tab=${encodeURIComponent(window.__talkmanTab)}&visible=${document.visibilityState === "visible" ? 1 : 0}` : ""}` : "";
    try {
      const answer = await fetch(`${door}/mine${asked}`);
      if (answer.ok) port = (await answer.json()).port;
    } catch {
      // No pi is in the mode at all.
    }
    finding = false;
    if (!port) return void (nextAsk = setTimeout(find, ASK_AGAIN));
    const mine = new URL(door);
    mine.port = port;
    base = mine.origin;
    const source = new EventSource(`${base}/events`);
    listened = source;
    for (const name of named.keys()) source.addEventListener(name, hear(name));
    source.addEventListener("log", (event) => {
      for (const fn of lineFollowers) fn(event);
    });
    source.addEventListener("draw", (event) => {
      for (const fn of drawFollowers) fn(event);
    });
    source.onopen = () => {
      failing = dialog();
      talkman.say("hello", { url: location.href, failing });
    };
    source.onmessage = (event) => {
      const first = !talkman.state;
      set(JSON.parse(event.data));
      // A page that is in front when it finds its pi is the one turned to.
      if (first && document.hasFocus()) front();
    };
    // Its pi is gone, or has left the mode. Another may be this app's by now, so it is asked for afresh.
    source.onerror = () => {
      source.close();
      if (listened === source) listened = null;
      base = null;
      nextAsk = setTimeout(find, LOST);
      set(null);
    };
  }
  find();
  // A tab of a site that comes into view with no pi asks at once, for one to be started for it.
  if (forSites) {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && !base && !finding) find();
    });
  }

  // With more than one Talkman, the one that hears is the one last turned to. A page whose pi is not hearing
  // says when it is turned to: brought to the front, or clicked. A pi that was muted stays muted for that.
  function front() {
    if (talkman.state && talkman.state.hearing === "off" && document.visibilityState === "visible") talkman.say("front");
  }
  addEventListener("focus", front);
  addEventListener("pointerdown", front, true);
  document.addEventListener("visibilitychange", front);

  // A change drawn a piece at a time (`at.early`) is code the model has not finished typing, put in the file
  // for the page to draw. If the page fails on a piece, pi is told, and takes back what it drew: the edit is
  // then made when it is whole. What counts as failing: an error no one caught, a promise that failed with
  // no one to catch it, and the development server's own error dialog coming up, which Next.js shows for an
  // error and Vite for code it cannot build. At any other time these are the app's own, and no error is told.
  const drawing = () => Boolean(talkman.state && talkman.state.at && talkman.state.at.early);
  /** The piece being drawn, as pi numbers them. 0: none is. */
  const piece = () => (drawing() && talkman.state.at.piece) || 0;
  /** The last piece the page failed on. */
  let failedOn = 0;
  const failed = (message) => {
    if (!drawing()) return;
    failedOn = piece();
    talkman.say("error", { message: String(message).slice(0, 300) });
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
    talkman.say("page", { failing });
  }
  setInterval(() => {
    if (talkman.state) lookForDialog(true);
  }, DIALOG_EVERY);
  // One already up when a change begins to be drawn is not that change's doing.
  let wasDrawing = false;
  talkman.follow(() => {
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
      if (!failing && failedOn !== now) talkman.say("drawn", { piece: now });
    }, DRAWN_AFTER);
  });
  talkman.follow(() => {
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
  // means the first outline does not wait for what the library has to fetch. A website's page has no code of
  // its own here to find, and is not to be given a script from this machine.
  const library = forSites ? null : document.createElement("script");
  if (library) {
    library.src = `${door}/source.js`;
    library.async = true;
    library.onload = () => {
      for (const element of document.querySelectorAll("body *")) talkman.sourceOf(element).catch(() => {});
      library.remove();
    };
    (document.head || document.documentElement).appendChild(library);
  }

  // The toolbar, and the outlines, which lie wherever their elements are.
  const host = document.createElement("talkman-overlay");
  host.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:2147483647;pointer-events:none;";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      /* The blue that marks what is chosen, as its three numbers, so that it can be written with a see-through alpha too. */
      :host > * { --accent: 0.623 0.188 259.8; --learned: 0.64 0.25 303; }
      @keyframes pulse { 50% { opacity: 0.25; } }
      .mark, .lock { position: fixed; box-sizing: border-box; --tint: 0.76859 0.16466 70.08; --r: 4px; }
      .mark { opacity: 1; transition: opacity 0.35s ease-out; }
      .mark.written { --tint: 0.723 0.192 149.6; }
      .mark.out { opacity: 0; }
      .lock { display: none; --tint: var(--accent); }
      .mark::before, .lock::before { content: ""; position: absolute; inset: -4px; box-sizing: border-box; border: 2px solid oklch(var(--tint));
        background: oklch(var(--tint) / 0.1); border-radius: var(--r); transition: border-color 0.2s, background-color 0.2s; }
      .mark:not(.written)::before { animation: glow 2s cubic-bezier(0.4, 0, 0.6, 1) infinite; }
      @keyframes glow { 50% { opacity: 0.5; } }
      .mark::after, .lock::after, .label { font: 11px/16.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: oklch(1 0 0);
        padding: 2px 6px; border-radius: 6px; white-space: nowrap; }
      .mark::after, .lock::after { position: absolute; left: -4px; top: -28px; background: oklch(var(--tint)); transition: background-color 0.2s; }
      .mark.low::after, .lock.low::after { left: 2px; top: 2px; }
      .mark::after { content: "Changing…"; }
      .mark.written::after { content: "✓ Changed"; }
      .lock::after { content: attr(data-label); }
      .band, .point, .label, .num, .radius, .arc, .wide, .tall { position: fixed; box-sizing: border-box; display: none; --inspect: 0.6698 0.1827 249.22; }
      .band { border: 0 solid oklch(var(--inspect) / 0.4); }
      .point { outline: 1px solid oklch(var(--inspect)); }
      .label { background: oklch(var(--inspect)); max-width: 90vw; overflow: hidden; text-overflow: ellipsis; }
      .chip { padding: 0 4px; border-radius: 2px; font: 10px/16px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; white-space: nowrap; color: oklch(1 0 0); background: oklch(var(--inspect)); }
      .num { transform: translate(-50%, -50%); }
      .arc { overflow: visible; fill: none; stroke: oklch(var(--inspect)); stroke-width: 1.5; stroke-linecap: round; }
      .wide, .tall { background: oklch(var(--inspect)); }
      .wide { height: 1px; }
      .tall { width: 1px; }
      .wide i, .tall i { position: absolute; background: inherit; }
      .wide i { top: -4px; width: 1px; height: 9px; }
      .tall i { left: -4px; width: 9px; height: 1px; }
      .wide i + i { right: 0; }
      .tall i + i { bottom: 0; }
      .wide .chip { position: absolute; left: 50%; top: 4px; transform: translateX(-50%); }
      .tall .chip { position: absolute; left: 4px; top: 50%; transform: translateY(-50%); }
      .recorder { display: none; position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); pointer-events: auto;
        min-width: 300px; max-width: 80vw; padding: 14px 16px; border-radius: 12px; color: oklch(1 0 0); background: oklch(0.191 0 0 / 0.94);
        box-shadow: 0 8px 30px oklch(0 0 0 / 0.35); font: 13px/1.5 ui-sans-serif, system-ui, sans-serif; }
      .recorder.open { display: block; }
      .recorder .title { font-weight: 600; margin-bottom: 8px; }
      .recorder .keys { display: flex; flex-wrap: wrap; gap: 6px; min-height: 26px; }
      .recorder .key { display: inline-flex; align-items: center; gap: 4px; padding: 2px 4px 2px 9px; border-radius: 6px; background: oklch(var(--accent)); }
      .recorder .key button { all: unset; cursor: pointer; padding: 0 5px; border-radius: 4px; opacity: 0.8; }
      .recorder .key button:hover { background: oklch(1 0 0 / 0.2); opacity: 1; }
      .recorder .pressing { margin: 10px 0; padding: 8px 10px; border: 1px dashed oklch(1 0 0 / 0.35); border-radius: 8px; color: oklch(1 0 0 / 0.6); }
      .recorder .pressing.down { color: oklch(1 0 0); border-color: oklch(var(--accent)); }
      .recorder .row { display: flex; align-items: center; gap: 8px; }
      .recorder .hint { flex: 1; color: oklch(1 0 0 / 0.5); font-size: 11px; }
      .recorder .row button { all: unset; cursor: pointer; padding: 4px 12px; border-radius: 6px; background: oklch(1 0 0 / 0.14); }
      .recorder .row .save { background: oklch(var(--accent)); }
      .recorder .row .save[disabled] { opacity: 0.4; cursor: default; }
      /* Comments: with the tool on the page is clicked to leave one. Each is a pin where it was left, with a card for its thread. */
      .catch { display: none; position: fixed; inset: 0; pointer-events: auto; cursor: crosshair; }
      .catch.on { display: block; }
      .comment { position: fixed; z-index: 1; width: 0; height: 0; pointer-events: auto; font: 13px/18px ui-sans-serif, system-ui, sans-serif; color: oklch(0.205 0 0); }
      .comment.open { z-index: 2; }
      .comment.gone { opacity: 0; pointer-events: none; transition: opacity 2.5s ease-in; }
      .comment button { all: unset; box-sizing: border-box; cursor: pointer; }
      .comment .pin { position: absolute; left: 0; bottom: 0; width: 26px; height: 26px; border-radius: 50% 50% 50% 3px; text-align: center; font: 600 12px/26px ui-sans-serif, system-ui, sans-serif;
        color: oklch(1 0 0); background: oklch(var(--accent)); box-shadow: 0 0 0 1.5px oklch(1 0 0), 0 2px 6px oklch(0 0 0 / 0.25); }
      .comment .pin:focus-visible, .comment .card button:focus-visible { outline: 2px solid oklch(var(--accent)); outline-offset: 2px; }
      .comment .card { position: absolute; left: 34px; bottom: -4px; width: 240px; padding: 6px; border-radius: 12px; background: oklch(1 0 0); box-shadow: 0 0 0 1px oklch(0 0 0 / 0.07), 0 8px 16px oklch(0 0 0 / 0.1); }
      .comment.left .card { left: auto; right: 8px; }
      .comment.low .card { bottom: auto; top: -30px; }
      .comment .card[hidden] { display: none; }
      .comment .said { padding: 3px 6px; white-space: pre-wrap; overflow-wrap: anywhere; }
      .comment .said + .said { border-top: 1px solid oklch(0 0 0 / 0.07); }
      .comment textarea { all: unset; box-sizing: border-box; display: block; width: 100%; max-height: 120px; padding: 3px 6px; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere; cursor: text; caret-color: oklch(var(--accent)); }
      .comment textarea::placeholder { color: oklch(0.205 0 0 / 0.4); }
      .comment .row { display: flex; align-items: center; justify-content: space-between; margin-top: 4px; }
      .comment .row button { display: flex; padding: 5px; border-radius: 8px; color: oklch(0.205 0 0 / 0.5); }
      .comment .row button:hover { color: oklch(0.205 0 0); background: oklch(0 0 0 / 0.07); }
      .comment .row button.go, .comment .row button.go:hover { color: oklch(1 0 0); background: oklch(var(--accent)); }
      .comment .row button.go:hover { filter: brightness(0.94); }
      .comment svg { display: block; width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
      button.sendall { all: unset; box-sizing: border-box; position: fixed; left: 50%; bottom: 64px; z-index: 1; transform: translateX(-50%); display: flex; align-items: center; gap: 6px;
        height: 32px; padding: 0 12px; border-radius: 10px; cursor: pointer; pointer-events: auto; font: 500 13px/18px ui-sans-serif, system-ui, sans-serif; color: oklch(1 0 0); background: oklch(var(--accent));
        box-shadow: 0 1px 3px 0 oklch(0 0 0 / 0.1), 0 1px 2px -1px oklch(0 0 0 / 0.1); }
      button.sendall[hidden] { display: none; }
      button.sendall.over { bottom: 108px; }
      button.sendall:hover { filter: brightness(0.94); }
      button.sendall b { padding: 0 6px; border-radius: 9999px; font-weight: 600; background: oklch(1 0 0 / 0.25); }
      @media (prefers-color-scheme: dark) {
        .comment { color: oklch(1 0 0); }
        .comment .card { background: oklch(0.205 0 0); box-shadow: 0 0 0 1px oklch(1 0 0 / 0.1), 0 8px 16px oklch(0 0 0 / 0.1); }
        .comment .said + .said { border-top-color: oklch(1 0 0 / 0.1); }
        .comment textarea::placeholder { color: oklch(1 0 0 / 0.4); }
        .comment .row button { color: oklch(1 0 0 / 0.5); }
        .comment .row button:hover { color: oklch(1 0 0); background: oklch(1 0 0 / 0.1); }
      }
      @media (prefers-reduced-motion: reduce) { .comment.gone { transition: none; } }
      /* The toolbar's colours, each named for what it paints. Every look sets these on the toolbar, in light and in dark, and the
         rules below read them. These are Humanist's; Cyanic and Graphite set their own further down, and keep what is theirs alone
         under their own short prefix. A look that leaves one out has Humanist's.
         The bar: its surface, text and shadow; the line between groups; the dots it is dragged by; the ring's track; the last button.
         Its buttons: at rest and hovered (the icon and the fill), pressed, open, and the one that is on; the focus ring.
         Tips: the hint over a button and the name beside a menu row, with the keys in a hint.
         Menus: surface, text, shadow, hovered row, title, line, keys, pins, and a switch with its knob.
         The status panel: surface, text, shadow and edge, and what its lines and buttons are in. */
      .toolbar {
        --bar: oklch(1 0 0 / 0.9); --bar-text: oklch(0.205 0 0); --bar-shadow: 0 0 0 1px oklch(0 0 0 / 0.07), 0 0 3px oklch(0 0 0 / 0.02), 0 0 20px oklch(0 0 0 / 0.035);
        --divider: oklch(0 0 0 / 0.15); --grip: oklch(0.205 0 0 / 0.3); --grip-hover: oklch(0.205 0 0 / 0.6); --track: oklch(0 0 0 / 0.15); --end: oklch(0 0 0 / 0.06);
        --icon: oklch(0.205 0 0 / 0.7); --icon-hover: oklch(0.205 0 0); --bar-hover: oklch(0 0 0 / 0.1); --bar-press: oklch(0 0 0 / 0.15); --bar-open: var(--bar-hover);
        --chosen: oklch(var(--accent) / 0.15); --on-chosen: oklch(0.488 0.217 264.4); --focus: oklch(var(--accent));
        --hint: oklch(0.205 0 0); --hint-text: oklch(1 0 0); --hint-key: oklch(1 0 0 / 0.15); --hint-key-text: oklch(1 0 0 / 0.7);
        --menu: oklch(1 0 0); --menu-text: oklch(0.205 0 0); --menu-shadow: 0 0 0 1px oklch(0 0 0 / 0.07), 0 8px 16px oklch(0 0 0 / 0.1); --menu-hover: oklch(0 0 0 / 0.05);
        --menu-title: oklch(0.205 0 0 / 0.5); --menu-rule: oklch(0 0 0 / 0.1); --key: oklch(0 0 0 / 0.05); --key-text: oklch(0.205 0 0 / 0.5);
        --pin: oklch(0.205 0 0 / 0.3); --pin-hover: oklch(0.205 0 0 / 0.7); --pin-on: oklch(0.371 0 0);
        --switch: oklch(0 0 0 / 0.2); --switch-on: oklch(var(--accent)); --knob: oklch(1 0 0); --knob-shadow: 0 1px 3px oklch(0 0 0 / 0.1);
        --panel: oklch(1 0 0); --panel-text: oklch(0.371 0 0); --panel-shadow: 0 0 0 1px oklch(0 0 0 / 0.1), 0 10px 15px -3px oklch(0 0 0 / 0.1), 0 4px 6px -4px oklch(0 0 0 / 0.1);
        --rule: oklch(0 0 0 / 0.1); --dim: oklch(0.556 0 0); --plain: oklch(0.439 0 0); --strong: oklch(0.205 0 0); --hover: oklch(0 0 0 / 0.1);
        --warn: oklch(0.5553 0.1455 49); --ok: oklch(0.627 0.17 149.2); --bad: oklch(0.577 0.215 27.3); --busy: oklch(0.6658 0.1574 58.32); --picked: oklch(0.371 0 0); --on-picked: oklch(1 0 0); }
      @media (prefers-color-scheme: dark) {
        .toolbar {
          --bar: oklch(0.205 0 0 / 0.9); --bar-text: oklch(1 0 0); --bar-shadow: 0 0 0 1px oklch(1 0 0 / 0.1), 0 0 3px oklch(0 0 0 / 0.08), 0 0 20px oklch(0 0 0 / 0.14);
          --divider: oklch(1 0 0 / 0.2); --grip: oklch(1 0 0 / 0.3); --grip-hover: oklch(1 0 0 / 0.6); --track: oklch(1 0 0 / 0.2); --end: oklch(1 0 0 / 0.1);
          --icon: oklch(1 0 0 / 0.8); --icon-hover: oklch(1 0 0); --bar-hover: oklch(1 0 0 / 0.15); --bar-press: oklch(1 0 0 / 0.25); --on-chosen: oklch(var(--accent));
          --hint: oklch(1 0 0); --hint-text: oklch(0.205 0 0); --hint-key: oklch(0 0 0 / 0.1); --hint-key-text: oklch(0.205 0 0 / 0.6);
          --menu: oklch(0.205 0 0); --menu-text: oklch(1 0 0); --menu-shadow: 0 0 0 1px oklch(1 0 0 / 0.1), 0 8px 16px oklch(0 0 0 / 0.1); --menu-hover: oklch(1 0 0 / 0.1);
          --menu-title: oklch(1 0 0 / 0.5); --menu-rule: oklch(1 0 0 / 0.1); --key: oklch(1 0 0 / 0.1); --key-text: oklch(1 0 0 / 0.5);
          --pin: oklch(1 0 0 / 0.3); --pin-hover: oklch(1 0 0 / 0.7); --pin-on: oklch(0.87 0 0); --switch: oklch(1 0 0 / 0.25);
          --panel: oklch(0.154 0 0); --panel-text: oklch(0.87 0 0); --panel-shadow: 0 0 0 1px oklch(1 0 0 / 0.1), 0 10px 15px -3px oklch(0 0 0 / 0.1), 0 4px 6px -4px oklch(0 0 0 / 0.1);
          --rule: oklch(1 0 0 / 0.1); --plain: oklch(0.715 0 0); --strong: oklch(1 0 0); --hover: oklch(1 0 0 / 0.1);
          --warn: oklch(0.8369 0.1644 84.43); --ok: oklch(0.8 0.182 151.7); --bad: oklch(0.711 0.166 22.2); --busy: oklch(0.76859 0.16466 70.08); --picked: oklch(0.87 0 0); --on-picked: oklch(0.154 0 0); }
      }
      .toolbar { display: none; position: fixed; left: 50%; bottom: 16px; z-index: 1; align-items: center; gap: 4px; padding: 4px;
        border-radius: 12px; font: 14px/20px ui-sans-serif, system-ui, sans-serif; color: var(--bar-text); background: var(--bar);
        box-shadow: var(--bar-shadow);
        --x: -50%; --y: 0px; --away-x: 0px; --away-y: 6px;
        opacity: 0; visibility: hidden; transform: translate(calc(var(--x) + var(--away-x)), calc(var(--y) + var(--away-y))); pointer-events: none;
        transition: opacity 0.15s ease-out, transform 0.15s ease-out, visibility 0s 0.15s; }
      .toolbar.there { display: flex; }
      .toolbar[data-place="b"].raised { bottom: 60px; }
      /* Where it rests: the middle of a side, where it shows near that side and stands upright at the left and right; or a corner, where it is one button. */
      .toolbar[data-place="t"] { bottom: auto; top: 16px; --away-y: -6px; }
      .toolbar[data-place="l"] { left: 16px; bottom: auto; top: 50%; --x: 0px; --y: -50%; --away-x: -6px; --away-y: 0px; }
      .toolbar[data-place="r"] { left: auto; right: 16px; bottom: auto; top: 50%; --x: 0px; --y: -50%; --away-x: 6px; --away-y: 0px; }
      .toolbar:is([data-place="bl"], [data-place="tl"]) { left: 16px; --x: 0px; }
      .toolbar:is([data-place="br"], [data-place="tr"]) { left: auto; right: 16px; --x: 0px; }
      .toolbar:is([data-place="tl"], [data-place="tr"]) { bottom: auto; top: 16px; --away-y: -6px; }
      .toolbar:is([data-place="l"], [data-place="r"]), .toolbar:is([data-place="l"], [data-place="r"]) :is(.tools, .group) { flex-direction: column; }
      .toolbar:is([data-place="l"], [data-place="r"]) .rule { width: 16px; height: 1px; }
      .toolbar:is([data-place="l"], [data-place="r"]) button.status { padding: 10px 0; justify-content: center; }
      .toolbar:is([data-place="l"], [data-place="r"]) button[data-tool="voicemenu"] { margin: -4px 0 0; padding: 2px 0; justify-content: center; }
      .toolbar:is([data-place="l"], [data-place="r"]) .handle { width: auto; height: 12px; }
      .toolbar:is([data-place="l"], [data-place="r"]) .handle svg { transform: rotate(90deg); }
      /* Dragged, it is under the pointer, wherever that is. */
      .toolbar.dragging { left: var(--drag-x); top: var(--drag-y); right: auto; bottom: auto; --x: 0px; --y: 0px; transition: none; }
      .toolbar.dragging :is(.hint, .tip, .menu, .panel) { display: none; }
      /* The dots it is dragged by. */
      .toolbar .handle { display: flex; align-items: center; justify-content: center; align-self: stretch; width: 12px; cursor: grab; touch-action: none; color: var(--grip); }
      .toolbar .handle:hover { color: var(--grip-hover); }
      .toolbar.dragging .handle { cursor: grabbing; }
      .toolbar .handle svg { width: 8px; height: 14px; fill: currentColor; stroke: none; }
      /* Folded to one button: put away, or at rest in a corner. Only its last button is left. */
      .toolbar.folded > :not(.last) { display: none; }
      /* On a site, put away it is gone altogether: the extension's button in Chrome's toolbar brings it back. */
      .toolbar.away { display: none; }
      .ink { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; overflow: visible; pointer-events: none; touch-action: none; opacity: 1; }
      .ink.open { pointer-events: auto; cursor: crosshair; }
      .ink .gone { opacity: 0; transition: opacity 2.5s ease-in; }
      .ink.typing { cursor: text; }
      /* A note's letters, with a thin soft edge in the other colour under them; their colour is the note's own. */
      .ink text { stroke-width: 3px; stroke-linejoin: round; paint-order: stroke; font: 700 22px/1 "Bradley Hand", "Segoe Print", "Marker Felt", "Comic Sans MS", cursive; }
      /* The stroke being drawn, over the whole window. */
      canvas.live { position: fixed; left: 0; top: 0; pointer-events: none; }
      input.note { all: unset; box-sizing: content-box; position: fixed; z-index: 1; height: 26px; min-width: 8px; field-sizing: content; pointer-events: auto; cursor: text;
        font: 700 22px/26px "Bradley Hand", "Segoe Print", "Marker Felt", "Comic Sans MS", cursive; white-space: pre; }
      @keyframes shake { 25% { transform: translateX(calc(-50% - 5px)); } 75% { transform: translateX(calc(-50% + 5px)); } }
      button.send { all: unset; box-sizing: border-box; position: fixed; left: 50%; bottom: 16px; z-index: 1; transform: translateX(-50%); display: flex; align-items: center; gap: 6px;
        height: 36px; padding: 0 12px 0 16px; border-radius: 9999px; cursor: pointer; pointer-events: auto; font: 500 14px/20px ui-sans-serif, system-ui, sans-serif;
        color: var(--chalk, oklch(0.976 0.003 106.4)); background: var(--marker, oklch(0.227 0.004 286.1)); box-shadow: 0 1px 3px 0 oklch(0 0 0 / 0.1), 0 1px 2px -1px oklch(0 0 0 / 0.1); }
      /* Send is in the ink's colours: marker with words in chalk beside a light toolbar, and the other way round beside a dark one. */
      @media (prefers-color-scheme: dark) {
        button.send { color: var(--marker, oklch(0.227 0.004 286.1)); background: var(--chalk, oklch(0.976 0.003 106.4)); }
      }
      button.send[hidden] { display: none; }
      button.send:hover { filter: brightness(0.94); }
      button.send:focus-visible { outline: 2px solid oklch(var(--accent)); outline-offset: 2px; }
      button.send.refused { animation: shake 0.3s ease-in-out; }
      button.clear { all: unset; box-sizing: border-box; position: fixed; right: calc(50% + var(--send-half, 43px) + 8px); bottom: 16px; z-index: 1; display: grid; place-items: center;
        width: 36px; height: 36px; border-radius: 9999px; cursor: pointer; pointer-events: auto; color: oklch(1 0 0); background: oklch(0.278 0.03 256.8);
        box-shadow: 0 1px 3px 0 oklch(0 0 0 / 0.1), 0 1px 2px -1px oklch(0 0 0 / 0.1); }
      button.clear[hidden] { display: none; }
      button.clear:hover { filter: brightness(1.25); }
      button.clear:focus-visible { outline: 2px solid oklch(var(--accent)); outline-offset: 2px; }
      button.clear svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
      button.send svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
      .toolbar.near { opacity: 1; visibility: visible; --away-x: 0px; --away-y: 0px; pointer-events: auto; transition-delay: 0s; }
      .toolbar { --tone: oklch(0.714 0.019 261.3); }
      .toolbar:has(.light[data-state="working"]) { --tone: oklch(0.76859 0.16466 70.08); }
      .toolbar:has(.light[data-state="hearing"]) { --tone: oklch(var(--accent)); }
      .toolbar:has(.light[data-state="done"]) { --tone: oklch(0.723 0.219 149.579); }
      .toolbar button.status { position: relative; display: flex; align-items: center; align-self: stretch; padding: 0 12px; }
      .toolbar .status[aria-expanded="true"] { background: var(--bar-open); }
      .toolbar .status[aria-expanded="true"] .tip { display: none; }
      .toolbar .tip::after { content: attr(data-keys); margin-left: 6px; padding: 0 4px; border-radius: 4px; font-size: 10px; color: oklch(1 0 0 / 0.8); background: oklch(1 0 0 / 0.2); }
      .toolbar .panel { position: absolute; bottom: 100%; left: 50%; width: max(100%, 340px); max-width: 94vw; transform: translateX(-50%); margin-bottom: 8px; overflow: hidden;
        border-radius: 12px; text-align: left; font: 11px/1.625 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: var(--panel-text); background: var(--panel);
        box-shadow: var(--panel-shadow); }
      .toolbar .panel .head { display: flex; align-items: center; gap: 6px; padding: 6px 12px; border-bottom: 1px solid var(--rule); color: var(--dim); }
      .toolbar .panel .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--tone); }
      .toolbar .panel button.shut { margin: 0 -4px 0 auto; padding: 4px; border-radius: 6px; color: var(--dim); }
      .toolbar .panel button.shut:hover { color: var(--strong); background: var(--hover); }
      .toolbar .panel .shut svg { width: 12px; height: 12px; }
      .toolbar .panel .lines { display: flex; flex-direction: column; gap: 4px; max-height: 220px; padding: 8px 12px; overflow-y: auto; overscroll-behavior: contain; }
      .toolbar .panel .now:empty { display: none; }
      .toolbar .panel .asks { display: flex; align-items: flex-start; gap: 6px; padding: 6px 12px; border-top: 1px solid var(--rule); color: var(--strong); cursor: text; }
      .toolbar .panel .asks .sign { color: var(--ok); }
      .toolbar .panel textarea.ask { all: unset; box-sizing: border-box; flex: 1; min-height: 18px; max-height: 80px; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; color: var(--strong); caret-color: var(--ok); }
      .toolbar .panel textarea.ask::placeholder { color: var(--dim); }
      .toolbar .panel .foot { display: flex; justify-content: flex-end; gap: 2px; padding: 4px 8px; border-top: 1px solid var(--rule); }
      .toolbar .panel .foot[hidden] { display: none; }
      .toolbar .panel .foot button { padding: 1px 8px; border-radius: 6px; color: var(--dim); }
      .toolbar .panel .foot button:hover { color: var(--strong); background: var(--hover); }
      .toolbar .panel .foot button[aria-checked="true"] { color: var(--on-picked); background: var(--picked); }
      /* The model and the effort are each a button that shows what is chosen, and opens a menu to choose from. */
      .toolbar .panel .foot button[data-select] { display: flex; align-items: center; gap: 4px; }
      .toolbar .panel .foot button[data-select][hidden] { display: none; }
      .toolbar .panel .foot button[data-select] .chevron { width: 10px; height: 10px; opacity: 0.7; }
      /* Patterns is not a choice as the model and the effort are: it stands apart from them, at the other end. A dot on it says one came that was not looked at. */
      .toolbar .panel .foot button[data-select="patterns"] { margin-right: auto; }
      .toolbar .panel .foot .came { width: 6px; height: 6px; border-radius: 50%; background: oklch(var(--learned)); }
      .toolbar .panel .foot .came[hidden] { display: none; }
      .toolbar .panel .foot button[data-select][aria-expanded="true"] { color: var(--strong); background: var(--hover); }
      .toolbar .panel .line, .toolbar .panel .now { flex: none; padding-left: 14px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--plain); }
      .toolbar .panel .sign { color: var(--dim); }
      .toolbar .panel [data-kind="asked"] { padding-left: 0; color: var(--strong); }
      .toolbar .panel [data-kind="outcome"] { color: var(--warn); }
      .toolbar .panel [data-kind="outcome"][data-ok] { padding-left: 0; color: var(--ok); }
      .toolbar .panel [data-kind="outcome"] .sign { color: inherit; }
      .toolbar .panel [data-level="warning"] { color: var(--warn); }
      .toolbar .panel [data-kind="trouble"], .toolbar .panel [data-level="error"] { color: var(--bad); }
      .toolbar .panel [data-kind="model"] { font-style: italic; }
      .toolbar .panel .now { padding-left: 0; color: var(--strong); }
      .toolbar .panel .now[data-state="working"] { padding-left: 14px; color: var(--busy); }
      .toolbar .panel .cursor { display: inline-block; width: 6px; height: 12px; margin-left: 6px; vertical-align: -2px; background: oklch(0.715 0 0); animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite; }
      .toolbar .light { width: 8px; height: 8px; border-radius: 50%; background: var(--tone); }
      .toolbar .light[data-state="working"] { animation: pulse 0.9s ease-in-out infinite; }
      /* Close round the light, a ring for how much of the model's limit is used: it fills from the top, and is red when little is left. */
      .toolbar .gauge { position: relative; display: flex; }
      .toolbar .ring { position: absolute; left: 50%; top: 50%; width: 16px; height: 16px; margin: -8px 0 0 -8px; transform: rotate(-90deg); overflow: visible; pointer-events: none; }
      .toolbar .ring[hidden] { display: none; }
      .toolbar .ring .track { fill: none; stroke: var(--track); stroke-width: 1.5; }
      .toolbar .ring .used { fill: none; stroke: oklch(0.723 0.192 149.6); stroke-width: 1.5; stroke-linecap: butt; transition: stroke-dasharray 0.4s ease; }
      .toolbar .ring[data-left="little"] .used { stroke: oklch(0.637 0.208 25.3); }
      .toolbar .tip { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); margin-bottom: 8px; padding: 4px 8px; border-radius: 6px; white-space: nowrap;
        font-size: 12px; line-height: 16px; color: oklch(1 0 0); background: var(--tone); box-shadow: 0 1px 3px 0 oklch(0 0 0 / 0.1), 0 1px 2px -1px oklch(0 0 0 / 0.1);
        opacity: 0; pointer-events: none; transition: opacity 0.15s cubic-bezier(0.4, 0, 0.2, 1); }
      .toolbar .status:hover .tip { opacity: 1; }
      .toolbar .rule { width: 1px; height: 16px; background: var(--divider); }
      .toolbar .group { display: flex; align-items: center; gap: 4px; }
      .toolbar [hidden] { display: none; }
      .toolbar button { all: unset; box-sizing: border-box; cursor: pointer; padding: 6px 8px; border-radius: 8px; color: var(--icon); }
      .toolbar button:hover { color: var(--icon-hover); background: var(--bar-hover); }
      .toolbar button:active { background: var(--bar-press); }
      .toolbar button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
      .toolbar .tools { display: flex; align-items: center; gap: 4px; }
      /* What is on: a light blue behind it, and its icon filled in a dark blue. So is the microphone while pi listens, and More while the tool that is on is not on the toolbar. */
      .toolbar [data-tool="voice"][aria-pressed="false"], .toolbar .tools [role="radio"][aria-checked="true"],
      .toolbar [data-tool="voice"][aria-pressed="false"]:hover, .toolbar .tools [role="radio"][aria-checked="true"]:hover { color: var(--on-chosen); background: var(--chosen); }
      .toolbar [aria-checked="true"] .fills, .toolbar [data-tool="voice"][aria-pressed="false"] .fills { fill: currentColor; }
      /* While pi listens the microphone breathes, so that it is seen to be live. */
      .toolbar [data-tool="voice"][aria-pressed="false"] svg { animation: breathe 2s cubic-bezier(0.4, 0, 0.6, 1) infinite; }
      @keyframes breathe { 50% { opacity: 0.45; } }
      /* While a panel of dials is made the DialKit switch's knob and More pulse slowly, so that it is seen to be under way with the panel shut. */
      .toolbar [data-dials="making"] :is(.switch i, svg) { animation: breathe 3s cubic-bezier(0.4, 0, 0.6, 1) infinite; }
      .toolbar .dots { fill: currentColor; stroke: none; }
      /* The arrow is the only thing in its group, which would be no taller than the arrow: the group is stretched to the toolbar's
         height (its width, where the toolbar stands upright), and the arrow with it, so it is as tall as the buttons beside it. */
      .toolbar .group:has(> [data-tool="voicemenu"]) { align-self: stretch; }
      .toolbar button[data-tool="voicemenu"] { display: flex; align-items: center; align-self: stretch; margin-left: -4px; padding: 0 2px; }
      .toolbar [data-tool="voicemenu"] svg { width: 12px; height: 12px; }
      .toolbar :is([data-tool="more"], [data-tool="voicemenu"])[aria-expanded="true"] { background: var(--bar-open); }
      /* A pattern came: the light is purple, a colour it has for nothing else, with a glow round it, and lets both go again. */
      .toolbar .light.learned { animation: learned 2.8s cubic-bezier(0.4, 0, 0.2, 1) 1; }
      @keyframes learned {
        0% { background: oklch(var(--learned)); box-shadow: 0 0 0 0 oklch(var(--learned) / 0.8), 0 0 3px 1px oklch(var(--learned) / 0.6); transform: scale(1); }
        14% { background: oklch(var(--learned)); box-shadow: 0 0 0 4px oklch(var(--learned) / 0.3), 0 0 16px 6px oklch(var(--learned) / 0.95); transform: scale(1.4); }
        55% { background: oklch(var(--learned)); box-shadow: 0 0 0 3px oklch(var(--learned) / 0.2), 0 0 12px 4px oklch(var(--learned) / 0.7); transform: scale(1.15); }
        100% { box-shadow: 0 0 0 0 oklch(var(--learned) / 0), 0 0 0 0 oklch(var(--learned) / 0); transform: scale(1); }
      }
      /* The panels over More and over the microphone's arrow. */
      .toolbar .menu { position: absolute; bottom: 100%; left: 50%; z-index: 1; transform: translateX(-50%); margin-bottom: 8px; width: 176px; padding: 2px; border-radius: 12px; text-align: left;
        color: var(--menu-text); background: var(--menu); box-shadow: var(--menu-shadow); }
      .toolbar .menu[data-menu="more"] { width: 208px; }
      .toolbar .menu[data-menu="voice"] { width: 192px; margin-bottom: 4px; }
      /* The list of patterns: wider, for a line of words under each title, and no taller than the page has room for. */
      .toolbar .menu[data-menu="patterns"] { width: 300px; max-height: min(400px, calc(100vh - 120px)); overflow-y: auto; overscroll-behavior: contain; }
      .toolbar .menu .pattern { flex-direction: column; align-items: stretch; justify-content: flex-start; gap: 1px; padding: 6px 12px; cursor: pointer; }
      .toolbar .menu .pattern .what { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-weight: 500; }
      .toolbar .menu .pattern .fresh { flex: none; padding: 0 5px; border-radius: 5px; font-size: 10px; line-height: 15px; font-weight: 500; font-style: normal; color: oklch(1 0 0); background: oklch(var(--accent)); }
      .toolbar .menu .pattern :is(.about, .part) { font-size: 12px; line-height: 17px; opacity: 0.7; white-space: normal; overflow-wrap: anywhere; }
      .toolbar .menu .pattern .part { margin-top: 5px; opacity: 0.9; }
      .toolbar .menu .pattern .part b { display: block; font-size: 10px; line-height: 15px; font-weight: 500; letter-spacing: 0.025em; text-transform: uppercase; opacity: 0.6; }
      .toolbar .menu .pattern[aria-expanded="false"] .part { display: none; }
      .toolbar .menu .pattern .part a { display: block; width: fit-content; cursor: pointer; text-decoration: underline; text-decoration-color: color-mix(in oklab, currentColor 40%, transparent); text-underline-offset: 2px; border-radius: 3px; }
      .toolbar .menu .pattern .part a:hover { text-decoration-color: currentColor; }
      .toolbar .menu .pattern .part a:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
      .toolbar .menu .none { padding: 8px 12px; font-size: 12px; line-height: 17px; opacity: 0.7; white-space: normal; }
      .toolbar .menu .name { display: flex; align-items: center; gap: 8px; }
      .toolbar .menu .name svg { flex: none; opacity: 0.6; }
      .toolbar .menu .row, .toolbar .menu .acts { position: relative; }
      .toolbar .menu .row.on, .toolbar .menu .row.on:hover { color: var(--on-chosen); background: var(--chosen); }
      .toolbar .menu .row.on .name svg { opacity: 1; }
      .toolbar .menu .row.on .fills { fill: currentColor; }
      .toolbar .menu .side { position: absolute; right: calc(100% + 10px); top: 50%; transform: translateY(-50%); padding: 2px 6px; border-radius: 6px; white-space: nowrap; font-size: 11px; line-height: 16px;
        color: var(--hint-text); background: var(--hint); box-shadow: 0 1px 3px 0 oklch(0 0 0 / 0.1); opacity: 0; pointer-events: none; transition: opacity 0.15s; }
      .toolbar .menu .row:hover > .side, .toolbar .menu .acts button:hover > .side, .toolbar .menu > button:hover > .side { opacity: 1; }
      .toolbar .menu > [data-item="dials"] { position: relative; }
      .toolbar .menu > button:disabled { opacity: 0.4; cursor: default; background: none; }
      .toolbar .menu .acts { display: flex; gap: 2px; }
      .toolbar .menu .acts button { flex: 1; justify-content: flex-start; gap: 8px; padding: 4px 12px; }
      .toolbar .menu .acts button svg { flex: none; opacity: 0.6; }
      .toolbar .menu .acts button:hover { background: var(--menu-hover); }
      .toolbar .menu .acts button:disabled { opacity: 0.35; cursor: default; background: none; }
      .toolbar .menu .acts [data-item="redo"] svg { transform: scaleX(-1); }
      /* Reset has its word; Undo and Redo beside it are their arrows alone, square, with their names in their tips. */
      .toolbar .menu .acts :is([data-item="undo"], [data-item="redo"]) { flex: none; justify-content: center; padding: 4px 8px; }
      .toolbar .menu .title { padding: 6px 12px 4px; font-size: 10px; line-height: 15px; letter-spacing: 0.025em; text-transform: uppercase; color: var(--menu-title); }
      .toolbar .menu .row { display: flex; align-items: center; border-radius: 10px; }
      .toolbar .menu .row:hover, .toolbar .menu > button:hover { background: var(--menu-hover); }
      .toolbar .menu button { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 4px 12px; border-radius: 10px; color: inherit; }
      .toolbar .menu > button { width: 100%; }
      .toolbar .menu .row button:hover, .toolbar .menu .row button:active { background: none; }
      .toolbar .menu .row [data-item] { flex: 1; }
      .toolbar .menu .row [data-pin] { margin-right: 4px; padding: 4px; border-radius: 8px; color: var(--pin); }
      .toolbar .menu .row [data-pin]:hover { color: var(--pin-hover); }
      .toolbar .menu .row [data-pin][aria-pressed="true"] { color: var(--pin-on); }
      .toolbar .menu [data-pin] svg { width: 14px; height: 14px; }
      .toolbar .menu [data-pin][aria-pressed="true"] svg { fill: currentColor; }
      .toolbar .menu kbd { color: var(--key-text); background: var(--key); }
      .toolbar .menu .tick { flex: none; visibility: hidden; }
      .toolbar .menu [aria-checked="true"] .tick { visibility: visible; }
      .toolbar .menu hr { height: 1px; margin: 4px 8px; border: 0; background: var(--menu-rule); }
      /* Theme: a row with its choices in a menu beside it. */
      .toolbar .menu .row.theme > [data-item] { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .toolbar .menu .row.theme .now { margin-left: auto; font-size: 12px; opacity: 0.5; white-space: nowrap; }
      .toolbar .menu .row.theme .chevron { flex: none; width: 12px; height: 12px; opacity: 0.5; }
      .toolbar .menu .sub { display: none; position: absolute; left: 100%; bottom: -2px; z-index: 2; width: 160px; padding: 2px; border-radius: 12px; color: var(--menu-text); background: var(--menu);
        box-shadow: var(--menu-shadow); }
      .toolbar .menu .row.theme.flip .sub { left: auto; right: 100%; }
      .toolbar .menu .row.theme:hover .sub, .toolbar .menu .row.theme.open .sub { display: block; }
      .toolbar .menu .sub button { display: flex; align-items: center; justify-content: flex-start; gap: 8px; width: 100%; padding: 4px 12px; border-radius: 10px; color: inherit; }
      .toolbar .menu .sub button:hover { background: var(--menu-hover); }
      .toolbar .menu .sub .tick { visibility: hidden; }
      .toolbar .menu .sub [aria-checked="true"] .tick { visibility: visible; }

      /* The Cyanic theme: a glossy blue capsule, gel buttons, pinstriped panels. The capsule's stops and its shine are kept apart from
         their direction, so that they lie across the toolbar and down it where it stands upright. */
      .toolbar[data-theme="cyanic"] {
        --cy-bar: oklch(0.933 0.035 244.2) 0%, oklch(0.7756 0.1035 247.65) 48%, oklch(0.6282 0.1504 252.35) 52%, oklch(0.831 0.0936 240.71) 100%; --bar: linear-gradient(180deg in srgb, var(--cy-bar));
        --bar-text: oklch(1 0 0); --cy-bar-edge: oklch(0.4798 0.1364 254.99); --cy-gloss: oklch(1 0 0 / 0.85), oklch(1 0 0 / 0.2);
        --bar-shadow: inset 0 1px 0 oklch(1 0 0 / 0.95), inset 0 -1px 2px oklch(0.3771 0.1443 258.73 / 0.45), 0 1px 0 oklch(1 0 0 / 0.3), 0 10px 24px oklch(0.379 0.1427 260.22 / 0.45);
        --divider: oklch(0.3459 0.1436 260.32 / 0.35); --grip: oklch(1 0 0 / 0.8); --grip-hover: var(--grip); --track: oklch(0.304 0.129 260.7 / 0.35);
        --icon: oklch(1 0 0); --icon-hover: oklch(1 0 0); --cy-emboss: drop-shadow(0 1px 1px oklch(0.304 0.129 260.7 / 0.65));
        --bar-hover: radial-gradient(circle at 50% 30% in srgb, oklch(1 0 0 / 0.55), oklch(1 0 0 / 0.1));
        --bar-open: oklch(0.272 0.128 262.2 / 0.35); --cy-well: inset 0 1px 2px oklch(0.229 0.113 262.8 / 0.6);
        --cy-groove: oklch(0.3459 0.1436 260.32 / 0.28); --cy-groove-shadow: inset 0 1px 2px oklch(0.2616 0.1138 261.1 / 0.45);
        --chosen: linear-gradient(180deg in srgb, oklch(0.752 0.131 251.7) 0%, oklch(0.526 0.191 259.6) 48%, oklch(0.425 0.168 260.63) 52%, oklch(0.6911 0.1653 254.57) 100%); --on-chosen: oklch(1 0 0);
        --cy-chosen-shadow: inset 0 1px 0 oklch(1 0 0 / 0.8), 0 0 0 1px oklch(0.3684 0.1355 259.9), 0 1px 2px oklch(0.2616 0.1138 261.1 / 0.6);
        --end: linear-gradient(180deg in srgb, oklch(0.8325 0.0929 19.22) 0%, oklch(0.6258 0.2155 24.81) 48%, oklch(0.493 0.1972 27.93) 52%, oklch(0.7314 0.1652 21.99) 100%);
        --cy-end-text: oklch(1 0 0); --cy-end-shadow: inset 0 1px 0 oklch(1 0 0 / 0.85), 0 0 0 1px oklch(0.367 0.146 27.8);
        --menu: repeating-linear-gradient(0deg in srgb, oklch(1 0 0) 0 2px, oklch(0.9605 0.0046 258.32) 2px 4px); --menu-text: oklch(0.218 0 0); --cy-menu-edge: oklch(0.6847 0.0354 256.79);
        --menu-shadow: inset 0 1px 0 oklch(1 0 0), 0 10px 24px oklch(0.251 0.099 259.3 / 0.35); --cy-lit: linear-gradient(180deg in srgb, oklch(0.752 0.131 251.7), oklch(0.526 0.191 259.6));
        --menu-title: oklch(0.218 0 0 / 0.55); --menu-rule: oklch(0 0 0 / 0.12); --pin: oklch(0.218 0 0 / 0.3); --pin-on: oklch(0.218 0 0 / 0.7); --cy-lit-pin-on: oklch(1 0 0 / 0.8);
        /* The status panel is a dark terminal, whatever the page. */
        --panel: linear-gradient(180deg in srgb, oklch(0.3661 0.0153 259.81), oklch(0.173 0.009 264.3) 12%, oklch(0.163 0.009 264.3)); --panel-edge: oklch(0.4798 0.1364 254.99);
        --panel-shadow: inset 0 1px 0 oklch(1 0 0 / 0.35), 0 10px 24px oklch(0.251 0.099 259.3 / 0.45);
        --rule: oklch(1 0 0 / 0.1); --dim: oklch(0.556 0 0); --plain: oklch(0.715 0 0); --strong: oklch(1 0 0); --hover: oklch(1 0 0 / 0.1);
        --warn: oklch(0.8369 0.1644 84.43); --ok: oklch(0.8 0.182 151.7); --bad: oklch(0.711 0.166 22.2); --busy: oklch(0.76859 0.16466 70.08); --picked: oklch(0.87 0 0); --on-picked: oklch(0.154 0 0); }
      /* Cyanic with the lights off: the same gel and steel, unlit. The shine from above is nearly gone, the body is
         deep and dark, and what light there is gathers low in the gel, where it always did. */
      @media (prefers-color-scheme: dark) {
        .toolbar[data-theme="cyanic"] {
          --cy-bar: oklch(0.389 0.081 261) 0%, oklch(0.315 0.085 260.2) 48%, oklch(0.253 0.08 261.2) 52%, oklch(0.4683 0.1423 257.27) 100%; --cy-bar-edge: oklch(0.21 0.064 259.4);
          --cy-gloss: oklch(1 0 0 / 0.2), oklch(1 0 0 / 0.02);
          --bar-shadow: inset 0 1px 0 oklch(1 0 0 / 0.22), inset 0 -1px 2px oklch(0 0 0 / 0.55), 0 1px 0 oklch(1 0 0 / 0.05), 0 10px 24px oklch(0 0 0 / 0.6);
          --divider: oklch(0 0 0 / 0.4); --grip: oklch(0.926 0.026 253.6 / 0.6); --track: oklch(0 0 0 / 0.45);
          --icon: oklch(0.926 0.026 253.6); --cy-emboss: drop-shadow(0 1px 1px oklch(0 0 0 / 0.7)); --bar-hover: radial-gradient(circle at 50% 30% in srgb, oklch(1 0 0 / 0.22), oklch(1 0 0 / 0.04));
          --bar-open: oklch(0 0 0 / 0.4); --cy-well: inset 0 1px 2px oklch(0 0 0 / 0.7); --cy-groove: oklch(0 0 0 / 0.35); --cy-groove-shadow: inset 0 1px 2px oklch(0 0 0 / 0.6);
          --chosen: linear-gradient(180deg in srgb, oklch(0.5464 0.1397 256.59) 0%, oklch(0.401 0.152 260.91) 48%, oklch(0.3192 0.1276 261.65) 52%, oklch(0.561 0.167 257.4) 100%);
          --cy-chosen-shadow: inset 0 1px 0 oklch(1 0 0 / 0.3), 0 0 0 1px oklch(0.213 0.078 261), 0 1px 2px oklch(0 0 0 / 0.7);
          --end: linear-gradient(180deg in srgb, oklch(0.56 0.102 17.7) 0%, oklch(0.4546 0.1594 24.16) 48%, oklch(0.334 0.1303 26.48) 52%, oklch(0.569 0.156 21.2) 100%);
          --cy-end-text: oklch(0.9201 0.0265 17.64); --cy-end-shadow: inset 0 1px 0 oklch(1 0 0 / 0.3), 0 0 0 1px oklch(0.2295 0.0893 26.06);
          --menu: repeating-linear-gradient(0deg in srgb, oklch(0.251 0.0145 261.66) 0 2px, oklch(0.2217 0.0126 264.28) 2px 4px); --menu-text: oklch(0.9332 0.0075 260.73); --cy-menu-edge: oklch(0.391 0.031 257.7);
          --menu-shadow: inset 0 1px 0 oklch(1 0 0 / 0.12), 0 10px 24px oklch(0 0 0 / 0.6); --cy-lit: linear-gradient(180deg in srgb, oklch(0.5464 0.1397 256.59), oklch(0.401 0.152 260.91));
          --menu-title: oklch(0.9332 0.0075 260.73 / 0.55); --menu-rule: oklch(1 0 0 / 0.12); --pin: oklch(0.9332 0.0075 260.73 / 0.3); --pin-on: oklch(0.9332 0.0075 260.73 / 0.7); --cy-lit-pin-on: var(--pin-on);
          --panel-edge: oklch(0.3161 0.1053 258.96); --panel-shadow: inset 0 1px 0 oklch(1 0 0 / 0.15), 0 10px 24px oklch(0 0 0 / 0.6); }
      }
      .toolbar[data-theme="cyanic"], .toolbar[data-theme="cyanic"] > .group > button, .toolbar[data-theme="cyanic"] > button, .toolbar[data-theme="cyanic"] .tools button { border-radius: 9999px; }
      .toolbar[data-theme="cyanic"] { border: 1px solid var(--cy-bar-edge); }
      .toolbar[data-theme="cyanic"]:is([data-place="l"], [data-place="r"]) { --bar: linear-gradient(90deg in srgb, var(--cy-bar)); }
      .toolbar[data-theme="cyanic"]::before { content: ""; position: absolute; inset: 1px 6px 50% 6px; border-radius: 9999px; background: linear-gradient(180deg in srgb, var(--cy-gloss)); pointer-events: none; }
      .toolbar[data-theme="cyanic"]:is([data-place="l"], [data-place="r"])::before { inset: 6px 50% 6px 1px; background: linear-gradient(90deg in srgb, var(--cy-gloss)); }
      .toolbar[data-theme="cyanic"] > .group > button, .toolbar[data-theme="cyanic"] > button, .toolbar[data-theme="cyanic"] .tools button { color: var(--icon); filter: var(--cy-emboss); }
      .toolbar[data-theme="cyanic"] > .group > button:hover, .toolbar[data-theme="cyanic"] > button:hover, .toolbar[data-theme="cyanic"] .tools button:hover { color: var(--icon-hover); background: var(--bar-hover); }
      /* The tools lie in one track, and the one that is on is a deep blue drop of gel. One tool alone has no track. */
      .toolbar[data-theme="cyanic"] .tools:not(.one) { padding: 2px; margin: -2px 0; border-radius: 9999px; background: var(--cy-groove); box-shadow: var(--cy-groove-shadow); }
      .toolbar[data-theme="cyanic"]:is([data-place="l"], [data-place="r"]) .tools:not(.one) { margin: 0 -2px; }
      .toolbar[data-theme="cyanic"] .tools [role="radio"][aria-checked="true"], .toolbar[data-theme="cyanic"] .tools [role="radio"][aria-checked="true"]:hover { color: var(--on-chosen);
        background: var(--chosen); box-shadow: var(--cy-chosen-shadow); }
      .toolbar[data-theme="cyanic"] :is([data-tool="voice"][aria-pressed="false"], .status[aria-expanded="true"], :is([data-tool="more"], [data-tool="voicemenu"])[aria-expanded="true"]),
      .toolbar[data-theme="cyanic"] [data-tool="voice"][aria-pressed="false"]:hover { color: oklch(1 0 0); background: var(--bar-open); box-shadow: var(--cy-well); }
      .toolbar[data-theme="cyanic"] [data-tool="end"], .toolbar[data-theme="cyanic"] [data-tool="end"]:hover { color: var(--cy-end-text); background: var(--end); box-shadow: var(--cy-end-shadow); }
      /* Panels: white pinstripes, a thin steel border, a soft shadow. */
      .toolbar[data-theme="cyanic"] :is(.menu, .menu .sub) { border-radius: 14px; border: 1px solid var(--cy-menu-edge); }
      .toolbar[data-theme="cyanic"] .menu button { color: var(--menu-text); filter: none; border-radius: 10px; }
      .toolbar[data-theme="cyanic"] .menu :is(.row:hover, .row.on, .row.on:hover, .acts button:hover:not(:disabled), .sub button:hover, > button:hover) { color: oklch(1 0 0); background: var(--cy-lit); }
      .toolbar[data-theme="cyanic"] .menu :is(.row:hover, .row.on) > button, .toolbar[data-theme="cyanic"] .menu :is(.acts button:hover:not(:disabled), .sub button:hover, > button:hover) { color: oklch(1 0 0); }
      .toolbar[data-theme="cyanic"] .menu .row:hover .sub button:not(:hover) { color: var(--menu-text); }
      .toolbar[data-theme="cyanic"] .menu :is(.row:hover, .row.on) [data-pin] { color: oklch(1 0 0 / 0.8); }
      .toolbar[data-theme="cyanic"] .menu :is(.row:hover, .row.on) [data-pin][aria-pressed="true"] { color: var(--cy-lit-pin-on); }
      .toolbar[data-theme="cyanic"] .panel { border-radius: 14px; border: 1px solid var(--panel-edge); }
      .toolbar[data-theme="cyanic"] .panel button { color: var(--plain); filter: none; }
      .toolbar .menu .switch { flex: none; display: flex; align-items: center; width: 36px; height: 20px; padding: 2px; box-sizing: border-box; border-radius: 9999px; background: var(--switch); transition: background 0.15s; }
      .toolbar .menu .switch i { width: 16px; height: 16px; border-radius: 50%; background: var(--knob); box-shadow: var(--knob-shadow); transition: transform 0.15s; }
      .toolbar .menu [aria-checked="true"] .switch { background: var(--switch-on); }
      .toolbar .menu [aria-checked="true"] .switch i { transform: translateX(16px); }
      .toolbar [role="radio"] { position: relative; transition: color 0.2s; }
      .toolbar [role="radio"][aria-checked="true"], .toolbar [role="radio"][aria-checked="true"]:hover { color: oklch(1 0 0); background: none; }
      .toolbar .group { position: relative; }
      .toolbar .hint { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); margin-bottom: 8px; display: flex; align-items: center; gap: 6px;
        padding: 4px 8px; border-radius: 6px; white-space: nowrap; font-size: 12px; line-height: 16px; color: var(--hint-text); background: var(--hint);
        box-shadow: 0 1px 3px 0 oklch(0 0 0 / 0.1), 0 1px 2px -1px oklch(0 0 0 / 0.1); opacity: 0; pointer-events: none; transition: opacity 0.15s cubic-bezier(0.4, 0, 0.2, 1); }
      .toolbar .group:has(> button:hover) > .hint { opacity: 1; }
      .toolbar .group:has(> .menu:not([hidden])) > .hint { display: none; }
      .toolbar kbd { padding: 0 4px; border-radius: 4px; font: 10px/16px ui-sans-serif, system-ui, sans-serif; color: var(--hint-key-text); background: var(--hint-key); }
      /* The last button puts Talkman away. It is an X, whose two lines turn to a T when the toolbar is folded to that one button. */
      .toolbar [data-tool="end"] { background: var(--end); }
      .toolbar [data-tool="end"] path { transform-box: view-box; transform-origin: 12px 12px; transition: transform 0.35s cubic-bezier(0.4, 0, 0.2, 1); }
      /* While pi works it is a stop button: a square, in place of the lines. */
      .toolbar [data-tool="end"] .square { fill: currentColor; stroke: none; opacity: 0; transform-box: view-box; transform-origin: 12px 12px; transform: scale(0.4); transition: opacity 0.2s, transform 0.2s; }
      .toolbar:not(.folded) [data-tool="end"].stops .square { opacity: 1; transform: none; }
      .toolbar [data-tool="end"] :is(.a, .b) { transition: transform 0.35s cubic-bezier(0.4, 0, 0.2, 1), opacity 0.2s; }
      .toolbar:not(.folded) [data-tool="end"].stops :is(.a, .b) { opacity: 0; }
      .toolbar [data-tool="end"] .a { transform: rotate(45deg); }
      .toolbar [data-tool="end"] .b { transform: rotate(135deg); }
      .toolbar.folded [data-tool="end"] .a { transform: translateY(-6px) scaleX(0.86); }
      .toolbar.folded [data-tool="end"] .b { transform: rotate(90deg) scaleX(0.86); }
      /* Tips, menus and the panel open away from the side it rests at. */
      .toolbar:is([data-place="t"], [data-place="tl"], [data-place="tr"]) :is(.hint, .tip, .menu) { bottom: auto; top: 100%; margin: 8px 0 0; }
      .toolbar:is([data-place="t"], [data-place="tl"], [data-place="tr"]) .panel { bottom: auto; top: 100%; margin: 4px 0 0; }
      .toolbar[data-place="l"] :is(.hint, .tip, .menu) { bottom: auto; top: 50%; left: 100%; transform: translateY(-50%); margin: 0 0 0 12px; }
      .toolbar[data-place="r"] :is(.hint, .tip, .menu) { bottom: auto; top: 50%; left: auto; right: 100%; transform: translateY(-50%); margin: 0 12px 0 0; }
      .toolbar[data-place="l"] .panel { bottom: auto; top: 50%; left: 100%; transform: translateY(-50%); margin: 0 0 0 4px; width: 340px; }
      .toolbar[data-place="r"] .panel { bottom: auto; top: 50%; left: auto; right: 100%; transform: translateY(-50%); margin: 0 4px 0 0; width: 340px; }
      .toolbar:is([data-place="bl"], [data-place="tl"]) .panel { left: 0; transform: none; }
      .toolbar:is([data-place="br"], [data-place="tr"]) .panel { left: auto; right: 0; transform: none; }
      .toolbar:is([data-place="br"], [data-place="tr"]) .menu[data-menu="voice"] { left: auto; right: -40px; transform: none; }
      .toolbar:is([data-place="l"], [data-place="bl"], [data-place="tl"]) .menu .side { right: auto; left: calc(100% + 10px); }
      .toolbar svg { display: block; width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
      /* In dark these come after the rules above that they would lose to in light: a hovered button in a menu is white, and Reset is
         filled on hover even when it cannot be pressed. */
      @media (prefers-color-scheme: dark) {
        .toolbar button:hover { color: oklch(1 0 0); }
        .toolbar .menu .acts button:hover { background: var(--menu-hover); }
      }
      /* The Graphite theme: the look of DialKit (the dialkit package by Josh Puckett, MIT, joshpuckett/dialkit), from the values in its
         stylesheet. The toolbar is its panel, the menus its dropdowns, the buttons its controls, the tool that is on its chosen option, the
         switch its toggle. Quiet neutral surfaces and no colour on the chrome: only the light, the ring and the ink keep theirs, as they say
         something. Light here, and dark in the rules for a dark page below; a page that has kept nothing is dark. Written after the other
         looks, so that each rule here wins where it says the same as theirs. Its edge is drawn inside, as DialKit draws its panel's while it
         opens and closes, so the toolbar is the size it is in the other looks. */
      .toolbar[data-theme="graphite"] {
        --bar: oklch(0.9554 0.0013 286.37); --divider: oklch(0 0 0 / 0.1); --track: oklch(0 0 0 / 0.15); --end: oklch(0 0 0 / 0.075); --bar-hover: oklch(0 0 0 / 0.1); --bar-press: oklch(0 0 0 / 0.12); --key: oklch(0 0 0 / 0.06);
        --bar-text: oklch(0 0 0 / 0.9); --menu-text: oklch(0 0 0 / 0.6); --grip: oklch(0 0 0 / 0.35); --icon: oklch(0.269 0 0); --focus: oklch(0 0 0 / 0.55);
        --bar-shadow: inset 0 0 0 1px var(--divider), 0 2px 10px oklch(0 0 0 / 0.06); --panel-shadow: 0 4px 20px oklch(0 0 0 / 0.08); --menu-shadow: inset 0 0 0 1px var(--divider), 0 4px 16px oklch(0 0 0 / 0.13);
        --knob-shadow: 0 0 0 1px oklch(0 0 0 / 0.06), 0 1px 2px oklch(0 0 0 / 0.08);
        /* DialKit has few colours, and each is in several roles here. */
        --menu: var(--bar); --hint: var(--bar); --panel: var(--bar); --menu-rule: var(--divider); --panel-edge: var(--divider); --rule: var(--divider); --switch-on: var(--track);
        --hover: var(--bar-hover); --bar-open: var(--bar-press); --chosen: var(--bar-press); --switch: var(--bar-press); --picked: var(--bar-press); --hint-key: var(--key);
        --on-chosen: var(--bar-text); --hint-text: var(--bar-text); --knob: var(--bar-text); --strong: var(--bar-text); --on-picked: var(--bar-text);
        --panel-text: var(--menu-text); --grip-hover: var(--menu-text); --pin-hover: var(--menu-text); --plain: var(--menu-text);
        --menu-title: var(--grip); --pin: var(--grip); --dim: var(--grip); --key-text: var(--grip); --hint-key-text: var(--grip); --icon-hover: var(--icon); --pin-on: var(--icon);
        border-radius: 14px;
        backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);
        font: 500 13px/18px system-ui, sans-serif; font-variant-numeric: tabular-nums; -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; }
      .toolbar[data-theme="graphite"] > button, .toolbar[data-theme="graphite"] > .group > button, .toolbar[data-theme="graphite"] .tools button {
        color: var(--icon); border-radius: 8px; transition: background-color 0.15s, color 0.15s; }
      .toolbar[data-theme="graphite"] > button:hover, .toolbar[data-theme="graphite"] > .group > button:hover, .toolbar[data-theme="graphite"] .tools button:hover { color: var(--icon-hover); background: var(--bar-hover); }
      .toolbar[data-theme="graphite"] > button:active, .toolbar[data-theme="graphite"] > .group > button:active, .toolbar[data-theme="graphite"] .tools button:active { background: var(--bar-press); }
      .toolbar[data-theme="graphite"] button:focus-visible { outline-offset: -2px; }
      /* On: the tool that is on, the microphone while pi listens, More while the tool that is on is in it, and whatever is open. */
      .toolbar[data-theme="graphite"] :is(.tools [role="radio"][aria-checked="true"], [data-tool="voice"][aria-pressed="false"]),
      .toolbar[data-theme="graphite"] :is(.tools [role="radio"][aria-checked="true"], [data-tool="voice"][aria-pressed="false"]):hover { color: var(--on-chosen); background: var(--chosen); }
      .toolbar[data-theme="graphite"] :is(.status, [data-tool="more"], [data-tool="voicemenu"])[aria-expanded="true"] { background: var(--bar-open); }
      /* Tips: a small panel of its own. Keys: DialKit's shortcut pill. */
      .toolbar[data-theme="graphite"] :is(.hint, .menu .side) { border-radius: 8px; font-weight: 500; box-shadow: var(--menu-shadow); }
      .toolbar[data-theme="graphite"] kbd { padding: 0 5px; font: 600 10px/16px system-ui, sans-serif; letter-spacing: 0.02em; }
      /* Menus: DialKit's dropdown, its options a row tall. */
      .toolbar[data-theme="graphite"] :is(.menu, .menu .sub) { padding: 6px; border-radius: 15px; }
      .toolbar[data-theme="graphite"] .menu :is(.row, > button, .acts button, .sub button) { min-height: 36px; border-radius: 8px; }
      .toolbar[data-theme="graphite"] .menu :is(> button, .row [data-item], .acts button, .sub button) { padding: 8px 10px; border-radius: 8px; color: inherit; transition: background-color 0.15s, color 0.15s; }
      .toolbar[data-theme="graphite"] .menu .acts :is([data-item="undo"], [data-item="redo"]) { width: 36px; padding: 8px; }
      .toolbar[data-theme="graphite"] .menu :is(.row:hover, > button:hover, .acts button:hover:not(:disabled), .sub button:hover) { background: var(--bar-hover); }
      .toolbar[data-theme="graphite"] .menu :is(.row.on, .row.on:hover) { color: var(--on-chosen); background: var(--chosen); }
      .toolbar[data-theme="graphite"] .menu [aria-checked="true"] { color: var(--on-chosen); }
      .toolbar[data-theme="graphite"] .menu :is(.name svg, .acts button svg, .chevron, .tick) { color: var(--icon); opacity: 1; }
      .toolbar[data-theme="graphite"] .menu .row.on .name svg { color: var(--on-chosen); }
      .toolbar[data-theme="graphite"] .menu .title { padding: 8px 10px 4px; font-size: 12px; font-weight: 550; line-height: 16px; letter-spacing: 0; text-transform: none; }
      .toolbar[data-theme="graphite"] .menu hr { margin: 4px 6px; }
      .toolbar[data-theme="graphite"] .menu .row [data-pin] { margin-right: 4px; padding: 4px; border-radius: 6px; }
      .toolbar[data-theme="graphite"] .menu .row.theme .now { font-size: 13px; color: var(--menu-text); opacity: 1; }
      .toolbar[data-theme="graphite"] .menu .row.theme .chevron { width: 16px; height: 16px; }
      /* The Theme menu stands out from its row, over the panel's edge, with a strip that keeps the row under the pointer on the way to it. */
      .toolbar[data-theme="graphite"] .menu .row.theme .sub { left: calc(100% + 3px); bottom: -6px; }
      .toolbar[data-theme="graphite"] .menu .row.theme.flip .sub { left: auto; right: calc(100% + 3px); }
      .toolbar[data-theme="graphite"] .menu .row.theme::after { content: ""; position: absolute; top: 0; bottom: 0; left: 100%; width: 4px; }
      .toolbar[data-theme="graphite"] .menu .row.theme.flip::after { left: auto; right: 100%; }
      .toolbar[data-theme="graphite"] .menu .switch { border-radius: 10px; transition: background 0.2s; }
      /* The status panel: DialKit's panel. What its lines say keeps its colours. */
      .toolbar[data-theme="graphite"] .panel { border-radius: 14px; border: 1px solid var(--panel-edge); }
      .toolbar[data-theme="graphite"] .panel button.shut { color: var(--icon); }
      /* Icons: DialKit draws on a 16 grid, 1.25 wide, and its plain line icons (chevron, close, check, reset) 1.5 wide, all in one solid
         colour. These are drawn on a 24 grid, so at 16px a stroke of 1.875 is DialKit's 1.25 and one of 2.25 its 1.5; at 12px and 14px,
         more again. Its chevron and close are these, at half as large again; its check is drawn below. */
      .toolbar[data-theme="graphite"] svg { stroke-width: 1.875; }
      .toolbar[data-theme="graphite"] :is(.tick, .chevron, .acts svg, [data-tool="end"] svg) { stroke-width: 2.25; }
      .toolbar[data-theme="graphite"] :is([data-tool="voicemenu"] svg, .panel .shut svg) { stroke-width: 3; }
      .toolbar[data-theme="graphite"] .menu [data-pin] svg { stroke-width: 2.143; }
      /* DialKit's check (ICON_CHECK in its icons.ts, MIT, joshpuckett/dialkit: M3 8.5L6.5 12L13 4.5), half as large again for this grid. */
      .toolbar[data-theme="graphite"] .tick path { d: path("M4.5 12.75L9.75 18L19.5 6.75"); }
      /* DialKit's reset (ICON_RESET in its icons.ts, MIT, joshpuckett/dialkit), half as large again for this grid. */
      .toolbar[data-theme="graphite"] .restart path:first-child { d: path("M4.125 11.906C4.125 16.307 7.586 19.875 11.958 19.875C16.331 19.875 19.875 16.307 19.875 11.906C19.875 7.505 16.331 4.125 11.958 4.125C9.467 4.125 7.12 5.237 5.625 7.125"); }
      .toolbar[data-theme="graphite"] .restart path:last-child { d: path("M5.625 3.375V7.125H9.583"); }
      @media (prefers-color-scheme: dark) {
        .toolbar[data-theme="graphite"] {
          --bar: oklch(0.244 0.002 286.3); --divider: oklch(1 0 0 / 0.106); --track: oklch(1 0 0 / 0.15); --end: oklch(1 0 0 / 0.055); --bar-hover: oklch(1 0 0 / 0.1); --bar-press: oklch(1 0 0 / 0.11); --key: oklch(1 0 0 / 0.06);
          --bar-text: oklch(0.976 0 0); --menu-text: oklch(1 0 0 / 0.7); --grip: oklch(1 0 0 / 0.4); --icon: oklch(0.885 0 0); --focus: oklch(1 0 0 / 0.6);
          --bar-shadow: inset 0 0 0 1px var(--divider), 0 4px 16px oklch(0 0 0 / 0.25); --panel-shadow: 0 8px 32px oklch(0 0 0 / 0.5); --knob-shadow: none; }
      }
      @media (prefers-reduced-motion: reduce) { .toolbar .light, .toolbar .cursor, .toolbar [data-tool="voice"] svg, .toolbar [data-dials="making"] :is(.switch i, svg), .mark::before { animation: none !important; } .toolbar .light.learned { background: oklch(var(--learned)); box-shadow: 0 0 0 3px oklch(var(--learned) / 0.25), 0 0 12px 4px oklch(var(--learned) / 0.8); } .toolbar, .toolbar .tip, .toolbar .hint, .toolbar [data-tool="end"] path, .ink .gone { transition: none; } button.send.refused { animation: none; } }
    </style>
    <div class="band"></div><div class="point"></div>
    <span class="chip num"></span><svg class="arc"><path /></svg><span class="chip radius"></span>
    <div class="wide"><i></i><i></i><span class="chip"></span></div><div class="tall"><i></i><i></i><span class="chip"></span></div>
    <div class="label"></div>
    <div class="recorder" role="dialog" aria-label="Keys to hold for pointing">
      <div class="title">Keys to hold for pointing</div>
      <div class="keys"></div>
      <div class="pressing"></div>
      <div class="row"><span class="hint">Enter saves, Escape closes</span><button class="cancel">Cancel</button><button class="save">Save</button></div>
    </div>
    <div class="catch"></div>
    <svg class="ink" aria-hidden="true"></svg>
    <canvas class="live" aria-hidden="true"></canvas>
    <button type="button" class="sendall" aria-label="Send all comments" hidden>Send all <b></b></button>
    <button type="button" class="clear" aria-label="Clear what is drawn" title="Clear (Esc)" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12" /><path d="M18 6 6 18" /></svg></button>
    <button type="button" class="send" aria-label="Send what is drawn" hidden>Send<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4v7a4 4 0 0 1-4 4H4" /><path d="m9 10-5 5 5 5" /></svg></button>
    <div class="toolbar" role="toolbar" aria-label="Talkman">
      <div class="panel" role="log" aria-label="What Talkman is doing" hidden>
        <div class="head"><span class="dot"></span>pi · talkman<button type="button" class="shut" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12" /><path d="M18 6 6 18" /></svg></button></div>
        <div class="lines"><div class="now"></div></div>
        <label class="asks"><span class="sign">&gt;</span><textarea class="ask" rows="1" aria-label="Ask Talkman" placeholder="Ask Talkman…" spellcheck="false"></textarea></label>
        <div class="foot" role="radiogroup" aria-label="Model" hidden></div>
      </div>
      <span class="handle" aria-hidden="true"><svg viewBox="0 0 8 14"><circle cx="2" cy="2" r="1.1" /><circle cx="6" cy="2" r="1.1" /><circle cx="2" cy="7" r="1.1" /><circle cx="6" cy="7" r="1.1" /><circle cx="2" cy="12" r="1.1" /><circle cx="6" cy="12" r="1.1" /></svg></span>
      <button type="button" class="status" data-tool="status" aria-expanded="false"><span class="gauge"><svg class="ring" viewBox="0 0 16 16" role="img" hidden><circle class="track" cx="8" cy="8" r="7" /><circle class="used" cx="8" cy="8" r="7" pathLength="100" stroke-dasharray="0 100" /></svg><span class="light"></span></span><span class="tip" role="tooltip"></span></button>
      <span class="rule"></span>
      <span class="tools" role="radiogroup" aria-label="Tool">
        <span class="group"><button type="button" role="radio" data-tool="point" aria-label="Point" aria-checked="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="fills" d="M4 3l7 17 2.5-7.5L21 10z" /></svg></button></span>
        <span class="group"><button type="button" role="radio" data-tool="inspect" aria-label="Inspect" aria-checked="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="fills" d="M12.034 12.681a.498.498 0 0 1 .647-.647l9 3.5a.5.5 0 0 1-.033.943l-3.444 1.068a1 1 0 0 0-.66.66l-1.067 3.443a.5.5 0 0 1-.943.033z" /><path d="M21 11V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6" /></svg></button></span>
        <span class="group"><button type="button" role="radio" data-tool="pencil" aria-label="Draw" aria-checked="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="fills" d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg></button></span>
        <span class="group"><button type="button" role="radio" data-tool="text" aria-label="Text" aria-checked="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16" /><path d="M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2" /><path d="M9 20h6" /></svg></button></span>
        <span class="group"><button type="button" role="radio" data-tool="comment" aria-label="Comment" aria-checked="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="fills" d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" /></svg></button></span>
      </span>
      <span class="group"><button type="button" data-tool="more" aria-label="More" aria-haspopup="menu" aria-expanded="false"><svg class="dots" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.75" /><circle cx="12" cy="12" r="1.75" /><circle cx="19" cy="12" r="1.75" /></svg></button><div class="menu" data-menu="more" role="menu" aria-label="All tools" hidden></div></span>
      <span class="group"><span class="rule"></span><button type="button" data-tool="voice" aria-label="Mute" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect class="fills" x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1" /><path d="M12 18v4" /></svg></button></span>
      <span class="group"><button type="button" data-tool="voicemenu" aria-label="Microphone and computer audio" aria-haspopup="menu" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg></button><div class="menu" data-menu="voice" role="menu" aria-label="Microphone" hidden></div></span>
      <span class="group last"><button type="button" data-tool="end" aria-label="Pause"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="a" d="M5 12h14" /><path class="b" d="M5 12h14" /><rect class="square" x="6.5" y="6.5" width="11" height="11" rx="2" /></svg></button></span>
    </div>`;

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
        const source = await talkman.sourceOf(element);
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

  /** How much room a label above a box takes. */
  const ROOM = 30;
  /** How round each corner of an element is, in pixels: top left, top right, bottom right, bottom left. */
  function roundingOf(element, box) {
    const style = getComputedStyle(element);
    return ["TopLeft", "TopRight", "BottomRight", "BottomLeft"].map((corner) => {
      const value = String(style[`border${corner}Radius`] || "0").split(" ")[0];
      const number = parseFloat(value) || 0;
      return Math.round(Math.max(0, Math.min(value.endsWith("%") ? (number * box.width) / 100 : number, box.width / 2, box.height / 2)));
    });
  }
  /** The rounding of a box drawn four pixels out from one rounded so. */
  const around = (rounding) => rounding.map((r) => `${r + 4}px`).join(" ");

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
      if (!there) continue;
      Object.assign(mark.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` });
      mark.style.setProperty("--r", around(roundingOf(element, box)));
      mark.classList.toggle("low", top < ROOM);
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

  talkman.follow((state) => {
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

  // Pointing. Nothing of it shows, and nothing of the page's is touched, until it is on. What is under the
  // pointer then has a thin box around it, rounded as it is, and a label saying what it is. What else shows
  // is the measure of the part of it the pointer is on. In the middle: its width and its height. On its
  // padding: the padding tinted, and that side's size. On its border: the border tinted, and its thickness.
  // Near a corner: how round that corner is. And gone out into its margin, it is still what is pointed at:
  // the margin is tinted, with that side's size. Between two of the things laid out in it, in a row, a column
  // or a grid: the space between them tinted, with its size, named "gap" where it is the gap set, as what is
  // left over is shared out where it is ("space-between"), and "space" otherwise. What is pointed at is said to pi each time it changes, with
  // where it is written, so that "this" can be understood. All of it is in one colour: one measure shows at a
  // time, and its name beside the number ("padding 24") is what tells it from the others.
  //
  // Pointing is one of the tools, of which one is on at a time: with Point nothing of this shows and the
  // page is the app's, and Inspect is pointing. There are two ways to have it on. A key held on this page:
  // the tool is Inspect while it is held, and when it is let go the tool is the one before, nothing is pointed
  // at any more and the page is the app's again. Or Inspect chosen, on the toolbar, with its keys, or by pi or
  // any other program flipping the switch (`state.tool`): then it is on until another tool is chosen,
  // and holding the key and letting it go changes nothing. The key uses that same switch, so whoever asks is
  // told the same.
  //
  // While it is on, a click locks what is under the pointer, and a click on something locked lets it go, so
  // several things can be locked. What is said to pi is every locked thing and what the pointer is over.
  // Escape lets go of all that is locked. The up arrow takes what the pointed-at element lies in.
  //
  // Which keys: the left Option key (Alt, off a Mac) until others are recorded. pi opens the recorder
  // (`state.recording`); the keys are pressed here, where every key is seen, and kept by pi in a settings file.
  //
  // The part that finds what is under the pointer and draws the box needs only a page. Where the element is
  // written, and what component it is in, is asked of `sourceOf` and of React, and is left out where unknown.
  /** Whether what the pointer is only over counts as pointed at. With false, only a click does. */
  const HOVER_COUNTS = true;
  /** Whether the measures are shown: the tints, the sizes and the rounding. */
  const TINTS = true;
  /** How near an edge counts as near a corner, in pixels; less on something small. */
  const CORNER = 24;
  /** How long the pointer rests on something before it is said, in milliseconds. */
  const REST = 120;
  const [band, pointBox, label, num, radiusNum, arc, wide, tall] =
    ["band", "point", "label", "num", "radius", "arc", "wide", "tall"].map((name) => /** @type {HTMLElement} */ (root.querySelector(`.${name}`)));
  /** All that is drawn for what the pointer is over. */
  const drawn = [band, pointBox, label, num, radiusNum, arc, wide, tall];
  /**
   * Where pointing stands on this page. "off": it is not on. "asked": the key is held, and pi has yet to say
   * Inspect is on. "held": the key is held, and pi says Inspect is on. "ending": the key was let go, and pi has
   * yet to say what the tool now is; nothing shows meanwhile. "on": Inspect is the tool, chosen, with no key.
   * @typedef {"off" | "asked" | "held" | "ending" | "on"} Phase
   */
  /** @type {Phase} */
  let phase = "off";
  /**
   * Where pointing stands after something happens, given whether pi says Inspect is on. "down": the key is
   * pressed. "up": it is let go, another key is pressed with it, or the page is left. "stay": Inspect is chosen
   * while it is held. "inspect" and "other": pi now says Inspect is on, or now says another tool is.
   * "gone": pi is not there. "answered": pi answered what was asked when the key was let go, or could not.
   * Every way pointing can go is here, and only here.
   * @param {Phase} from
   * @param {"down" | "up" | "stay" | "inspect" | "other" | "gone" | "answered"} event
   * @param {boolean} inspect
   * @returns {Phase}
   */
  function after(from, event, inspect) {
    switch (from) {
      case "off":
        return event === "down" ? "asked" : event === "inspect" ? "on" : "off";
      case "asked":
        // Inspect chosen before pi says the key's Inspect is on: nothing until pi says so, then on as if chosen.
        return event === "inspect" ? "held" : event === "up" ? "ending" : event === "stay" ? "off" : "asked";
      case "held":
        return event === "other" || event === "gone" ? "off" : event === "up" ? "ending" : event === "stay" ? "on" : "held";
      case "ending":
        // Pressed again while pi says another tool, it starts again; while pi still says Inspect, the key waits.
        // pi's answer, or none, or pi gone, always ends it.
        if (event === "down") return inspect ? "ending" : "asked";
        if (event === "answered") return inspect ? "on" : "off";
        return event === "other" || event === "gone" ? "off" : "ending";
      case "on":
        return event === "other" || event === "gone" ? "off" : "on";
    }
  }
  /** Moves pointing on by what happened. */
  const happen = (/** @type {Parameters<typeof after>[1]} */ event, inspect = toolNow() === "inspect") => (phase = after(phase, event, inspect));
  /** A recorded key, or several recorded as one, is held now, and pointing was begun with it. */
  const held = () => phase === "asked" || phase === "held";
  /** Where the pointer last was, or null before it has moved. */
  let lastAt = null;
  /** Pointing is on, or has been asked for from here and pi has yet to say so. */
  const live = () => phase === "asked" || phase === "held" || phase === "on";
  /** What was last asked of the switch: what is said to pi waits for it, so pi hears them in order. */
  /** @type {Promise<unknown>} */
  let switched = Promise.resolve();
  /** Asks pi for a tool. Gives the tool pi then says is on, or null when pi could not be asked. */
  const turn = (tool) => {
    const asking = switched.then(() => (base ? fetch(`${base}/tool`, { method: "POST", body: JSON.stringify({ tool }) }).then((answer) => (answer.ok ? answer.json() : null)) : null)).then((got) => (got && TOOLS.includes(got.tool) ? got.tool : null)).catch(() => null);
    switched = asking;
    return asking;
  };
  /** The tools, in the order the toolbar has them. */
  const TOOLS = ["point", "inspect", "pencil", "text", "comment"];
  /** The switch on the toolbar has all of them, in this order: each changes what a click on the page does. */
  const SWITCH = TOOLS;
  /** The tool pi says is on. */
  const toolNow = () => (talkman.state ? talkman.state.tool : "point");
  /** The tool to go back to when the key is let go. */
  let before = "point";
  /** What the pointer is over. */
  let aimed = null;
  /** What is locked with a click, in the order it was: the element, its box drawn, and what it was, to find it again. */
  const locks = [];
  const lockOf = (element) => locks.find((lock) => lock.element === element);
  /** The arrow went up from what is under the pointer: what is pointed at is no longer the topmost thing there. */
  let climbed = false;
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
  /** What an element is, as its label says it: its tag, and the component it is in where that is known. */
  const labelOf = (element) => {
    const name = componentName(element);
    return `<${element.tagName.toLowerCase()}>${name ? ` ${name}` : ""}`;
  };
  /** Whether a place is in the margin of what is pointed at, and what is under it there is what that lies in: then it is still pointed at. */
  function inMargin(now, x, y) {
    if (!TINTS || !aimed || !aimed.isConnected || !now || now === aimed || !now.contains(aimed)) return false;
    const rect = aimed.getBoundingClientRect();
    const style = getComputedStyle(aimed);
    const [top, right, bottom, left] = ["Top", "Right", "Bottom", "Left"].map((side) => Math.max(0, parseFloat(style[`margin${side}`]) || 0));
    return x >= rect.left - left && x <= rect.right + right && y >= rect.top - top && y <= rect.bottom + bottom;
  }
  const put = (box, left, top, width, height) => Object.assign(box.style, { display: "block", left: `${left}px`, top: `${top}px`, width: `${Math.max(0, width)}px`, height: `${Math.max(0, height)}px` });
  const size = (value) => parseFloat(value) || 0;

  /** How the space left over along a line is shared out, where it is: these words of the page's own name the space. */
  const SHARED = ["space-between", "space-around", "space-evenly"];
  /**
   * The space between two of the things laid out in a row, a column or a grid that a place is in, or null:
   * where it lies, across or down, how wide it is, and its name. It is a "gap" when it is as wide as the gap
   * set, it has the name of how what is left over is shared out when it is ("space-between"), and any other
   * is "space", such as one thing pushed away from the rest.
   * @param {Element} element
   * @param {CSSStyleDeclaration} style
   * @param {number} x
   * @param {number} y
   */
  function spaceAt(element, style, x, y) {
    const flex = style.display.includes("flex");
    if (!flex && !style.display.includes("grid")) return null;
    const boxes = [];
    for (const child of element.children) {
      if (child === host) continue;
      const box = child.getBoundingClientRect();
      if (!box.width && !box.height) continue;
      const position = getComputedStyle(child).position;
      if (position === "absolute" || position === "fixed") continue;
      // On one of them, it is in no space between them.
      if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) return null;
      boxes.push(box);
    }
    const down = flex && style.flexDirection.startsWith("column");
    // Across first, then down: `at` is the place along that way, and [from, to, start, end] are a box's edges along it and over it.
    for (const across of [true, false]) {
      const at = across ? x : y;
      const over = across ? y : x;
      const edges = boxes.map((box) => (across ? [box.left, box.right, box.top, box.bottom] : [box.top, box.bottom, box.left, box.right]));
      const set = size(across ? style.columnGap : style.rowGap);
      // The two the place lies between are looked for among those beside it. A gap runs on past what is shorter
      // than its row, so failing that they are looked for among all, and then only a gap counts.
      for (const beside of [true, false]) {
        const those = beside ? edges.filter(([, , start, end]) => over >= start && over <= end) : edges;
        const before = Math.max(...those.filter(([, to]) => to <= at).map(([, to]) => to));
        const after = Math.min(...those.filter(([from]) => from >= at).map(([from]) => from));
        const width = after - before;
        if (!(width > 0.5) || !Number.isFinite(width)) continue;
        const gap = set > 0 && Math.abs(width - set) <= 1;
        if (!beside && !gap) continue;
        // It is as long as the things on either side of it.
        const sides = those.filter(([from, to]) => Math.abs(to - before) <= 0.5 || Math.abs(from - after) <= 0.5);
        const start = Math.min(...sides.map((one) => one[2]));
        const end = Math.max(...sides.map((one) => one[3]));
        const shared = across === (flex && down) ? style.alignContent : style.justifyContent;
        return { across, before, start, width, length: end - start, name: gap ? "gap" : SHARED.find((how) => shared.includes(how)) || "space" };
      }
    }
    return null;
  }

  /** Draws a box over each locked thing, and the box, the tints and the label over what the pointer is over; every frame, since the page may scroll or move. */
  function drawPoint() {
    cancelAnimationFrame(pointFrame);
    let lost = false;
    for (const lock of [...locks]) {
      if (lock.element.isConnected) lock.box = lock.element.getBoundingClientRect();
      else {
        const again = lockAgain(lock);
        if (again) lock.element = again;
        else unlock(lock);
        lost = true;
      }
    }
    if (lost) tell();
    if (aimed && !aimed.isConnected) aimed = null;
    for (const box of drawn) box.style.display = "none";
    // What is locked keeps its box with pointing off too: it is still what is pointed at.
    for (const lock of locks) {
      const rect = lock.element.getBoundingClientRect();
      put(lock.mark, rect.left, rect.top, rect.width, rect.height);
      lock.mark.style.setProperty("--r", around(roundingOf(lock.element, rect)));
      lock.mark.dataset.label = `${labelOf(lock.element)} · locked`;
      lock.mark.classList.toggle("low", rect.top < ROOM);
    }
    if (!live()) {
      if (locks.length) pointFrame = requestAnimationFrame(drawPoint);
      return;
    }
    const element = aimed;
    if (!element) {
      if (locks.length) pointFrame = requestAnimationFrame(drawPoint);
      return;
    }
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const sides = ["Top", "Right", "Bottom", "Left"];
    const margin = sides.map((side) => Math.max(0, size(style[`margin${side}`])));
    const padding = sides.map((side) => size(style[`padding${side}`]));
    const border = sides.map((side) => size(style[`border${side}Width`]));
    const rounding = roundingOf(element, rect);
    const radius = (from) => rounding.map((r) => `${Math.max(0, r + from)}px`).join(" ");
    // Which part of it the pointer is on: how far in from each edge, and the edge it is nearest.
    const [x, y] = lastAt || [rect.left + rect.width / 2, rect.top + rect.height / 2];
    const far = [y - rect.top, rect.right - x, rect.bottom - y, x - rect.left];
    const side = far.indexOf(Math.min(...far));
    const part = !TINTS ? "" : far[side] < 0 ? "margin" : border[side] > 0 && far[side] <= border[side] + 1 ? "border" : far[side] <= border[side] + padding[side] ? "padding" : "middle";
    // In its middle, between two of the things laid out in it: the space between them is the measure.
    const space = part === "middle" ? spaceAt(element, style, x, y) : null;
    const zone = space ? (space.name === "gap" ? "gap" : "space") : part;
    /** Tints a band inside these edges, as wide on each side as given, and names it with that side's size, this far in from that edge. One band shows at a time, so its name is what tells them apart. */
    const tint = (out, widths, round, inward, along = 0.5) => {
      put(band, rect.left - out[3], rect.top - out[0], rect.width + out[1] + out[3], rect.height + out[0] + out[2]);
      band.dataset.zone = zone;
      band.style.borderWidth = widths.map((width) => `${width}px`).join(" ");
      band.style.borderRadius = round;
      if (!(widths[side] > 0)) return;
      num.textContent = `${zone} ${Math.round(widths[side])}`;
      num.style.display = "block";
      num.style.left = `${side === 1 ? rect.right - inward : side === 3 ? rect.left + inward : rect.left + rect.width / 2}px`;
      num.style.top = `${side === 0 ? rect.top + inward : side === 2 ? rect.bottom - inward : rect.top + rect.height * along}px`;
    };
    if (zone === "margin") tint(margin, margin, radius(margin[0]), -margin[side] / 2);
    if (zone === "border") tint([0, 0, 0, 0], border, radius(0), border[side] / 2, 0.3);
    else {
      put(pointBox, rect.left, rect.top, rect.width, rect.height);
      pointBox.style.borderRadius = radius(0);
    }
    if (zone === "padding") tint(border.map((width) => -width), padding, radius(-border[0]), border[side] + padding[side] / 2);
    if (space) {
      const [left, top, width, height] = space.across ? [space.before, space.start, space.width, space.length] : [space.start, space.before, space.length, space.width];
      put(band, left, top, width, height);
      band.dataset.zone = zone;
      band.style.borderWidth = space.across ? `0 0 0 ${width}px` : `${height}px 0 0`;
      band.style.borderRadius = "0";
      num.textContent = `${space.name} ${Math.round(space.width)}`;
      num.style.display = "block";
      // Its name is in the middle of it, or of as much of it as is on the screen.
      const within = (from, length, most) => (Math.max(from, 0) + Math.min(from + length, most)) / 2;
      num.style.left = `${within(left, width, innerWidth)}px`;
      num.style.top = `${within(top, height, innerHeight)}px`;
    }
    if (zone === "middle") {
      put(wide, rect.left, rect.bottom + 24, rect.width, 1);
      wide.lastElementChild.textContent = String(Math.round(rect.width));
      put(tall, rect.right + 24, rect.top, 1, rect.height);
      tall.lastElementChild.textContent = String(Math.round(rect.height));
    }
    // Near a corner: a line curved as that corner is, a little outside it, and how round it is.
    const near = Math.min(CORNER, rect.width / 4, rect.height / 4);
    const top = far[0] <= far[2];
    const left = far[3] <= far[1];
    const r = rounding[top ? (left ? 0 : 1) : left ? 3 : 2];
    if (TINTS && r > 0 && Math.min(far[0], far[2]) < near && Math.min(far[1], far[3]) < near) {
      arc.style.display = "block";
      Object.assign(arc.style, { left: `${left ? rect.left - 4 : rect.right + 4}px`, top: `${top ? rect.top - 4 : rect.bottom + 4}px`, width: "1px", height: "1px", transform: `scale(${left ? 1 : -1}, ${top ? 1 : -1})`, transformOrigin: "0 0" });
      arc.firstElementChild.setAttribute("d", `M0 ${r + 10} V${r + 4} A${r + 4} ${r + 4} 0 0 1 ${r + 4} 0 H${r + 10}`);
      radiusNum.textContent = String(r);
      radiusNum.style.display = "block";
      radiusNum.style.left = `${left ? rect.left - 8 - radiusNum.offsetWidth : rect.right + 8}px`;
      radiusNum.style.top = `${top ? rect.top - 8 : rect.bottom - 8}px`;
    }
    pointBox.classList.toggle("held", Boolean(lockOf(element)));
    label.textContent = labelOf(element);
    label.style.display = "block";
    label.style.left = `${Math.max(4, Math.min(rect.left, innerWidth - label.offsetWidth - 4))}px`;
    // The label is above, clear of the margin when the top of that is what shows; with no room above, below.
    const above = rect.top - 24 - (zone === "margin" && side === 0 ? margin[0] : 0);
    label.style.top = `${above >= 0 ? above : Math.min(rect.bottom + 4, innerHeight - 22)}px`;
    pointFrame = requestAnimationFrame(drawPoint);
  }
  // An edit may have the page draw anew what it had, as another element that looks the same. What was locked
  // is then looked for again: the same kind of element with the same words, and of several, the nearest.
  const wordsOf = (element) => (element.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
  function lockAgain(lock) {
    const far = (element) => {
      const box = element.getBoundingClientRect();
      return Math.abs(box.left - lock.box.left) + Math.abs(box.top - lock.box.top);
    };
    const alike = [...document.querySelectorAll(lock.tag)].filter((element) => !host.contains(element) && !lockOf(element) && wordsOf(element) === lock.text);
    return alike.sort((a, b) => far(a) - far(b))[0] || null;
  }
  function unlock(lock) {
    lock.mark.remove();
    locks.splice(locks.indexOf(lock), 1);
  }
  /** Locks an element, or lets it go when it is locked. */
  function toggle(element) {
    if (!element) return;
    const lock = lockOf(element);
    if (lock) unlock(lock);
    else {
      const mark = document.createElement("div");
      mark.className = "lock";
      root.appendChild(mark);
      // Locked while the key is held, it goes when the key is let go; locked with the tool chosen, it is kept.
      locks.push({ held: held(), element, mark, tag: element.tagName.toLowerCase(), text: wordsOf(element), box: element.getBoundingClientRect() });
    }
    drawPoint();
    tell();
  }
  /** Nothing is locked and nothing is under the pointer any more. */
  function clear() {
    for (const lock of [...locks]) unlock(lock);
    aimed = null;
    climbed = false;
    descent.length = 0;
    lastSaid = "";
    clearTimeout(resting);
  }

  // A file that a change is being drawn into a piece at a time holds code the model has not finished. pi
  // takes the file to hold what it truly does until the edit is made, and so does the model: a line read
  // off the page meanwhile is a line of neither. So of what is written in that file only the file is said,
  // and its line again once the edit is made or the pieces are taken back.
  /** The file a change is being drawn into a piece at a time, as pi tells of it, or null when none is. */
  const drawnInto = () => (drawing() ? { file: talkman.state.file, ...talkman.state.at } : null);

  /** What is pointed at, as it is said to pi: what it is, its words, and where it is written when that is known. */
  async function recordOf(element) {
    const tag = element.tagName.toLowerCase();
    const record = { tag };
    const text = wordsOf(element);
    if (text) record.text = text;
    const name = componentName(element);
    if (name) record.component = name;
    // Where it is written takes a moment to find: a piece may come, or the last one go, meanwhile.
    const drawn = drawnInto();
    const source = await talkman.sourceOf(element).catch(() => null);
    if (source && source.filePath) {
      record.file = source.filePath;
      const ahead = [drawn, drawnInto()].some((into) => into && sameFile(source.filePath, into));
      if (source.lineNumber && !ahead) {
        record.line = source.lineNumber;
        // Others drawn from the same line, the items of a list: which of them this is.
        const same = [];
        await Promise.all([...document.querySelectorAll(tag)].slice(0, MOST_ELEMENTS).map(async (other) => {
          const theirs = other === element ? source : await talkman.sourceOf(other).catch(() => null);
          if (theirs && theirs.filePath === source.filePath && theirs.lineNumber === source.lineNumber) same.push(other);
        }));
        if (same.length > 1) {
          same.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
          record.nth = same.indexOf(element) + 1;
          record.of = same.length;
        }
      }
    }
    // What else whatever brought this script in knows of it.
    try {
      Object.assign(record, talkman.extra?.(element) ?? {});
    } catch {}
    const rect = element.getBoundingClientRect();
    record.box = [rect.left, rect.top, rect.width, rect.height].map(Math.round);
    return record;
  }
  /** Says to pi what is now pointed at, if that is not what was last said: all that is locked, then what the pointer is over. */
  async function tell() {
    clearTimeout(resting);
    const mine = ++tellings;
    const over = live() && HOVER_COUNTS && aimed && aimed.isConnected && !lockOf(aimed) ? aimed : null;
    const elements = locks.map((lock) => lock.element).filter((element) => element.isConnected);
    // With pointing off, what is said is what is kept locked.
    const kept = !live();
    const all = await Promise.all([...elements, ...(over ? [over] : [])].map(recordOf));
    if (over) all.at(-1).hover = true;
    const record = { ...(all.length ? { all } : { none: true }), ...(kept ? { kept: true } : {}) };
    const saying = JSON.stringify(record);
    await switched;
    if (mine !== tellings || saying === lastSaid) return;
    // With pointing off and nothing kept there is nothing to say, unless something kept was said before.
    if (!live() && !locks.length && !/"all"/.test(lastSaid)) return;
    lastSaid = saying;
    talkman.say("pointed", record);
  }
  const tellSoon = (ms = REST) => {
    clearTimeout(resting);
    resting = setTimeout(tell, ms);
  };

  // While pointing is on, the page is watched: an edit may move what is pointed at to another line, or take it away.
  const pointWatcher = new MutationObserver(() => {
    if (locks.length || aimed) tellSoon(250);
  });
  // When a change is no longer being drawn a piece at a time, the lines left out meanwhile are said. The page
  // may not change again to prompt it: the last piece is often the whole change already.
  let wasDrawn = false;
  talkman.follow(() => {
    const now = drawing();
    if (wasDrawn && !now && (locks.length || aimed)) tellSoon(250);
    wasDrawn = now;
  });
  /** Whether pi last said Inspect is on. */
  let inspected = false;
  talkman.follow((state) => {
    const on = Boolean(state && state.tool === "inspect");
    // With pi gone, a key let go is not waited on.
    if (!state) happen("gone", false);
    if (on === inspected) return;
    inspected = on;
    // Switched off, from anywhere, nothing is pointed at. Switched on from elsewhere, it starts afresh.
    happen(on ? "inspect" : "other", on);
    // Switched off or on, from anywhere, nothing is under the pointer any more. What is locked is kept.
    if (!held()) {
      aimed = null;
      climbed = false;
      descent.length = 0;
    }
    if (on || locks.length) pointWatcher.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    else pointWatcher.disconnect();
    drawPoint();
    // pi forgets what was pointed at when the tool changes: it is told again of what is kept.
    if (locks.length) {
      lastSaid = "";
      tell();
    }
  });

  /** Whether something that happened was in this script's own layer. */
  const mine = (event) => event.target === host;
  addEventListener("pointermove", (event) => {
    lastAt = [event.clientX, event.clientY];
    if (!live()) return;
    const now = under(event.clientX, event.clientY);
    // Gone up to with the arrow, it stays pointed at while the pointer is inside it.
    if (now === aimed || (climbed && aimed && now && aimed.contains(now)) || inMargin(now, event.clientX, event.clientY)) return;
    aimed = now;
    climbed = false;
    descent.length = 0;
    drawPoint();
    if (HOVER_COUNTS) tellSoon();
  }, true);
  // While pointing is on, a click locks or lets go and does nothing else: it does not reach the app.
  for (const kind of /** @type {const} */ (["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu"])) {
    addEventListener(kind, (/** @type {MouseEvent} */ event) => {
      if (mine(event) || !live()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (kind !== "click") return;
      const now = under(event.clientX, event.clientY);
      if (!(climbed && aimed && now && aimed.contains(now)) && !inMargin(now, event.clientX, event.clientY)) {
        aimed = now;
        climbed = false;
        descent.length = 0;
      }
      toggle(aimed);
    }, true);
  }
  /** The elements gone up from with the arrow, so that going down returns by the same way. */
  const descent = [];

  // The keys held to point. Each is one key or several held together, known by their places on the keyboard:
  // held with Option, a Mac types another letter for a key, but its place is the same.
  let keys = [["AltLeft"]];
  /** The keys that are down now. */
  const down = new Set();
  async function askKeys() {
    try {
      const got = await (await fetch(`${base}/keys`)).json();
      if (Array.isArray(got.keys) && got.keys.length) keys = got.keys;
    } catch {
      // pi is not there: the keys stay as they are.
    }
  }
  /** Whether the keys now down are exactly one of those recorded. */
  const matched = () => keys.some((one) => one.length === down.size && one.every((key) => down.has(key)));
  /** The key is down: the tool is Inspect, and pointing begins afresh, on what is under the pointer. */
  function begin() {
    before = toolNow();
    happen("down");
    climbed = false;
    descent.length = 0;
    aimed = lastAt ? under(...lastAt) : null;
    turn("inspect");
    flash();
    drawPoint();
    if (HOVER_COUNTS) tellSoon();
  }
  /** The key is let go: the tool is the one before, and nothing locked while it was held stays. */
  function stop() {
    happen("up");
    // What was locked while the key was held goes; what was kept before it stays.
    for (const lock of locks.filter((lock) => lock.held)) unlock(lock);
    aimed = null;
    climbed = false;
    descent.length = 0;
    tellings += 1;
    // pi's answer ends it, whatever the tool now is, and so does no answer. An answer to a key let go before is no answer to this one.
    const letGo = ++lettings;
    turn(before).then((tool) => {
      if (letGo !== lettings || phase !== "ending") return;
      happen("answered", (tool ?? toolNow()) === "inspect");
      drawPoint();
    });
    flash();
    drawPoint();
  }
  /** Counts each letting go of the key. */
  let lettings = 0;
  /** Inspect is chosen while the key is held: it stays on when the key is let go, with what is kept. */
  function stay() {
    happen("stay");
    for (const lock of locks) lock.held = false;
    flash();
  }

  // The shortcuts. Each is a key by itself, known by the key's place on the keyboard. They are Talkman's only
  // while pi is there, and never while something of the page's is typed into: there every key is the field's.
  // Undo and redo are the keys they are everywhere.
  const SHORTCUTS = { KeyV: "point", KeyI: "inspect", KeyD: "pencil", KeyT: "text", KeyC: "comment", Period: "more", KeyM: "voice", KeyH: "computer", KeyL: "panel" };
  /** Whether a key was pressed in something of the page's that is typed into. */
  function typing(event) {
    const at = event.composedPath()[0];
    return at instanceof HTMLElement && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName));
  }
  /**
   * DialKit's panel and its "All versions" grid, known by DialKit's own classes (it uses them itself to tell
   * its own elements from the page's). What is done in them is DialKit's: its keys, and Option held over a
   * slider, which is DialKit's fine drag.
   */
  const DIALKIT = ".dialkit-root, .dialkit-version-overlay";
  const inDialKit = (event) => event.composedPath().some((at) => at instanceof Element && at.matches(DIALKIT));
  /** Whether the pointer is over DialKit, where it was last seen. */
  function overDialKit() {
    const at = lastAt && document.elementFromPoint(lastAt[0], lastAt[1]);
    return Boolean(at && at.closest(DIALKIT));
  }
  /** DialKit's grid of versions is open: it listens for Escape on the window, after this layer does, and closes on it. */
  const gridOpen = () => Boolean(document.querySelector(".dialkit-version-overlay:not([data-closing])"));
  /** What a key pressed asks for, or null when it is no shortcut. */
  function shortcutOf(event) {
    if (!talkman.state) return null;
    const command = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (command && !event.altKey && event.code === "KeyZ" && !typing(event)) return event.shiftKey ? "redo" : "undo";
    // A key with another held is something else, the page's or the browser's. But the key held to inspect
    // may itself be Option, and a shortcut pressed while it is held is still a shortcut.
    if (event.metaKey || event.ctrlKey || event.shiftKey || (event.altKey && !held() && !matched()) || typing(event)) return null;
    if (event.code === "Escape") {
      // Escape first rubs out the ink or lets go of what is kept, which is done where the key is taken; then
      // it closes the status panel; and only with none of those does it end Talkman.
      if (inked() || locks.length) return null;
      return menuOpen ? "shut" : panelOpen ? "panel" : "end";
    }
    return SHORTCUTS[event.code] || null;
  }
  /** Does what a shortcut asks. A tool the key held has already gone to is not asked for again. */
  function act(name, turned) {
    const state = talkman.state;
    // Escape stops what pi is doing while it works, as it does in pi; while pi waits it pauses Talkman.
    if (name === "end") return void talkman.say(state && state.working ? "stop" : "end");
    if (TOOLS.includes(name)) {
      if (!turned) turn(name);
      return flash();
    }
    // Whether the status panel is open is the page's own: pi is not asked.
    if (name === "panel") return openPanel(!panelOpen);
    // So are the panels over More and the microphone's arrow, and whether Comment is on.
    if (name === "shut") return openMenu(null);
    if (name === "more") return openMenu(menuOpen === "more" ? null : "more");
    // A pi with no hearing has no microphone to switch, and no computer to hear.
    if (name === "voice" && state.hearing === "none") return;
    if (name === "computer" && (state.hearing === "none" || !state.computer)) return;
    // Where the app cannot have dials there is nothing to switch.
    if (name === "dials" && state.dials === "none") return;
    // With ink to send, undo takes back the last stroke: pi made no change to take back for it.
    if (name === "undo" && inked()) return unstroke();
    if (name === "redo" && unstroked()) return restroke();
    talkman.say(name);
  }
  /** A key that says it is held when it is not, since its letting go was not seen, is taken as let go. */
  function settle(event) {
    for (const [flag, name] of [["altKey", "Alt"], ["ctrlKey", "Control"], ["shiftKey", "Shift"], ["metaKey", "Meta"]]) {
      if (!event[flag]) for (const side of ["Left", "Right"]) down.delete(name + side);
    }
  }
  addEventListener("keydown", (event) => {
    if (recording) return recordDown(event);
    // Put away, Talkman takes no key: every one is the app's.
    if (talkman.state && talkman.state.resting) return;
    settle(event);
    // Escape with DialKit's grid open closes the grid. Inside DialKit's panel every key is DialKit's, but undo
    // and redo, which are Talkman's everywhere but in a field.
    const undoing = event.code === "KeyZ" && (event.metaKey || event.ctrlKey);
    if ((event.code === "Escape" && gridOpen()) || (inDialKit(event) && !undoing)) return;
    const short = shortcutOf(event);
    // With the pencil on and ink on the page, Enter sends it and Escape rubs it out. In a field they are the field's.
    if (!short && inked() && !typing(event) && !event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && (event.key === "Enter" || event.key === "Escape")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      return void (event.key === "Enter" ? sendInk() : wipe());
    }
    // With pointing off, Escape lets go of what is kept locked.
    if (!short && !live() && locks.length && event.key === "Escape" && !typing(event) && !event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      event.preventDefault();
      event.stopImmediatePropagation();
      for (const lock of [...locks]) unlock(lock);
      drawPoint();
      return void tell();
    }
    // While pointing, these three steer it, and are no part of the keys held.
    if (!short && live() && !typing(event) && ["Escape", "ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "Escape") {
        // Escape lets go of all that is locked.
        for (const lock of [...locks]) unlock(lock);
        drawPoint();
        return void tell();
      }
      if (!aimed) return;
      // The arrows are for when what is wanted is what the element lies in, or back inside it.
      const next = event.key === "ArrowUp" ? (aimed.parentElement && aimed.parentElement !== document.documentElement ? aimed.parentElement : aimed) : descent.pop() || aimed;
      if (next === aimed) return;
      if (event.key === "ArrowUp") descent.push(aimed);
      aimed = next;
      climbed = descent.length > 0;
      drawPoint();
      return void tell();
    }
    if (!event.repeat) down.add(event.code);
    // With no pi for this page's app there is nothing to point for, and the keys are the page's own.
    const match = Boolean(talkman.state) && matched();
    /** The key held has already gone to the tool a shortcut asks for. */
    let turned = false;
    // With Inspect chosen and no key held, the key changes nothing.
    // The keys held to point, pressed over DialKit, are DialKit's: Option there is its fine drag.
    if (match && !held() && overDialKit()) return;
    if (match && !held() && !event.repeat && after(phase, "down", toolNow() === "inspect") === "asked") begin();
    // Another key pressed with it means something else was meant: nothing is pointed at. Unless it is the
    // key for Inspect, which then stays; and the key for another tool is the tool to go back to.
    else if (!match && held()) {
      turned = TOOLS.includes(short);
      if (short === "inspect") stay();
      else {
        if (turned) before = short;
        stop();
      }
    }
    if (match || short) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    if (short && !event.repeat) act(short, turned);
  }, true);
  addEventListener("keyup", (event) => {
    if (recording) return recordUp(event);
    down.delete(event.code);
    // A Mac does not say when a key held with Command is let go: when Command is, all are taken as let go.
    if (event.key === "Meta") down.clear();
    if (held() && !matched()) stop();
  }, true);
  // Keys let go while the page is not looked at are not seen: all are taken as let go.
  addEventListener("blur", () => {
    down.clear();
    pressed.clear();
    chord.length = 0;
    if (held()) stop();
  });

  // The recorder: the keys there are, each to be taken out; a place that shows what is being pressed, which
  // is added when it is let go; and saving, which gives them to pi to keep. Nothing is kept until it is saved.
  const panel = /** @type {HTMLElement} */ (root.querySelector(".recorder"));
  const listed = /** @type {HTMLElement} */ (panel.querySelector(".keys"));
  const pressing = /** @type {HTMLElement} */ (panel.querySelector(".pressing"));
  const saveButton = /** @type {HTMLButtonElement} */ (panel.querySelector(".save"));
  let recording = false;
  /** The keys as they will be saved. */
  let draft = [];
  /** The keys down now, and all that were down together since none were. */
  const pressed = new Set();
  const chord = [];
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || "");
  const NAMES = { Alt: mac ? "Option" : "Alt", Control: "Ctrl", Shift: "Shift", Meta: mac ? "Command" : "Meta" };
  /** A key as it is shown: by its name on the keyboard. */
  function nameOf(code) {
    const sided = /^(Alt|Control|Shift|Meta)(Left|Right)$/.exec(code);
    if (sided) return `${sided[2]} ${NAMES[sided[1]]}`;
    const plain = /^(?:Key|Digit)(.)$/.exec(code);
    if (plain) return plain[1];
    return code.replace(/^Arrow/, "").replace(/^Numpad/, "Numpad ");
  }
  const shown = (one) => one.map(nameOf).join(" + ");
  const sameKeys = (a, b) => a.length === b.length && a.every((key) => b.includes(key));
  function drawRecorder() {
    panel.classList.toggle("open", recording);
    listed.textContent = "";
    draft.forEach((one, index) => {
      const key = document.createElement("span");
      key.className = "key";
      key.append(shown(one));
      const out = document.createElement("button");
      out.textContent = "×";
      out.setAttribute("aria-label", `Remove ${shown(one)}`);
      out.addEventListener("click", () => {
        draft.splice(index, 1);
        drawRecorder();
      });
      key.append(out);
      listed.append(key);
    });
    pressing.textContent = chord.length ? shown(chord) : "Press a key, or several together, to add it";
    pressing.classList.toggle("down", chord.length > 0);
    saveButton.disabled = draft.length === 0;
  }
  const closeRecorder = () => fetch(`${base}/record`, { method: "POST", body: JSON.stringify({ on: false }) }).catch(() => {});
  async function saveKeys() {
    if (!draft.length) return;
    const saving = draft.map((one) => [...one]);
    const kept = await fetch(`${base}/keys`, { method: "POST", body: JSON.stringify({ keys: saving }) }).then((response) => response.ok, () => false);
    if (kept) keys = saving;
    closeRecorder();
  }
  saveButton.addEventListener("click", saveKeys);
  panel.querySelector(".cancel").addEventListener("click", closeRecorder);
  function recordDown(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.repeat) return;
    // By themselves these two close the recorder: saving, and giving up.
    if (!pressed.size && event.code === "Enter") return void saveKeys();
    if (!pressed.size && event.code === "Escape") return void closeRecorder();
    pressed.add(event.code);
    if (!chord.includes(event.code)) chord.push(event.code);
    drawRecorder();
  }
  function recordUp(event) {
    event.preventDefault();
    event.stopImmediatePropagation();
    pressed.delete(event.code);
    if (pressed.size || !chord.length) return;
    const added = chord.splice(0);
    if (!draft.some((one) => sameKeys(one, added))) draft.push(added);
    drawRecorder();
  }
  /** What pi last said of the keys having been saved, and whether pi was there. */
  let keysSaved;
  let there = false;
  talkman.follow((state) => {
    // Keys saved from another page, and pi come back, perhaps with other keys.
    if (state && (!there || state.keysSaved !== keysSaved)) askKeys();
    there = Boolean(state);
    keysSaved = state ? state.keysSaved : keysSaved;
    const on = Boolean(state && state.recording);
    if (on === recording) return;
    recording = on;
    pressed.clear();
    chord.length = 0;
    down.clear();
    if (held()) stop();
    if (!on) return drawRecorder();
    // It opens on the keys as pi has them.
    askKeys().then(() => {
      draft = keys.map((one) => [...one]);
      drawRecorder();
    });
  });

  // The toolbar: at the bottom of the page, in the middle, there while pi is and shown only while the pointer
  // is near the bottom, so that it is never over what is being looked at; and while the status panel is open,
  // and for a moment when a key changes the tool. Its light says whether pi is working, resting on it says
  // what changed last, and a click on it opens the status panel. Its tools switch pointing, switch the listening, switch
  // whether what the computer plays is heard too, take the last change back or put it back, and leave the mode. Each shows only what pi says is so: a click asks pi, and nothing here changes until pi answers.
  /** How near the bottom edge of the page the pointer must be for the toolbar to show, in pixels. */
  const NEAR = 72;
  const bar = /** @type {HTMLElement} */ (root.querySelector(".toolbar"));
  const light = /** @type {HTMLElement} */ (bar.querySelector(".light"));
  const tip = /** @type {HTMLElement} */ (bar.querySelector(".tip"));
  const toolOf = (name) => /** @type {HTMLElement} */ (bar.querySelector(`[data-tool="${name}"]`));
  /** The pointer is near the bottom of the page. */
  let near = false;
  /** How long the toolbar shows after a key changed the tool, in milliseconds: long enough to see which is on. */
  const FLASH = 1500;
  let flashing = 0;
  // When it shows: with the pointer near the bottom, unless the pointer is held down from somewhere else on
  // the page, which is drawing or dragging and not reaching for a tool; for a moment when there is something
  // to see (below); and for as long as something of its own is open. No tool keeps it up: it is not in the
  // way of what is drawn, written or commented.
  let heldDown = false;
  // Where it rests is the page's own, kept for the app: the middle of a side, or a corner.
  const PLACES = ["b", "t", "l", "r", "bl", "br", "tl", "tr"];
  // Talkman was called Pablo once, and a page kept its choices under that name: they are carried over, once.
  try {
    for (const what of ["place", "unpinned", "theme", "shade"]) {
      const before = localStorage.getItem(`__pablo_${what}`);
      if (before !== null && localStorage.getItem(`__talkman_${what}`) === null) localStorage.setItem(`__talkman_${what}`, before);
    }
  } catch {
    // A page that may keep nothing has nothing to carry over.
  }
  const PLACE_KEPT = "__talkman_place";
  // Until it is moved it rests at the bottom in the middle; on a site at the top, as a site's own bars and buttons are more often at the bottom.
  let spot = forSites ? "t" : "b";
  try {
    const kept = localStorage.getItem(PLACE_KEPT);
    if (PLACES.includes(kept)) spot = kept;
  } catch {
    // A page that may keep nothing: it rests where it does at first.
  }
  bar.dataset.place = spot;
  const cornered = () => spot.length === 2;
  /** The pointer is on the toolbar, which opens it out in a corner. It folds a moment after the pointer leaves. */
  let onBar = false;
  let foldSoon = 0;
  let dragged = false;
  /** One button: put away, or at rest in a corner with nothing of it in use. */
  const folded = () => Boolean(talkman.state && talkman.state.resting) || (cornered() && !onBar && !dragged && !panelOpen && menuOpen === null);
  function unfold() {
    clearTimeout(foldSoon);
    onBar = true;
    showBar();
  }
  bar.addEventListener("pointerenter", unfold);
  // Folded under a pointer that never left, as when it is let go of in a corner, it opens when the pointer next moves on it.
  bar.addEventListener("pointermove", () => {
    if (!onBar && !dragged) unfold();
  });
  bar.addEventListener("pointerleave", () => {
    clearTimeout(foldSoon);
    foldSoon = setTimeout(() => {
      onBar = false;
      showBar();
    }, 350);
  });
  const showBar = () => {
    const fold = folded();
    bar.classList.toggle("folded", fold);
    const state = talkman.state;
    const stops = Boolean(state && state.working && !state.resting);
    bar.classList.toggle("away", forSites && Boolean(state && state.resting));
    toolOf("end").classList.toggle("stops", stops);
    toolOf("end").setAttribute("aria-label", state && state.resting ? "Start Talkman" : fold ? "Talkman" : stops ? "Stop" : "Pause");
    const endHint = toolOf("end").parentElement.querySelector(".hint");
    if (endHint) endHint.firstChild.textContent = state && state.resting ? "Start Talkman" : stops ? "Stop" : "Pause";
    // Folded it is always there, to be found. Open, it shows near its side, for a moment when there is something to see, and while something of its own is open.
    bar.classList.toggle("near", fold || cornered() || dragged || (near && !heldDown) || flashing !== 0 || panelOpen || menuOpen !== null);
  };
  // Dragged by its dots, it follows the pointer, and let go it rests at the nearest of its places.
  const barDots = /** @type {HTMLElement} */ (bar.querySelector(".handle"));
  /** The spot nearest a point: the page in thirds each way, and in the very middle the nearest side. */
  function placeAt(x, y) {
    const across = x < innerWidth / 3 ? "l" : x > (innerWidth * 2) / 3 ? "r" : "";
    const down = y < innerHeight / 3 ? "t" : y > (innerHeight * 2) / 3 ? "b" : "";
    if (across || down) return down + across;
    /** @type {[string, number][]} */
    const sides = [["l", x / innerWidth], ["r", 1 - x / innerWidth], ["t", y / innerHeight], ["b", 1 - y / innerHeight]];
    return sides.sort((one, other) => one[1] - other[1])[0][0];
  }
  barDots.addEventListener("pointerdown", (/** @type {PointerEvent} */ event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const box = bar.getBoundingClientRect();
    const grip = [event.clientX - box.left, event.clientY - box.top];
    const move = (next) => {
      bar.style.setProperty("--drag-x", `${next.clientX - grip[0]}px`);
      bar.style.setProperty("--drag-y", `${next.clientY - grip[1]}px`);
    };
    dragged = true;
    openMenu(null);
    move(event);
    bar.classList.add("dragging");
    barDots.setPointerCapture(event.pointerId);
    const done = (last) => {
      barDots.removeEventListener("pointermove", move);
      barDots.removeEventListener("pointerup", done);
      barDots.removeEventListener("pointercancel", done);
      dragged = false;
      bar.classList.remove("dragging");
      spot = placeAt(last.clientX, last.clientY);
      bar.dataset.place = spot;
      try {
        localStorage.setItem(PLACE_KEPT, spot);
      } catch {
        // Not kept.
      }
      // Let go in a corner it folds, though the pointer is still where it was.
      onBar = false;
      near = nearNow(last);
      showBar();
    };
    barDots.addEventListener("pointermove", move);
    barDots.addEventListener("pointerup", done);
    barDots.addEventListener("pointercancel", done);
    showBar();
  });
  /** The pointer is near the side the toolbar rests at. */
  const nearNow = (event) => (spot === "t" ? event.clientY : spot === "l" ? event.clientX : spot === "r" ? innerWidth - event.clientX : innerHeight - event.clientY) <= NEAR;
  addEventListener("pointerdown", (event) => {
    if (event.composedPath().includes(bar)) return;
    heldDown = true;
    showBar();
  }, true);
  for (const kind of ["pointerup", "pointercancel"]) {
    addEventListener(kind, () => {
      heldDown = false;
      showBar();
    }, true);
  }
  /** Shows the toolbar for a moment, wherever the pointer is. */
  function flash(ms = FLASH) {
    clearTimeout(flashing);
    flashing = setTimeout(() => {
      flashing = 0;
      showBar();
    }, ms);
    showBar();
  }
  // The ring round the light: how much of the model's limit is used, when pi has been told. Not there until then.
  const ring = /** @type {HTMLElement} */ (bar.querySelector(".status .ring"));
  /** From this share used and up, little is left, and the ring is red. */
  const LITTLE_LEFT = 0.9;
  talkman.follow((state) => {
    const used = state && typeof state.usage === "number" ? Math.min(1, Math.max(0, state.usage)) : null;
    ring.toggleAttribute("hidden", used === null);
    if (used === null) return;
    const hundredths = Math.round(used * 100);
    ring.querySelector(".used").setAttribute("stroke-dasharray", `${hundredths} 100`);
    ring.dataset.left = used >= LITTLE_LEFT ? "little" : "enough";
    ring.setAttribute("aria-label", `${hundredths}% of the limit used`);
  });
  // It shows by itself, for a moment, when there is something to see: pi is found, pi starts on something,
  // and, for a little longer, pi is done, when the light says what came of it.
  let barThere = false;
  let barWorking = false;
  talkman.follow((state) => {
    const there = Boolean(state);
    const working = Boolean(state && state.working);
    if (there && !barThere) flash(2000);
    else if (there && working && !barWorking) flash();
    else if (there && !working && barWorking) flash(2500);
    barThere = there;
    barWorking = working;
  });
  // Each tool has a tip above it: its name and its keys.
  const COMMAND = mac ? "⌘" : "Ctrl+";
  const SHIFT = mac ? "⇧" : "Shift+";
  const HINTS = { point: ["Point", "V"], inspect: ["Inspect", "I"], pencil: ["Draw", "D"], text: ["Text", "T"], comment: ["Comment", "C"], more: ["More", "."], voice: ["Microphone", "M"],
    undo: ["Undo", `${COMMAND}Z`], redo: ["Redo", `${SHIFT}${COMMAND}Z`], end: ["Pause", "Esc"] };
  for (const [name, [words, keys]] of Object.entries(HINTS)) {
    // Undo and redo have no button on the toolbar: they are in the More panel, and have their keys.
    if (!toolOf(name)) continue;
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.setAttribute("role", "tooltip");
    const key = document.createElement("kbd");
    key.textContent = keys;
    hint.append(words, key);
    toolOf(name).before(hint);
  }
  addEventListener("pointermove", (event) => {
    const now = nearNow(event);
    if (now === near) return;
    near = now;
    showBar();
  }, true);
  // Gone from the page altogether, the pointer is near nothing.
  addEventListener("pointerout", (event) => {
    if (event.relatedTarget) return;
    near = false;
    showBar();
  }, true);
  /** How long the light is green once pi is done, in milliseconds. */
  const DONE_SHOWS = 2500;
  let lightDone = 0;
  let lightWorked = false;
  talkman.follow((state) => {
    bar.classList.toggle("there", Boolean(state));
    if (!state) return;
    // Grey while pi is ready; blue while a voice is heard; amber while pi works; and green for a moment when it is done.
    if (lightWorked && !state.working && state.line) {
      clearTimeout(lightDone);
      lightDone = setTimeout(() => {
        lightDone = 0;
        if (light.dataset.state === "done") light.dataset.state = "idle";
      }, DONE_SHOWS);
    }
    if (state.working) {
      clearTimeout(lightDone);
      lightDone = 0;
    }
    lightWorked = Boolean(state.working);
    light.dataset.state = state.speaking ? "hearing" : state.working ? "working" : lightDone ? "done" : "idle";
    tip.textContent = state.speaking ? "Hearing you" : state.working ? "Working" : state.line || "Talkman";
    toolOf("status").setAttribute("aria-label", `Talkman: ${tip.textContent}`);
    drawTools();
    drawDials(state);
    showBar();
    // A pi with no hearing has no microphone to switch, and no arrow beside it.
    toolOf("voice").parentElement.hidden = toolOf("voicemenu").parentElement.hidden = state.hearing === "none";
    if (state.hearing === "none" && menuOpen === "voice") openMenu(null);
    // Filled and blue while pi listens; a plain outline while it does not. With it off the computer is not heard either.
    toolOf("voice").setAttribute("aria-pressed", String(state.hearing === "off"));
    toolOf("voice").setAttribute("aria-label", state.hearing === "off" ? "Unmute" : "Mute");
    drawVoiceMenu(state);
    /** @type {HTMLButtonElement} */ (moreMenu.querySelector('[data-item="redo"]')).disabled = !state.redo && !unstroked();
    // Reset is pi's alone: the ink on the page is not a change to the files, and stays.
    /** @type {HTMLButtonElement} */ (moreMenu.querySelector('[data-item="reset"]')).disabled = !state.reset;
  });
  /** The switch and Text, as the tool now is and as they are pinned. */
  function drawTools() {
    // The switch: the one tool that is on, and the pill behind it.
    for (const name of SWITCH) toolOf(name).setAttribute("aria-checked", String(name === toolNow()));
    // A tool on shows in its place while it is on, pinned or not, and Point as any other: one tool is always on,
    // so the toolbar always shows at least that one.
    const shown = SWITCH.filter((name) => !unpinned.has(name) || name === toolNow());
    for (const name of PINNABLE) toolOf(name).parentElement.hidden = !shown.includes(name);
    /** @type {HTMLElement} */ (bar.querySelector(".tools")).hidden = shown.length === 0;
    bar.querySelector(".tools").classList.toggle("one", shown.length === 1);
    for (const item of /** @type {NodeListOf<HTMLElement>} */ (moreMenu.querySelectorAll(".row:not(.theme) > [data-item]"))) {
      item.setAttribute("aria-checked", String(item.dataset.item === toolNow()));
      item.parentElement.classList.toggle("on", item.dataset.item === toolNow());
    }
    for (const pin of /** @type {NodeListOf<HTMLElement>} */ (moreMenu.querySelectorAll("[data-pin]"))) {
      const on = !unpinned.has(pin.dataset.pin);
      pin.setAttribute("aria-pressed", String(on));
      pin.setAttribute("aria-label", `${on ? "Unpin" : "Pin"} ${HINTS[pin.dataset.pin][0]}`);
    }
  }
  // The tools that may be taken off the toolbar. Which are off is the page's own, kept for the app: pi is not asked.
  const PINNABLE = ["point", "inspect", "pencil", "text", "comment"];
  const PINS_KEPT = "__talkman_unpinned";
  // Off the toolbar until pinned, on a page that has kept nothing: all but Point. They are in the More panel.
  const UNPINNED_AT_FIRST = ["inspect", "pencil", "text", "comment"];
  const unpinned = new Set(UNPINNED_AT_FIRST);
  try {
    const kept = localStorage.getItem(PINS_KEPT);
    if (kept !== null) {
      const names = JSON.parse(kept);
      unpinned.clear();
      for (const name of names) if (PINNABLE.includes(name)) unpinned.add(name);
    }
  } catch {
    // A page that may keep nothing, or kept something else: the tools are as they are at first.
    unpinned.clear();
    for (const name of UNPINNED_AT_FIRST) unpinned.add(name);
  }
  function pin(name, on) {
    if (on) unpinned.delete(name);
    else unpinned.add(name);
    try {
      localStorage.setItem(PINS_KEPT, JSON.stringify([...unpinned].filter((one) => PINNABLE.includes(one))));
    } catch {
      // Not kept.
    }
    drawTools();
  }
  // The panels: one over More with every tool, one over the microphone's arrow. One is open at a time, and
  // not with the status panel; a click anywhere else closes it, and so does Escape.
  const moreMenu = /** @type {HTMLElement} */ (bar.querySelector('.menu[data-menu="more"]'));
  const voiceMenu = /** @type {HTMLElement} */ (bar.querySelector('.menu[data-menu="voice"]'));
  let menuOpen = null;
  /** The More panel was opened by the pointer passing onto More, and closes when it has gone again. */
  let hovered = false;
  let shutSoon = 0;
  function openMenu(name, byHover = false) {
    clearTimeout(shutSoon);
    hovered = name === "more" && byHover;
    menuOpen = name;
    moreMenu.hidden = name !== "more";
    themeRow.classList.remove("open");
    voiceMenu.hidden = name !== "voice";
    toolOf("more").setAttribute("aria-expanded", String(name === "more"));
    toolOf("voicemenu").setAttribute("aria-expanded", String(name === "voice"));
    if (name && panelOpen) openPanel(false);
    showBar();
  }
  addEventListener("pointerdown", (event) => {
    if (!menuOpen) return;
    const path = event.composedPath();
    if (path.includes(moreMenu) || path.includes(voiceMenu) || path.includes(toolOf("more")) || path.includes(toolOf("voicemenu"))) return;
    openMenu(null);
  }, true);
  const PIN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17v5" /><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" /></svg>';
  const TICK_ICON = '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>';
  /** A tip that stands out to the left of a row of the More panel, with the row's keys. */
  const sideTip = (keys) => {
    const tip = document.createElement("span");
    tip.className = "side";
    tip.setAttribute("role", "tooltip");
    tip.textContent = keys;
    return tip;
  };
  const UNDO_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg>';
  // An arrow round a circle, the other way from a clock's.
  const RESET_ICON = '<svg class="restart" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></svg>';
  {
    // First, Reset, then Undo and Redo, as the keys have them: the panel stays open, to take back more than one.
    // Reset takes back every change at once, and is itself one change, so one Undo brings it all back: it asks nothing first.
    const acts = document.createElement("div");
    acts.className = "acts";
    for (const name of ["reset", "undo", "redo"]) {
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitem");
      item.dataset.item = name;
      if (name === "reset") {
        item.setAttribute("aria-label", "Reset");
        item.innerHTML = RESET_ICON;
        item.append("Reset", sideTip("Take back every change"));
        item.disabled = true;
      } else {
        item.setAttribute("aria-label", HINTS[name][0]);
        item.innerHTML = UNDO_ICON;
        item.append(sideTip(`${HINTS[name][0]} ${HINTS[name][1]}`));
      }
      item.addEventListener("click", () => act(name));
      acts.append(item);
    }
    moreMenu.append(acts, document.createElement("hr"));
    const title = document.createElement("div");
    title.className = "title";
    title.textContent = "All tools";
    moreMenu.append(title);
    // Then every tool, with its icon as the toolbar has it. Their keys are in the toolbar's tips.
    for (const name of PINNABLE) {
      const row = document.createElement("div");
      row.className = "row";
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitemradio");
      item.dataset.item = name;
      const named = document.createElement("span");
      named.className = "name";
      named.append(toolOf(name).querySelector("svg").cloneNode(true), HINTS[name][0]);
      item.append(named);
      // A tool not on the toolbar is worked from here: chosen while it is on, it is off again, and the tool is Point.
      item.addEventListener("click", () => {
        openMenu(null);
        turn(toolNow() === name ? "point" : name);
      });
      row.append(sideTip(HINTS[name][1]));
      const pinner = document.createElement("button");
      pinner.type = "button";
      pinner.dataset.pin = name;
      pinner.innerHTML = PIN_ICON;
      pinner.addEventListener("click", () => pin(name, unpinned.has(name)));
      row.append(item, pinner);
      moreMenu.append(row);
    }
    // Then DialKit: not a tool, but a switch as Computer audio is, under a rule. On a site too, where the extension draws the panel.
    {
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitemcheckbox");
      item.setAttribute("aria-checked", "false");
      item.dataset.item = "dials";
      item.insertAdjacentHTML("beforeend", '<span>DialKit</span><span class="switch"><i></i></span>');
      item.addEventListener("click", () => act("dials"));
      moreMenu.append(document.createElement("hr"), item);
    }
  }
  /**
   * The DialKit switch, as pi says the dials are: on while on, and not to be pressed, with why in its tip, where
   * the app cannot have them. While a panel is made it and More pulse, so that it is seen with the panel shut.
   */
  function drawDials(state) {
    const item = /** @type {HTMLButtonElement | null} */ (moreMenu.querySelector('[data-item="dials"]'));
    if (!item) return;
    const now = state && state.dials;
    item.setAttribute("aria-checked", String(now === "on" || now === "making"));
    item.disabled = now === "none";
    for (const one of [item, toolOf("more")]) {
      if (now === "making") one.dataset.dials = "making";
      else delete one.dataset.dials;
    }
    const why = now === "none" && typeof state.dialsWhy === "string" && state.dialsWhy ? state.dialsWhy : "";
    const tip = item.querySelector(".side");
    if (!why) tip?.remove();
    else if (tip) tip.textContent = why;
    else item.append(sideTip(why));
  }
  // Last, Theme: the toolbar's look, and whether it is light, dark or as the system is. Both are the page's own,
  // kept for the app. Its choices are in a menu that stands out beside the row while the pointer is on it.
  const THEMES = [["graphite", "Graphite"], ["humanist", "Humanist"], ["cyanic", "Cyanic"]];
  const SHADES = [["system", "System"], ["light", "Light"], ["dark", "Dark"]];
  const keptChoice = (key, among, otherwise) => {
    try {
      const was = localStorage.getItem(key);
      return among.some(([name]) => name === was) ? was : otherwise;
    } catch {
      return otherwise;
    }
  };
  // A page that has kept nothing begins in Graphite, dark whatever the system is, as DialKit does. A page that kept a
  // look and no shade, as every page did before Graphite, goes on as the system is.
  // Graphite was first called Obsidian: a page that kept it under that name keeps it under this one.
  try {
    if (localStorage.getItem("__talkman_theme") === "obsidian") localStorage.setItem("__talkman_theme", "graphite");
  } catch {
    // Not kept.
  }
  let theme = keptChoice("__talkman_theme", THEMES, null);
  let shade = keptChoice("__talkman_shade", SHADES, theme ? "system" : "dark");
  theme ??= "graphite";
  const sheet = root.querySelector("style");
  const SHEET = sheet.textContent;
  const themeRow = document.createElement("div");
  /** Draws the ink there is again in the theme's colours, once the ink is there to be drawn. */
  let tinted = null;
  function drawTheme() {
    if (tinted) tinted();
    bar.dataset.theme = theme;
    bar.dataset.shade = shade;
    // Light or dark by choice: the rules written for a dark system are then always so, or never.
    sheet.textContent = shade === "system" ? SHEET : SHEET.replaceAll("(prefers-color-scheme: dark)", shade === "dark" ? "all" : "not all");
    themeRow.querySelector(".now").textContent = THEMES.find(([name]) => name === theme)[1];
    for (const item of /** @type {NodeListOf<HTMLElement>} */ (themeRow.querySelectorAll(".sub [data-item]"))) item.setAttribute("aria-checked", String(item.dataset.item === theme || item.dataset.item === shade));
  }
  {
    themeRow.className = "row theme";
    const item = document.createElement("button");
    item.type = "button";
    item.setAttribute("role", "menuitem");
    item.setAttribute("aria-haspopup", "menu");
    item.dataset.item = "theme";
    item.innerHTML = '<span class="name"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" /><circle cx="13.5" cy="6.5" r=".5" fill="currentColor" /><circle cx="17.5" cy="10.5" r=".5" fill="currentColor" /><circle cx="6.5" cy="12.5" r=".5" fill="currentColor" /><circle cx="8.5" cy="7.5" r=".5" fill="currentColor" /></svg>Theme</span><span class="now"></span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>';
    const sub = document.createElement("div");
    sub.className = "sub";
    sub.setAttribute("role", "menu");
    // A choice keeps both, so that the shade it is seen in is the one it has after a reload.
    const choice = (name, words, set) => {
      const one = document.createElement("button");
      one.type = "button";
      one.setAttribute("role", "menuitemradio");
      one.dataset.item = name;
      one.innerHTML = TICK_ICON;
      one.append(words);
      one.addEventListener("click", () => {
        set(name);
        try {
          localStorage.setItem("__talkman_theme", theme);
          localStorage.setItem("__talkman_shade", shade);
        } catch {
          // Not kept.
        }
        drawTheme();
      });
      return one;
    };
    for (const [name, words] of THEMES) sub.append(choice(name, words, (to) => (theme = to)));
    sub.append(document.createElement("hr"));
    for (const [name, words] of SHADES) sub.append(choice(name, words, (to) => (shade = to)));
    // It stands out to the right, or to the left where there is no room on the right.
    const side = () => {
      themeRow.classList.remove("flip");
      const box = moreMenu.getBoundingClientRect();
      if (box.right + 168 > innerWidth) themeRow.classList.add("flip");
    };
    themeRow.addEventListener("pointerenter", side);
    item.addEventListener("click", () => {
      side();
      themeRow.classList.toggle("open");
    });
    themeRow.append(item, sub);
    moreMenu.append(document.createElement("hr"), themeRow);
    drawTheme();
  }
  // More opens as a mouse comes onto it, and stays open while the mouse is on it, its panel, the gap between
  // them or the Theme menu, all inside its group; a moment after the mouse has left them all, it closes. A
  // touch or a pen passing over opens nothing: a tap is a click. A click on a panel opened so keeps it open,
  // until a click on More again, a click away or Escape; a click with it closed opens it, kept so.
  const moreGroup = toolOf("more").parentElement;
  const mouse = (event) => event.pointerType === "mouse";
  toolOf("more").addEventListener("pointerenter", (event) => {
    // Not over the status panel, which may be being typed in: passing over More on the way elsewhere would close it.
    if (mouse(event) && menuOpen !== "more" && !dragged && !panelOpen) openMenu("more", true);
  });
  moreGroup.addEventListener("pointerenter", (event) => {
    if (mouse(event)) clearTimeout(shutSoon);
  });
  moreGroup.addEventListener("pointerleave", (event) => {
    if (!mouse(event) || !hovered || menuOpen !== "more") return;
    clearTimeout(shutSoon);
    shutSoon = setTimeout(() => {
      if (hovered && menuOpen === "more") openMenu(null);
    }, 200);
  });
  toolOf("more").addEventListener("click", () => {
    if (menuOpen === "more" && hovered) hovered = false;
    else openMenu(menuOpen === "more" ? null : "more");
  });
  toolOf("voicemenu").addEventListener("click", () => openMenu(menuOpen === "voice" ? null : "voice"));
  /** What the microphone's panel was last drawn from. */
  let voiceDrawn = "";
  /** The microphones there are, the one in use ticked, and a switch for whether the computer is heard too: each only where pi says there is one. */
  function drawVoiceMenu(state) {
    const mics = Array.isArray(state.mics) ? state.mics.filter((one) => one && typeof one.id === "string" && typeof one.name === "string") : [];
    const now = JSON.stringify([mics, state.mic, state.computer]);
    if (now === voiceDrawn) return;
    voiceDrawn = now;
    voiceMenu.replaceChildren();
    if (mics.length) {
      const title = document.createElement("div");
      title.className = "title";
      title.textContent = "Microphone";
      voiceMenu.append(title);
    }
    for (const one of mics) {
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitemradio");
      item.setAttribute("aria-checked", String(one.id === state.mic));
      item.dataset.item = one.id;
      const words = document.createElement("span");
      words.textContent = one.name;
      item.append(words);
      item.insertAdjacentHTML("beforeend", TICK_ICON);
      item.addEventListener("click", () => talkman.say("mic", { id: one.id }));
      voiceMenu.append(item);
    }
    if (state.computer) {
      if (mics.length) voiceMenu.append(document.createElement("hr"));
      const item = document.createElement("button");
      item.type = "button";
      item.setAttribute("role", "menuitemcheckbox");
      item.setAttribute("aria-checked", String(state.computer === "on"));
      item.dataset.item = "computer";
      item.insertAdjacentHTML("beforeend", '<span>Computer audio</span><span class="switch"><i></i></span>');
      item.addEventListener("click", () => talkman.say("computer"));
      voiceMenu.append(item);
    }
    // With nothing to offer there is no arrow.
    toolOf("voicemenu").parentElement.hidden = state.hearing === "none" || (!mics.length && !state.computer);
  }
  for (const name of TOOLS) toolOf(name).addEventListener("click", () => turn(name));
  toolOf("voice").addEventListener("click", () => talkman.say("voice"));

  // The dials. The app's dial layer gives the page DialKit's store. While the dials are on the page follows it:
  // it tells pi a panel's values as soon as the panel appears, which pi takes as where it starts, and again a
  // little after each change; and it sets into it the values pi says a panel that came back had. Only Talkman's
  // own panels are followed. The panel is DialKit's own, drawn by the app: nothing of it is drawn here.
  //
  // The app's mount gives one DialKit panel, "Talkman" (`window.__talkmanPanel`), in which each of Talkman's
  // dial calls is a folder. pi knows each call as a panel of its own, by its id ("talkman:card") and paths in
  // it; DialKit knows one panel, by paths "<folder>.<path>". The store below is where one is made the other,
  // both ways: nothing else here knows of the one panel. An older mount has no such panel, and each call is
  // then a panel of DialKit's own, as before.
  /** A folder's values out of the one panel's, by path inside the folder. */
  function folderValues(flat, key) {
    const out = {};
    if (!flat || typeof flat !== "object") return out;
    for (const [path, value] of Object.entries(flat)) if (path.startsWith(`${key}.`)) out[path.slice(key.length + 1)] = value;
    return out;
  }
  /** Values by path inside a folder, as the one panel's paths. */
  const panelValues = (values, key) => Object.fromEntries(Object.entries(values || {}).map(([path, value]) => [`${key}.${path}`, value]));
  /**
   * DialKit's store, by the calls the page makes of it: nothing else touches `window.__talkmanDials` or
   * `window.__talkmanPanel`. These are DialKit 3's own, tried on the real one in spikes/dials. Values are flat,
   * by path ("folder.key").
   */
  const dialStore = {
    there: () => Boolean(window.__talkmanDials),
    /** Talkman's one panel, from the mount: its id, its hidden row, whether it is shown, and its folders. Null with an older mount. */
    panel() {
      const one = window.__talkmanPanel;
      return one && typeof one === "object" && typeof one.id === "string" && typeof one.folders === "function" && typeof one.show === "function" ? one : null;
    },
    /** The one panel, while it is shown. */
    shown() {
      const one = dialStore.panel();
      return one && one.shown() ? one : null;
    },
    /** The folders of the one panel while it is shown, each call's id to its folder's key. */
    folders() {
      const one = dialStore.shown();
      const out = new Map();
      for (const folder of (one && one.folders()) || []) if (folder && typeof folder.id === "string" && typeof folder.key === "string") out.set(folder.id, folder.key);
      return out;
    },
    /** The ids of the panels there are: DialKit's, but the one panel, and the one panel's folders by their calls' ids. */
    panels() {
      const listed = window.__talkmanDials.getPanels();
      const one = dialStore.panel();
      const folders = dialStore.folders();
      if (!listed || typeof listed !== "object") return [...folders.keys()];
      // A list of panels or of ids, a Map by id, or an object keyed by id.
      const all = listed instanceof Map ? [...listed.keys()] : Symbol.iterator in listed ? Array.from(listed) : Object.keys(listed);
      const ids = all.map((panel) => (typeof panel === "string" ? panel : panel && panel.id)).filter((id) => typeof id === "string" && !(one && id === one.id) && !folders.has(id));
      return [...ids, ...folders.keys()];
    },
    values(id) {
      const key = dialStore.folders().get(id);
      return key === undefined ? window.__talkmanDials.getValues(id) : folderValues(window.__talkmanDials.getValues(dialStore.panel().id), key);
    },
    /** The values the panel's code starts it at. */
    starts(id) {
      const key = dialStore.folders().get(id);
      return key === undefined ? window.__talkmanDials.getDefaults(id) : folderValues(window.__talkmanDials.getDefaults(dialStore.panel().id), key);
    },
    set(id, values) {
      const key = dialStore.folders().get(id);
      return key === undefined ? window.__talkmanDials.updateValues(id, values) : window.__talkmanDials.updateValues(dialStore.panel().id, panelValues(values, key));
    },
    /** Puts a panel back to the values its code starts it at. */
    reset(id) {
      const key = dialStore.folders().get(id);
      return key === undefined ? window.__talkmanDials.resetValues(id) : dialStore.set(id, dialStore.starts(id));
    },
    /** Calls `listener` when panels come and go; gives a function that stops it. DialKit does not call it when values change. */
    follow: (listener) => window.__talkmanDials.subscribeGlobal(listener),
    /** Calls `listener` when one panel's values change; gives a function that stops it. */
    followPanel(id, listener) {
      const key = dialStore.folders().get(id);
      return window.__talkmanDials.subscribe(key === undefined ? id : dialStore.panel().id, listener);
    },
    /** The one panel's hidden row: its value, and setting it. */
    hidden() {
      const one = dialStore.shown();
      return one ? window.__talkmanDials.getValues(one.id)[one.hidden] : undefined;
    },
    setHidden(value) {
      const one = dialStore.shown();
      if (one) window.__talkmanDials.updateValues(one.id, { [one.hidden]: value });
    },
    // The one panel's versions, by DialKit's calls for them: public on DialStore, though DialKit's README does not name them.
    presets: () => window.__talkmanDials.getPresets(dialStore.panel().id) || [],
    active: () => window.__talkmanDials.getActivePresetId(dialStore.panel().id),
    baseName: () => window.__talkmanDials.getBaseName(dialStore.panel().id),
    savePreset: (name) => window.__talkmanDials.savePreset(dialStore.panel().id, name),
    loadPreset: (preset) => (preset === null ? window.__talkmanDials.clearActivePreset(dialStore.panel().id) : window.__talkmanDials.loadPreset(dialStore.panel().id, preset)),
    deletePreset: (preset) => window.__talkmanDials.deletePreset(dialStore.panel().id, preset),
    renamePreset: (preset, name) => window.__talkmanDials.renamePreset(dialStore.panel().id, preset, name),
    keepEdits: () => window.__talkmanDials.keepEdits(dialStore.panel().id),
  };
  /**
   * pi makes each telling of a move one step, so one movement of the hand is told once: from a press to its
   * letting go, and a little after, since DialKit writes a click on a slider's track after its own pointerup;
   * with no press held, once nothing has changed for DIALS_QUIET; at once when a new press starts; and before
   * anything else the page says. How often the store is looked for, too, in milliseconds.
   */
  const DIALS_QUIET = 350;
  const DIALS_RELEASE = 80;
  const DIALS_LOOK = 500;
  /** Talkman's own panels: those whose id begins so. */
  const OUR_PANEL = /^talkman:/;
  let dialsFollowed = null;
  let dialsUnfollow = null;
  let dialsLooking = 0;
  let dialsQuiet = 0;
  /** While the page sets values into the store, what the store says of them is not looked at. */
  let dialsSetting = false;
  /** Each panel told, with what it was last told as. */
  const dialsSaid = new Map();
  /** Panels changed since they were last told. */
  const dialsMoved = new Set();
  /** What each panel held when last looked at: only a change since then is a movement, which puts off its telling. */
  const dialsSeen = new Map();
  /** Values pi asked to be set, by panel, until the panel is there to take them; and what pi last asked, so that it is set once. */
  const dialsToSet = new Map();
  let dialSetSeen = "";
  /**
   * What each panel was last moved to or set to, so that a panel that goes and comes back, as a fresh render of
   * the app does, gets them back and does not start again from the file's. Nothing is kept while a run is under
   * way, since the panel the run leaves is a new one. Forgotten when a run starts and when it ends, when the dials
   * go off, and when pi asks for other values.
   */
  const dialsKept = new Map();
  let dialsWorked = false;
  /** Each of Talkman's panels whose values are followed, with what stops it. */
  const dialsWatched = new Map();
  /** Stops following the values of the panels not in `ids`; all of them without it. */
  function unwatchDials(ids) {
    for (const [id, stop] of [...dialsWatched]) {
      if (ids && ids.includes(id)) continue;
      dialsWatched.delete(id);
      try {
        if (typeof stop === "function") stop();
      } catch {
        // Gone already.
      }
    }
  }
  const dialsOn = () => Boolean(talkman.state && (talkman.state.dials === "on" || talkman.state.dials === "making"));
  /** A panel's values as plain data, or null when the store gives none. */
  function dialsOf(id) {
    try {
      const values = dialStore.values(id);
      return values && typeof values === "object" && !Array.isArray(values) ? JSON.parse(JSON.stringify(values)) : null;
    } catch {
      return null;
    }
  }
  /** What was last told, until pi has it: what is said next waits for it. */
  /** @type {Promise<unknown>} */
  let dialsSending = Promise.resolve();
  /** A press is held: a move is not over until it is let go. */
  let dialsHeld = false;
  /** Tells pi these panels' values as they are now. */
  function tellDials(ids) {
    if (!base) return;
    const values = {};
    for (const id of ids) {
      const now = dialsOf(id);
      if (!now) continue;
      values[id] = now;
      dialsSaid.set(id, JSON.stringify(now));
      dialsSeen.set(id, JSON.stringify(now));
    }
    if (!Object.keys(values).length) return;
    const told = dialsSending.then(() => fetch(`${base}/dials`, { method: "POST", body: JSON.stringify({ values }) })).catch(() => {});
    dialsSending = told;
  }
  /** The move is over: it is told now, if one waits. Gives what is over once pi has it. */
  function endMove() {
    if (dialsQuiet) {
      clearTimeout(dialsQuiet);
      dialsQuiet = 0;
    }
    const ids = [...dialsMoved].filter((id) => dialsSaid.has(id));
    dialsMoved.clear();
    if (ids.length && dialsOn()) tellDials(ids);
    return dialsSending;
  }
  /** Waits for the move to end: after `ms` of quiet, or after a press is let go. */
  function moveSoon(ms) {
    clearTimeout(dialsQuiet);
    dialsQuiet = setTimeout(() => {
      dialsQuiet = 0;
      endMove();
    }, ms);
  }
  talkman.before = () => (dialsMoved.size || dialsQuiet ? endMove() : dialsSending);
  // Seen in the capture phase on the window, so a control that stops the press cannot hide it.
  addEventListener(
    "pointerdown",
    (event) => {
      if (!event.isPrimary) return;
      if (dialsMoved.size) endMove();
      dialsHeld = true;
    },
    true,
  );
  const letGo = (event) => {
    // An element's blur comes here too: only the window's own blur lets go.
    if (!dialsHeld || (event.type === "blur" && event.target !== window)) return;
    dialsHeld = false;
    if (dialsMoved.size) moveSoon(DIALS_RELEASE);
  };
  for (const type of ["pointerup", "pointercancel", "blur"]) addEventListener(type, letGo, true);
  /** Sets values into a panel, and keeps what it then has. A move of it waiting to be told is not: pi knows what it gave. */
  function setDials(id, values) {
    dialsSetting = true;
    try {
      dialStore.set(id, values);
    } catch {
      // The store would not take them.
    } finally {
      dialsSetting = false;
    }
    if (!dialsWorked) dialsKept.set(id, dialsOf(id) || values);
    dialsMoved.delete(id);
    if (!dialsMoved.size) {
      clearTimeout(dialsQuiet);
      dialsQuiet = 0;
    }
  }
  /** Whether two sets of values are the same, whatever order their keys are in. */
  function sameDials(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && sameDials(a[key], b[key]));
  }
  /**
   * Puts a panel that has just come back to the values its code starts it at. DialKit keeps a panel's values
   * under its id after the panel goes, and gives every value moved from the last start to the next panel with
   * that id; Talkman uses an id again for a new request's panel, which must start as its code says.
   */
  function startDials(id) {
    let starts;
    try {
      starts = dialStore.starts(id);
    } catch {
      return;
    }
    if (!starts || typeof starts !== "object") return;
    const now = dialsOf(id);
    if (!now || sameDials(now, starts)) return;
    dialsSetting = true;
    try {
      dialStore.reset(id);
    } catch {
      // The store would not.
    } finally {
      dialsSetting = false;
    }
  }
  /** Looks at the panels there are: a new one is told at once, and one that changed a little after it is still. */
  function lookAtDials() {
    if (dialsSetting || !dialsOn() || !dialStore.there()) return;
    // What he did with DialKit's own buttons is said first; the values it changed are no move of a dial.
    let byHand = false;
    try {
      byHand = lookAtVersions();
    } catch {
      // A store with no versions: dials only.
    }
    if (byHand) dialsBaseline();
    let ids;
    try {
      ids = dialStore.panels().filter((id) => OUR_PANEL.test(id));
    } catch {
      return;
    }
    // A panel's values are followed from the panel itself: the store tells the page only of panels coming and going.
    unwatchDials(ids);
    for (const id of ids) {
      if (dialsWatched.has(id)) continue;
      let stop = null;
      try {
        stop = dialStore.followPanel(id, () => lookAtDials());
      } catch {
        // Looked at as often as the store is looked for.
      }
      dialsWatched.set(id, stop);
    }
    const fresh = [];
    let moved = false;
    for (const id of ids) {
      const told = dialsSaid.has(id);
      // A panel that came back starts as its code says, then gets what it last had; what pi has just asked for comes first.
      if (!told) startDials(id);
      const asked = dialsToSet.has(id) ? dialsToSet.get(id) : !told && dialsKept.has(id) ? dialsKept.get(id) : null;
      dialsToSet.delete(id);
      if (asked) {
        setDials(id, asked);
        // What pi set is what pi knows: a panel already told is not told it again.
        const now = told && dialsOf(id);
        if (now) {
          dialsSaid.set(id, JSON.stringify(now));
          dialsSeen.set(id, JSON.stringify(now));
          continue;
        }
      }
      if (!told) fresh.push(id);
      else {
        const now = dialsOf(id);
        const seen = now && JSON.stringify(now);
        if (now && seen !== dialsSaid.get(id)) {
          dialsMoved.add(id);
          if (seen !== dialsSeen.get(id)) {
            if (!dialsWorked) dialsKept.set(id, now);
            moved = true;
          }
        }
        if (seen) dialsSeen.set(id, seen);
      }
    }
    // A panel that has gone is forgotten, so that one that comes back is told afresh.
    for (const id of [...dialsSaid.keys()]) if (!ids.includes(id)) dialsSaid.delete(id);
    for (const id of [...dialsSeen.keys()]) if (!ids.includes(id)) dialsSeen.delete(id);
    if (fresh.length) tellDials(fresh);
    if (!moved) return;
    // While a press is held nothing is told. A panel gone since it moved is told when it comes back.
    if (dialsHeld) {
      clearTimeout(dialsQuiet);
      dialsQuiet = 0;
    } else moveSoon(DIALS_QUIET);
  }
  /** Follows the store while the dials are on, looking for it when it is not there yet; off, follows nothing. */
  function followDials() {
    if (!dialsOn()) {
      if (dialsUnfollow) {
        try {
          dialsUnfollow();
        } catch {
          // Gone already.
        }
      }
      dialsFollowed = dialsUnfollow = null;
      unwatchDials();
      clearInterval(dialsLooking);
      clearTimeout(dialsQuiet);
      dialsLooking = dialsQuiet = 0;
      dialsSaid.clear();
      dialsSeen.clear();
      dialsMoved.clear();
      dialsKept.clear();
      forgetVersions();
      try {
        if (dialStore.there() && dialStore.panel()) dialStore.panel().show(false);
      } catch {
        // A mount that would not.
      }
      return;
    }
    if (!dialsLooking) dialsLooking = setInterval(followDials, DIALS_LOOK);
    try {
      // While the dials are on, the one panel is shown, with DialKit's title, reset arrow, Copy and versions.
      if (dialStore.there() && dialStore.panel() && !dialStore.panel().shown()) dialStore.panel().show(true);
    } catch {
      // A mount that would not.
    }
    const store = window.__talkmanDials || null;
    if (store !== dialsFollowed) {
      if (dialsUnfollow) {
        try {
          dialsUnfollow();
        } catch {
          // Gone already.
        }
      }
      dialsFollowed = store;
      dialsUnfollow = null;
      unwatchDials();
      dialsSaid.clear();
      if (store) {
        try {
          const stop = dialStore.follow(() => lookAtDials());
          dialsUnfollow = typeof stop === "function" ? stop : null;
        } catch {
          // A store that cannot be followed is still looked at, as often as it is looked for.
        }
      }
    }
    lookAtDials();
    try {
      followVersions();
    } catch {
      // A store with no versions: dials only.
    }
  }

  /*
   * DialKit's own controls on the one panel drive pi. Its "+" makes a version, a thumbnail selects one, its x
   * removes one and a double-click renames it: each is said to pi (`version`, `select`, `remove`, `rename`), and
   * what pi then tells (`versions`, `version`) is made DialKit's. pi's first version is DialKit's base (no preset
   * id). The values of a version are pi's: after every change of version they are set from what pi tells
   * (`dialSet`), and what DialKit kept for a version is never read as a move. DialKit's reset arrow sets every
   * control to its config's start, and is drawn live only when something differs from it, so the panel has one
   * hidden row that the page keeps at 1 while pi says a reset could take something back: when the arrow puts it
   * to 0, the page says `reset`. DialKit keeps nothing across a reload (no `persist`): its versions are made
   * again from pi's.
   */
  /** pi's version id to DialKit's preset id; null for DialKit's base. */
  const presetOf = new Map();
  /** Presets he made with "+" and said to pi, oldest first, until pi lists the version for each. */
  const presetsMade = [];
  /** What was said and not yet answered: a select, renames by version, and a reset. */
  let selectSaid = null;
  const renamesSaid = new Map();
  let resetSaid = false;
  /** The version last followed, so a change of it is known. */
  let versionFollowed = null;
  /** What this page last left DialKit at: the preset selected, each version's name, the hidden row. A change from it is his. */
  let activeFollowed;
  const namesFollowed = new Map();
  let hiddenFollowed = 0;
  function forgetVersions() {
    activeFollowed = undefined;
    namesFollowed.clear();
    hiddenFollowed = 0;
    presetOf.clear();
    presetsMade.length = 0;
    selectSaid = null;
    renamesSaid.clear();
    resetSaid = false;
    versionFollowed = null;
  }
  /** pi's versions, while the one panel is shown and pi tells them. */
  function versionsNow() {
    const state = talkman.state;
    if (!dialsOn() || !dialStore.there() || !dialStore.shown() || !state || !Array.isArray(state.versions) || !state.versions.length) return null;
    return state;
  }
  /** What DialKit names a preset, or its base. */
  const presetName = (preset, presets) => (preset === null ? dialStore.baseName() : (presets.find((one) => one.id === preset) || {}).name);
  /** What every panel holds now is what pi holds: nothing waits to be told. */
  function dialsBaseline() {
    for (const id of [...dialsSaid.keys()]) {
      const now = dialsOf(id);
      if (!now) continue;
      dialsSaid.set(id, JSON.stringify(now));
      dialsSeen.set(id, JSON.stringify(now));
    }
    dialsMoved.clear();
    clearTimeout(dialsQuiet);
    dialsQuiet = 0;
  }
  /** Looks at what he did with DialKit's own buttons, and says it. Gives whether anything was. */
  function lookAtVersions() {
    const state = versionsNow();
    if (!state || !presetOf.size) return false;
    const presets = dialStore.presets();
    const ids = new Set(presets.map((one) => one.id));
    const mapped = new Set(presetOf.values());
    let did = false;
    // "+": a preset this page did not make. DialKit has already selected it.
    for (const preset of presets) {
      if (mapped.has(preset.id) || presetsMade.includes(preset.id)) continue;
      presetsMade.push(preset.id);
      talkman.say("version", { name: preset.name });
      did = true;
    }
    // x: a version's preset gone.
    for (const [id, preset] of [...presetOf]) {
      if (preset === null || ids.has(preset)) continue;
      presetOf.delete(id);
      talkman.say("remove", { id });
      // Removing the one selected, DialKit selects the one before, as pi does: that is no select of his.
      if (id === state.version) activeFollowed = dialStore.active();
      did = true;
    }
    // A name changed with a double-click.
    for (const [id, preset] of presetOf) {
      const name = presetName(preset, presets);
      const was = namesFollowed.get(id);
      if (!name || was === undefined || name === was || renamesSaid.get(id) === name) continue;
      renamesSaid.set(id, name);
      talkman.say("rename", { id, name });
      did = true;
    }
    // A thumbnail, in the strip or the grid, or the one DialKit selected after a remove.
    const active = dialStore.active();
    const chosen = [...presetOf].find(([, preset]) => preset === active);
    if (chosen && active !== activeFollowed && chosen[0] !== state.version && !presetsMade.includes(active)) {
      if (selectSaid !== chosen[0]) talkman.say("select", { id: chosen[0] });
      selectSaid = chosen[0];
      did = true;
    }
    // The reset arrow: the hidden row put to 0 while pi said a reset could take something back. A thumbnail
    // puts back what DialKit kept for its version, the hidden row's value among it: that is no reset.
    if (state.reset && hiddenFollowed === 1 && dialStore.hidden() === 0 && !resetSaid && active === activeFollowed) {
      resetSaid = true;
      // What pi sets after it is set, though it be what it set before: the arrow wrote over it.
      dialSetSeen = "";
      talkman.say("reset");
      did = true;
    }
    return did;
  }
  /** Makes DialKit's versions pi's: the list, the names, the one selected, and the hidden row. */
  function followVersions() {
    const state = versionsNow();
    if (!state) return;
    let moved = false;
    dialsSetting = true;
    try {
      const live = new Set(state.versions.map((one) => one.id));
      // Gone from pi, gone from DialKit.
      for (const [id, preset] of [...presetOf]) {
        if (live.has(id)) continue;
        presetOf.delete(id);
        if (preset !== null && dialStore.presets().some((one) => one.id === preset)) dialStore.deletePreset(preset);
      }
      for (const [at, version] of state.versions.entries()) {
        if (presetOf.has(version.id)) continue;
        // The first is DialKit's base; one he made with "+" is his preset; any other is made, as after a reload.
        if (at === 0) presetOf.set(version.id, null);
        else {
          let made = presetsMade.shift();
          while (made !== undefined && !dialStore.presets().some((one) => one.id === made)) made = presetsMade.shift();
          presetOf.set(version.id, made !== undefined ? made : dialStore.savePreset(version.name));
        }
      }
      // pi's names, but one he has just changed that pi has not answered yet.
      for (const version of state.versions) {
        const preset = presetOf.get(version.id);
        if (renamesSaid.has(version.id)) {
          if (renamesSaid.get(version.id) !== version.name) continue;
          renamesSaid.delete(version.id);
        }
        if (presetName(preset, dialStore.presets()) !== version.name) dialStore.renamePreset(preset, version.name);
        namesFollowed.set(version.id, version.name);
      }
      for (const id of [...namesFollowed.keys()]) if (!presetOf.has(id)) namesFollowed.delete(id);
      if (selectSaid === state.version) selectSaid = null;
      // The one selected, but while what he did is not yet answered.
      const want = presetOf.get(state.version);
      if (want !== undefined && selectSaid === null && !presetsMade.length && dialStore.active() !== want) {
        dialStore.loadPreset(want);
        moved = true;
      }
      if (selectSaid === null && !presetsMade.length) activeFollowed = dialStore.active();
      if (versionFollowed !== state.version) moved = true;
      versionFollowed = state.version;
      // The hidden row: 1 while a reset could take something back.
      if (!state.reset) resetSaid = false;
      const hidden = state.reset ? 1 : 0;
      if (dialStore.hidden() !== hidden && !resetSaid) dialStore.setHidden(hidden);
      if (!resetSaid) hiddenFollowed = hidden;
    } finally {
      dialsSetting = false;
    }
    if (!moved) return;
    // What DialKit kept for the version is not pi's: nothing of it is told, and what pi tells is set again.
    dialsBaseline();
    dialSetSeen = "";
    dialsKept.clear();
    takeDialSet(talkman.state);
    lookAtDials();
  }
  /** What pi asks to be set is set once for each time it asks, when the panel is there. */
  function takeDialSet(state) {
    const asked = state && state.dialSet ? JSON.stringify(state.dialSet) : "";
    if (asked === dialSetSeen) return;
    dialSetSeen = asked;
    dialsToSet.clear();
    if (!asked) return;
    dialsKept.clear();
    for (const [id, values] of Object.entries(state.dialSet)) if (OUR_PANEL.test(id) && values && typeof values === "object") dialsToSet.set(id, values);
  }
  talkman.follow((state) => {
    takeDialSet(state);
    // A run may change the panels' code: what they had before it, or were moved to during it, is not put back after it.
    const working = Boolean(state && state.working);
    if (working !== dialsWorked) dialsKept.clear();
    dialsWorked = working;
    followDials();
  });

  /*
   * DialKit's Copy on the one panel copies pi's handoff for the selected version (`GET /handoff`) in place of
   * DialKit's prompt. DialKit writes with navigator.clipboard.writeText, which is wrapped once here. Its prompt
   * for a panel starts "Update the " and names the panel ("configuration for "Talkman"") and, in its JSON, each
   * key, the hidden row's among them; neither is documented. Any other text, the app's own panels' Copy
   * among it, goes through as it came, and so does DialKit's prompt when pi gives no handoff. A move not yet
   * told is told first, so the handoff has it. The text is fetched at the click: in a ClipboardItem where the
   * browser has one, which keeps the click's leave to write while it is fetched.
   */
  {
    const clipboard = navigator.clipboard;
    const write = clipboard && typeof clipboard.writeText === "function" ? clipboard.writeText.bind(clipboard) : null;
    const ours = (text) => {
      const one = dialStore.there() && dialStore.panel();
      return Boolean(one) && typeof text === "string" && text.startsWith("Update the ") && (text.includes('configuration for "Talkman"') || text.includes(`"${one.hidden}":`));
    };
    if (write) {
      clipboard.writeText = (text) => {
        if (!base || !ours(text)) return write(text);
        const first = talkman.before ? talkman.before() : null;
        const handoff = Promise.resolve(first)
          .then(() => fetch(`${base}/handoff`))
          .then((response) => (response.ok ? response.text() : text))
          .catch(() => text);
        if (typeof ClipboardItem === "function" && typeof clipboard.write === "function") {
          try {
            return clipboard.write([new ClipboardItem({ "text/plain": handoff.then((one) => new Blob([one], { type: "text/plain" })) })]).catch(() => handoff.then(write));
          } catch {
            // A ClipboardItem that does not take a promise.
          }
        }
        return handoff.then(write);
      };
    }
  }
  // The last button puts Talkman away, and starts it again when it is. In a corner, folded with Talkman on, it only opens the toolbar out.
  toolOf("end").addEventListener("click", () => {
    if (talkman.state && talkman.state.resting) return void talkman.say("start");
    if (folded()) return unfold();
    talkman.say(talkman.state && talkman.state.working ? "stop" : "end");
  });

  // The status panel: a small terminal over the toolbar, opened with the light or Option L. It shows the
  // lines pi sends: what was asked, each tool of the model's as it began, what changed as worked out from
  // the files, what the mode says in the terminal, and words of the model's own, marked as that. Its last
  // line counts the seconds while pi says it is working. It never says a change is on the page: pi does not
  // know that. Whether it is open is this page's own, kept through a reload, and pi is not asked. Its footer
  // offers the models there are to pick from.
  /** The most lines shown. */
  const MOST_LINES = 200;
  /** Where the page keeps whether the panel is open, for when it is loaded afresh. */
  const PANEL_KEPT = "__talkman_panel";
  const logPanel = /** @type {HTMLElement} */ (bar.querySelector(".panel"));
  const linesBox = /** @type {HTMLElement} */ (logPanel.querySelector(".lines"));
  const nowLine = /** @type {HTMLElement} */ (logPanel.querySelector(".now"));
  // The panel's last line is typed on: Enter asks pi what was typed, as if it were typed in the terminal, and
  // Shift Enter is a new line of it. While pi works it is what pi does next. No key of it is the app's.
  const askArea = /** @type {HTMLTextAreaElement} */ (logPanel.querySelector("textarea.ask"));
  const fitAsk = () => {
    askArea.style.height = "auto";
    askArea.style.height = `${askArea.scrollHeight}px`;
  };
  askArea.addEventListener("input", fitAsk);
  askArea.addEventListener("keydown", (/** @type {KeyboardEvent} */ event) => {
    // Escape closes the panel, with what is typed left on its line.
    if (event.key === "Escape") {
      event.preventDefault();
      return openPanel(false);
    }
    if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    const text = askArea.value.trim();
    if (!text) return;
    askArea.value = "";
    fitAsk();
    talkman.say("ask", { text });
  });
  for (const kind of ["keydown", "keyup", "keypress", "beforeinput", "input"]) askArea.addEventListener(kind, (event) => event.stopPropagation());
  /** The lines there are, by the pi they are of and their number: pi sends those it has again when it comes back. */
  const had = new Set();
  let panelOpen = false;
  try {
    panelOpen = sessionStorage.getItem(PANEL_KEPT) === "1";
  } catch {
    // A page that may keep nothing: the panel is closed when it is loaded.
  }
  function openPanel(to) {
    panelOpen = to;
    try {
      if (to) sessionStorage.setItem(PANEL_KEPT, "1");
      else sessionStorage.removeItem(PANEL_KEPT);
    } catch {
      // Not kept.
    }
    logPanel.hidden = !to;
    if (to && menuOpen) openMenu(null);
    if (to) askArea.focus({ preventScroll: true });
    toolOf("status").setAttribute("aria-expanded", String(to));
    if (to) linesBox.scrollTop = linesBox.scrollHeight;
    showBar();
  }
  /** What stands before a line's words, by its kind. */
  const MARKS = { asked: "> ", model: "The model said: " };
  function addLine(line) {
    const key = `${line.run}:${line.n}`;
    if (had.has(key) || typeof line.text !== "string") return;
    had.add(key);
    // A page that joins while pi works counts from when the last thing was asked.
    if (line.kind === "asked" && joinedWorking && line.at < since) {
      since = line.at;
      drawNow();
    }
    const stuck = linesBox.scrollTop + linesBox.clientHeight >= linesBox.scrollHeight - 4;
    const row = document.createElement("div");
    row.className = "line";
    row.dataset.kind = String(line.kind);
    if (line.ok) row.dataset.ok = "";
    if (line.level) row.dataset.level = String(line.level);
    const mark = line.kind === "outcome" && line.ok ? "✓ " : MARKS[line.kind];
    if (mark) {
      const before = document.createElement("span");
      before.className = "sign";
      before.textContent = mark;
      row.append(before);
    }
    row.append(line.text);
    nowLine.before(row);
    const all = linesBox.querySelectorAll(".line");
    for (let extra = all.length - MOST_LINES, i = 0; i < extra; i++) all[i].remove();
    // The newest line stays in sight, unless the lines were scrolled back to read.
    if (stuck) linesBox.scrollTop = linesBox.scrollHeight;
  }
  lineFollowers.add((event) => {
    try {
      addLine(JSON.parse(event.data));
    } catch {
      // Not a line.
    }
  });
  /** When pi began the work it is at, as nearly as this page knows. */
  let since = 0;
  /** The page joined while pi was already working: when that began is taken from the last thing asked. */
  let joinedWorking = false;
  let wasWorking = false;
  let wasThere = false;
  let ticking = 0;
  /** The last line: the seconds pi has been working, or a cursor that waits. */
  function drawNow() {
    const working = Boolean(talkman.state && talkman.state.working);
    nowLine.dataset.state = working ? "working" : "idle";
    if (working) nowLine.textContent = `Working… ${Math.max(0, Math.floor((Date.now() - since) / 1000))}s`;
    else nowLine.textContent = "";
  }
  talkman.follow((state) => {
    const working = Boolean(state && state.working);
    if (working && !wasWorking) {
      since = Date.now();
      joinedWorking = !wasThere;
    }
    if (!working) joinedWorking = false;
    wasWorking = working;
    wasThere = Boolean(state);
    clearInterval(ticking);
    if (working) ticking = setInterval(drawNow, 1000);
    drawNow();
  });
  // The model and the effort, in the panel's footer. Each is a button that shows what is chosen; a click
  // opens a menu of what pi offers, drawn as the other menus are, with a tick by the one chosen. A click in
  // the menu asks pi, and what the button shows moves only when pi says it changed. The effort offers auto
  // among the rest, and on auto says how hard the last thing asked was thought about.
  //
  // The menus are the toolbar's and not the panel's, which cuts off what passes its edge: each is put by its
  // button when it opens, above it where there is room.
  const foot = /** @type {HTMLElement} */ (logPanel.querySelector(".foot"));
  foot.setAttribute("role", "group");
  foot.setAttribute("aria-label", "Model and effort");
  const picks = {};
  let pickOpen = null;
  function openPick(name) {
    pickOpen = name && picks[name] && !picks[name].button.hidden ? name : null;
    for (const [key, { button, menu }] of Object.entries(picks)) {
      const open = key === pickOpen;
      menu.hidden = !open;
      button.setAttribute("aria-expanded", String(open));
    }
    placePick();
  }
  /** Puts the menu that is open by its button, above it where there is room. Again when what is in it changes, since it is then another height. */
  function placePick() {
    if (!pickOpen) return;
    const { button, menu } = picks[pickOpen];
    const by = button.getBoundingClientRect();
    const rect = bar.getBoundingClientRect();
    const half = menu.offsetWidth / 2;
    const middle = Math.min(Math.max(by.left + by.width / 2, half + 8), innerWidth - half - 8);
    const up = by.top > menu.offsetHeight + 12;
    menu.style.cssText = `left: ${middle - rect.left}px; right: auto; transform: translateX(-50%); margin: 0; ${up ? `top: auto; bottom: ${rect.bottom - by.top + 4}px` : `bottom: auto; top: ${by.bottom - rect.top + 4}px`};`;
  }
  function makePick(name, label) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.select = name;
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "false");
    button.hidden = true;
    button.innerHTML = '<span class="now"></span><svg class="chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>';
    const menu = document.createElement("div");
    menu.className = "menu";
    menu.dataset.menu = name;
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", label);
    menu.hidden = true;
    foot.append(button);
    bar.append(menu);
    button.addEventListener("click", () => openPick(pickOpen === name ? null : name));
    picks[name] = { button, menu };
  }
  /** Shows what is chosen on a pick's button and fills its menu: `items` are { id, label, chosen }, null when pi offers none. */
  function fillPick(name, items, shown, ask) {
    const { button, menu } = picks[name];
    button.hidden = !items;
    button.querySelector(".now").textContent = shown;
    menu.textContent = "";
    for (const item of items || []) {
      const row = document.createElement("button");
      row.type = "button";
      row.setAttribute("role", "menuitemradio");
      row.dataset[name] = item.id;
      row.setAttribute("aria-checked", String(item.chosen));
      row.innerHTML = `<span class="name"></span>${TICK_ICON}`;
      row.querySelector(".name").textContent = item.label;
      row.addEventListener("click", () => {
        if (!item.chosen) ask(item.id);
        openPick(null);
      });
      menu.append(row);
    }
    if (!items && pickOpen === name) openPick(null);
    foot.hidden = Object.values(picks).every((pick) => pick.button.hidden);
  }
  makePick("effort", "Effort");
  makePick("model", "Model");
  // Patterns: what pi has learned from the designer's decisions, each a problem and the way they like it solved.
  // They are in the footer with the model and the effort, as a button that opens the list. The list is pi's,
  // read anew each time it is opened, since any Talkman may have added to the book; nothing is changed from
  // here. A click on one shows its parts. When pi says one came, the toolbar's light is purple with a glow
  // for a moment, the toolbar shows for it, and a dot stays on the button until the list is opened.
  makePick("patterns", "Patterns");
  foot.prepend(picks.patterns.button);
  picks.patterns.button.querySelector(".now").textContent = "Patterns";
  const cameDot = Object.assign(document.createElement("i"), { className: "came", hidden: true });
  picks.patterns.button.querySelector(".now").after(cameDot);
  const patternsMenu = picks.patterns.menu;
  picks.patterns.button.addEventListener("click", () => {
    if (pickOpen === "patterns") readPatterns();
  });
  // It is there whenever pi is: the footer is then never empty.
  picks.patterns.button.hidden = false;
  foot.hidden = false;
  /** What each way of standing is listed under. One this page does not know is listed under its own word. */
  const STANDS = { used: "In use", listed: "In use", hunch: "Hunches", faded: "Faded", retired: "Left out", dropped: "Left out" };
  /** Which patterns are open, by name, so that one stays open when the list is read again. */
  const patternsOpen = new Set();
  /** Each reading, counted: an answer that comes after a later one was asked for is dropped. */
  let patternsAsked = 0;
  const noPatterns = (words) => {
    const none = document.createElement("div");
    none.className = "none";
    none.textContent = words;
    patternsMenu.replaceChildren(none);
    placePick();
  };
  function drawPatterns(patterns) {
    const all = patterns.filter((one) => one && typeof one.name === "string" && typeof one.title === "string");
    if (!all.length) return noPatterns("No patterns yet. They are made from what you decide while you design.");
    patternsMenu.replaceChildren();
    let under = null;
    for (const one of all) {
      const stands = STANDS[one.standing] || String(one.standing || "Patterns");
      if (stands !== under) {
        if (under !== null) patternsMenu.append(document.createElement("hr"));
        const title = document.createElement("div");
        title.className = "title";
        title.textContent = stands;
        patternsMenu.append(title);
        under = stands;
      }
      const item = document.createElement("button");
      item.type = "button";
      item.className = "pattern";
      item.setAttribute("role", "menuitem");
      item.dataset.pattern = one.name;
      item.setAttribute("aria-expanded", String(patternsOpen.has(one.name)));
      const what = document.createElement("span");
      what.className = "what";
      const named = document.createElement("span");
      named.textContent = one.title;
      what.append(named);
      if (one.fresh) {
        const fresh = document.createElement("i");
        fresh.className = "fresh";
        fresh.textContent = "New";
        what.append(fresh);
      }
      item.append(what);
      for (const [key, label] of [["about", ""], ["when", "When"], ["problem", "Problem"], ["solution", "Solution"], ["why", "Why"]]) {
        if (typeof one[key] !== "string" || !one[key]) continue;
        const part = document.createElement("span");
        part.className = label ? "part" : "about";
        if (label) part.append(Object.assign(document.createElement("b"), { textContent: label }));
        part.append(one[key]);
        item.append(part);
      }
      // Patterns are nested: the larger ones it is part of, and those that are part of it, each a link that opens that one.
      for (const [key, label] of [["larger", "Part of"], ["parts", "Made of"]]) {
        const names = Array.isArray(one[key]) ? one[key].filter((name) => all.some((other) => other.name === name)) : [];
        if (!names.length) continue;
        const part = document.createElement("span");
        part.className = "part";
        part.append(Object.assign(document.createElement("b"), { textContent: label }));
        for (const name of names) {
          const link = document.createElement("a");
          link.setAttribute("role", "link");
          link.tabIndex = 0;
          link.dataset.to = name;
          link.textContent = all.find((other) => other.name === name).title;
          const go = (event) => {
            event.stopPropagation();
            event.preventDefault();
            const to = [...patternsMenu.querySelectorAll(".pattern")].find((row) => /** @type {HTMLElement} */ (row).dataset.pattern === name);
            if (!to) return;
            patternsOpen.add(name);
            to.setAttribute("aria-expanded", "true");
            placePick();
            to.scrollIntoView({ block: "nearest" });
            /** @type {HTMLElement} */ (to).focus({ preventScroll: true });
          };
          link.addEventListener("click", go);
          link.addEventListener("keydown", (/** @type {KeyboardEvent} */ event) => (event.key === "Enter" || event.key === " ") && go(event));
          part.append(link);
        }
        item.append(part);
      }
      item.addEventListener("click", () => {
        const open = item.getAttribute("aria-expanded") !== "true";
        item.setAttribute("aria-expanded", String(open));
        if (open) patternsOpen.add(one.name);
        else patternsOpen.delete(one.name);
        placePick();
      });
      patternsMenu.append(item);
    }
    placePick();
  }
  async function readPatterns() {
    cameDot.hidden = true;
    const asked = ++patternsAsked;
    if (!patternsMenu.childElementCount) noPatterns("Reading…");
    /** @type {{ patterns?: unknown } | null | undefined} */
    let got;
    try {
      const answer = await fetch(`${base}/patterns`);
      got = answer.ok ? await answer.json() : answer.status === 404 ? null : undefined;
    } catch {
      got = undefined;
    }
    if (asked !== patternsAsked) return;
    if (got === undefined) return noPatterns("The patterns could not be read.");
    if (got === null || !Array.isArray(got.patterns)) return noPatterns("No patterns to list: they are switched off. /patterns on in pi switches them on.");
    drawPatterns(got.patterns);
  }
  /** How long the light is purple for a pattern that came, in milliseconds: as long as its glow takes to go. */
  const LEARNED_SHOWS = 2800;
  let learnedShown = 0;
  /** How many patterns pi last said had come, or null before pi has said how things stand. */
  let patternsCame = null;
  talkman.follow((state) => {
    if (!state) return void (patternsCame = null);
    const now = typeof state.patterns === "number" ? state.patterns : 0;
    const came = patternsCame !== null && now > patternsCame;
    patternsCame = now;
    if (!came) return;
    // Begun again when another comes while it glows.
    light.classList.remove("learned");
    void light.offsetWidth;
    light.classList.add("learned");
    clearTimeout(learnedShown);
    learnedShown = setTimeout(() => light.classList.remove("learned"), LEARNED_SHOWS);
    // With the list open the new one is read into it, and there is nothing left to point out.
    if (pickOpen === "patterns") readPatterns();
    else cameDot.hidden = false;
    flash(LEARNED_SHOWS);
  });
  // A click anywhere else closes a menu, and so do the other one opening and the panel closing, as it does on Escape.
  addEventListener("pointerdown", (event) => {
    if (!pickOpen) return;
    const path = event.composedPath();
    if (path.includes(picks[pickOpen].menu) || path.includes(picks[pickOpen].button)) return;
    openPick(null);
  }, true);
  new MutationObserver(() => {
    if (logPanel.hidden) openPick(null);
  }).observe(logPanel, { attributes: true, attributeFilter: ["hidden"] });
  const titled = (word) => word.charAt(0).toUpperCase() + word.slice(1);
  let offeredAs = "";
  talkman.follow((state) => {
    const model = state && state.model && Array.isArray(state.model.choices) ? state.model : null;
    const effort = state && state.effort && Array.isArray(state.effort.choices) ? state.effort : null;
    const now = JSON.stringify([model, effort]);
    if (now === offeredAs) return;
    offeredAs = now;
    const using = model && model.choices.find((choice) => choice.id === model.now);
    fillPick("model", model && model.choices.map((choice) => ({ id: String(choice.id), label: String(choice.label), chosen: choice.id === model.now })), using ? String(using.label) : "Model", (id) => talkman.say("model", { id }));
    const level = effort ? String(effort.now) : "";
    fillPick("effort", effort && effort.choices.map((choice) => ({ id: String(choice), label: titled(String(choice)), chosen: choice === effort.now })), level === "auto" && effort.level ? `Auto · ${effort.level}` : titled(level), (id) => talkman.say("effort", { level: id }));
  });
  toolOf("status").addEventListener("click", () => openPanel(!panelOpen));
  logPanel.querySelector(".shut").addEventListener("click", () => openPanel(false));
  tip.dataset.keys = "L";
  openPanel(panelOpen);

  // The pencil: with it on, a drag on the page draws a note in ink, fixed to the window. The ink stays until
  // it is sent or rubbed out. Sending gives pi pictures of the page as the window shows it, with the ink on it,
  // without it, and the ink alone; where each stroke is; and what each stroke was drawn round or on, each as
  // inspecting would say it.
  //
  // Ink is black marker on what is light and white chalk on what is dark, picked for each stroke from what the
  // page shows under it, in the black and white of the toolbar's theme.
  /** Each theme's chalk and marker. */
  const INKS = { graphite: ["oklch(0.976 0.003 106.4)", "oklch(0.227 0.004 286.1)"], humanist: ["oklch(0.9715 0.0171 84.59)", "oklch(0.2727 0.0104 61.03)"], cyanic: ["oklch(0.9681 0.0183 232.5)", "oklch(0.2599 0.0604 251.32)"] };
  /**
   * How each is drawn: both a smooth line of one width, white (called chalk here) or black (marker), with a soft
   * edge under it in the other colour that keeps it seen on what is busy.
   */
  const PENS = { chalk: { width: 4.5, alpha: 1, halo: "oklch(0 0 0)", haloAlpha: 0.3 }, marker: { width: 4.5, alpha: 1, halo: "oklch(1 0 0)", haloAlpha: 0.35 } };
  /** How soft that edge is, in the canvas's own pixels. */
  const HALO_BLUR = 3;
  /** The colour ink of a kind is drawn in, in the theme there is now. */
  const inkOf = (kind) => (INKS[theme] || INKS.graphite)[kind === "chalk" ? 0 : 1];
  /** The line through a stroke's places, smoothed between them. */
  function trace(pen, points) {
    pen.beginPath();
    pen.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length - 1; i++) pen.quadraticCurveTo(points[i][0], points[i][1], (points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2);
    const last = points[points.length - 1];
    pen.lineTo(last[0], last[1]);
  }
  /**
   * Draws a stroke on a canvas in white or black: the one drawing used while it is drawn, once it is kept,
   * and in the pictures sent.
   */
  function drawStroke(pen, points, kind) {
    const look = PENS[kind];
    pen.save();
    pen.lineCap = pen.lineJoin = "round";
    pen.lineWidth = look.width;
    pen.strokeStyle = inkOf(kind);
    pen.globalAlpha = look.alpha;
    trace(pen, points);
    pen.stroke();
    pen.globalAlpha = 1;
    // The soft edge goes under what is drawn.
    pen.globalCompositeOperation = "destination-over";
    pen.shadowColor = look.halo;
    pen.shadowBlur = HALO_BLUR;
    pen.strokeStyle = look.halo;
    pen.globalAlpha = look.haloAlpha;
    trace(pen, points);
    pen.stroke();
    pen.shadowColor = "transparent";
    pen.shadowBlur = 0;
    pen.globalAlpha = 1;
    pen.restore();
  }

  // Whether what is under the ink is light or dark: what the page shows at a place, found from the element
  // there up through what it lies in, until something solid. Cheap, and never waits for anything.
  /** One pixel to read colours from. */
  const dot = document.createElement("canvas");
  dot.width = dot.height = 1;
  const dotPen = dot.getContext("2d", { willReadFrequently: true });
  /** Colours as read, by how they were written. */
  const readColours = new Map();
  /** A pixel of a canvas as red, green and blue from 0 to 255 and how solid it is from 0 to 1. */
  const pixel = (pen) => {
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  /** A colour, however it is written, as red, green, blue and how solid it is. Null when it is no colour. */
  function colourOf(words) {
    if (readColours.has(words)) return readColours.get(words);
    let found = null;
    if (CSS.supports("color", words)) {
      dotPen.clearRect(0, 0, 1, 1);
      dotPen.fillStyle = words;
      dotPen.fillRect(0, 0, 1, 1);
      found = pixel(dotPen);
    }
    if (readColours.size > 500) readColours.clear();
    readColours.set(words, found);
    return found;
  }
  /** The pixel of a picture, a canvas or a film at a place of the window, stretched over its box. Null when the page may not read it. */
  function pixelOf(source, width, height, box, x, y) {
    if (!width || !height || !box.width || !box.height) return null;
    try {
      // A canvas the page may not read stays so: each look is on one of its own.
      const one = document.createElement("canvas");
      one.width = one.height = 1;
      const pen = one.getContext("2d", { willReadFrequently: true });
      pen.drawImage(source, Math.min(width - 1, Math.max(0, ((x - box.left) / box.width) * width)), Math.min(height - 1, Math.max(0, ((y - box.top) / box.height) * height)), 1, 1, 0, 0, 1, 1);
      return pixel(pen);
    } catch {
      return null;
    }
  }
  /** Pictures of the page's backgrounds, by their address, once they are fetched and decoded; and those being got. */
  const decoded = new Map();
  const decoding = new Set();
  const ONE_ADDRESS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*\)/;
  const STOP = /(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|#[0-9a-f]{3,8}\b/gi;
  /** What an element shows at a place, of its own, from the top down: its picture, its background's picture, and its colour. */
  function shownAt(element, x, y) {
    const found = [];
    const style = getComputedStyle(element);
    const box = element.getBoundingClientRect();
    if (element instanceof HTMLImageElement && element.complete) found.push(pixelOf(element, element.naturalWidth, element.naturalHeight, box, x, y));
    else if (element instanceof HTMLCanvasElement) found.push(pixelOf(element, element.width, element.height, box, x, y));
    else if (element instanceof HTMLVideoElement && element.readyState >= 2) found.push(pixelOf(element, element.videoWidth, element.videoHeight, box, x, y));
    const image = style.backgroundImage;
    if (image && image !== "none") {
      const address = ONE_ADDRESS.exec(image);
      if (address) {
        // A background's picture is read once it is here; until then it is not known, and what is behind it is looked at.
        const href = (address[1] ?? address[2] ?? address[3] ?? "").trim();
        const picture = decoded.get(href);
        if (picture) found.push(pixelOf(picture, picture.naturalWidth, picture.naturalHeight, box, x, y));
        else if (href && !decoding.has(href)) {
          decoding.add(href);
          (href.startsWith("data:") ? Promise.resolve(href) : asData(href)).then((data) => {
            if (!data) return;
            const one = new Image();
            one.src = data;
            return one.decode().then(() => decoded.set(href, one));
          }).catch(() => {});
        }
      } else {
        // A gradient is taken as all its colours together.
        const stops = (image.match(STOP) || []).map(colourOf).filter(Boolean);
        const solid = stops.reduce((sum, stop) => sum + stop[3], 0);
        if (solid) found.push([0, 1, 2].map((part) => stops.reduce((sum, stop) => sum + stop[part] * stop[3], 0) / solid).concat(solid / stops.length));
      }
    }
    found.push(colourOf(style.backgroundColor));
    return found.filter((one) => one && one[3] > 0);
  }
  /** What a page shows behind everything: its own colour, which a browser spreads over the whole window. White when it has none. */
  function groundOf() {
    const clear = (colour) => !colour || colour === "transparent" || /^rgba\(.*,\s*0\)$/.test(colour);
    return [getComputedStyle(document.documentElement).backgroundColor, document.body && getComputedStyle(document.body).backgroundColor].find((colour) => !clear(colour)) || "#fff";
  }
  /** How light the page is at a place of the window, from 0 to 1, or null when that cannot be told. */
  function brightAt(x, y) {
    try {
      if (!(x >= 0 && y >= 0 && x < innerWidth && y < innerHeight)) return null;
      const layers = [];
      let solid = null;
      for (let element = under(x, y); element && !solid; element = element.parentElement) {
        for (const one of shownAt(element, x, y)) {
          if (one[3] >= 0.99) {
            solid = one;
            break;
          }
          layers.push(one);
        }
      }
      if (!solid) {
        const ground = colourOf(groundOf()) || [255, 255, 255, 1];
        solid = ground.slice(0, 3).map((part) => part * ground[3] + 255 * (1 - ground[3]));
      }
      // What is not solid lies over what is behind it, the nearest last.
      let [r, g, b] = solid;
      for (let i = layers.length - 1; i >= 0; i--) {
        const [lr, lg, lb, a] = layers[i];
        [r, g, b] = [lr * a + r * (1 - a), lg * a + g * (1 - a), lb * a + b * (1 - a)];
      }
      return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    } catch {
      return null;
    }
  }
  /** Marker on what is light and chalk on what is dark, by what most of these places show. Null when none of them can be told. */
  function kindAt(places) {
    let [light, dark] = [0, 0];
    for (const [x, y] of places) {
      const bright = brightAt(x, y);
      if (bright === null) continue;
      if (bright > 0.5) light += 1;
      else dark += 1;
    }
    return light + dark ? (light >= dark ? "marker" : "chalk") : null;
  }
  /** A place and four around it: what a pen begins on. */
  /** @type {(at: number[]) => number[][]} */
  const roundAbout = ([x, y]) => [[x, y], [x - 6, y], [x + 6, y], [x, y - 6], [x, y + 6]];
  /** How many places along a stroke are looked at once it is lifted, and how many of those must say otherwise for it to change. */
  const LOOKS = 12;
  const OTHERWISE = 0.65;
  /** What a stroke lifted is to be: what it was begun as, unless most of the way it went over says the other. */
  function settled(points, kind) {
    let [told, other] = [0, 0];
    for (let i = 0; i < LOOKS; i++) {
      const bright = brightAt(...points[Math.round((i * (points.length - 1)) / (LOOKS - 1))]);
      if (bright === null) continue;
      told += 1;
      if ((bright > 0.5 ? "marker" : "chalk") !== kind) other += 1;
    }
    return told && other / told >= OTHERWISE ? (kind === "chalk" ? "marker" : "chalk") : kind;
  }
  /** A stroke shorter than this, in pixels, is a slip of the hand and not kept. */
  const SHORTEST = 4;
  /** The longer side of the picture sent, at most, in pixels: more than this a model is not shown anyway. */
  const LONGEST = 1568;
  /** The most things said to be drawn over, in all. */
  const MOST_DRAWN = 12;
  /** How long the picture may take, in milliseconds, before the drawing goes without it. */
  const PICTURE_WAIT = 4000;
  /** How long sent ink takes to fade away, in milliseconds. It is the time in the style sheet. */
  const FADE = 2500;
  const inkLayer = /** @type {HTMLElement} */ (root.querySelector(".ink"));
  const sendButton = /** @type {HTMLButtonElement} */ (root.querySelector(".send"));
  const clearButton = /** @type {HTMLButtonElement} */ (root.querySelector(".clear"));
  /** The strokes there are: the places each went through, in the window, and the line drawn for it. */
  let strokes = [];
  /** The strokes taken back with undo, the last taken first to be put back. A stroke drawn empties it. */
  let undone = [];
  /** The stroke being drawn, or null. */
  let pen = null;
  let sending = false;
  /** Whether pi was last told there is ink here. It asks for the drawing, with what is said, only when there is. */
  let saidInk = false;
  const pencilOn = () => toolNow() === "pencil";
  const textOn = () => toolNow() === "text";
  /** A tool that leaves ink is on: the pencil, or text. */
  const markingOn = () => pencilOn() || textOn();
  /** The letters notes are written in: a hand's, of whichever the machine has. */
  const HAND = '"Bradley Hand", "Segoe Print", "Marker Felt", "Comic Sans MS", cursive';
  const NOTE_SIZE = 22;
  /** The note being typed, and where it was begun, or null. */
  let entry = null;
  /** A tool that leaves ink is on and there is ink: there is something to send. */
  /** A note is being typed and has a letter: it is ink already. */
  const typed = () => Boolean(entry && entry.input.value.trim());
  const inked = () => markingOn() && (strokes.length > 0 || typed()) && !sending;
  const lengthOf = (points) => points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point[0] - points[i][0], point[1] - points[i][1]), 0);
  const liveCanvas = /** @type {HTMLCanvasElement} */ (root.querySelector("canvas.live"));
  const livePen = liveCanvas.getContext("2d");
  let liveFrame = 0;
  /** Draws the stroke being drawn, over the whole window, at the screen's own sharpness; or nothing when none is. */
  function drawLive() {
    liveFrame = 0;
    const ratio = devicePixelRatio || 1;
    const [wide, tall] = [Math.round(innerWidth * ratio), Math.round(innerHeight * ratio)];
    if (liveCanvas.width !== wide || liveCanvas.height !== tall) {
      [liveCanvas.width, liveCanvas.height] = [wide, tall];
      liveCanvas.style.width = `${innerWidth}px`;
      liveCanvas.style.height = `${innerHeight}px`;
    }
    livePen.setTransform(1, 0, 0, 1, 0, 0);
    livePen.clearRect(0, 0, wide, tall);
    if (!pen) return;
    livePen.setTransform(ratio, 0, 0, ratio, 0, 0);
    drawStroke(livePen, pen.points, pen.kind);
  }
  /** Room round a stroke's places for its width and its soft edge, in pixels. */
  const STROKE_ROOM = 16;
  /** Draws a stroke on a canvas of its own, as big as it is, and shows that where the stroke is. */
  function bake(stroke) {
    const ratio = devicePixelRatio || 1;
    const xs = stroke.points.map((point) => point[0]);
    const ys = stroke.points.map((point) => point[1]);
    const left = Math.floor(xs.reduce((a, b) => Math.min(a, b)) - STROKE_ROOM);
    const top = Math.floor(ys.reduce((a, b) => Math.min(a, b)) - STROKE_ROOM);
    const width = Math.ceil(xs.reduce((a, b) => Math.max(a, b)) + STROKE_ROOM) - left;
    const height = Math.ceil(ys.reduce((a, b) => Math.max(a, b)) + STROKE_ROOM) - top;
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    const draw = canvas.getContext("2d");
    draw.setTransform(ratio, 0, 0, ratio, -left * ratio, -top * ratio);
    drawStroke(draw, stroke.points, stroke.kind);
    stroke.baked = canvas;
    stroke.box = { left, top, width, height };
    const image = stroke.path;
    image.setAttribute("href", canvas.toDataURL("image/png"));
    image.setAttribute("x", left);
    image.setAttribute("y", top);
    image.setAttribute("width", width);
    image.setAttribute("height", height);
    image.setAttribute("preserveAspectRatio", "none");
  }
  /** Writes a note's letters in its colour, with the soft edge under them. */
  function paintNote(text, kind) {
    text.style.fill = inkOf(kind);
    text.style.stroke = PENS[kind].halo;
    text.style.strokeOpacity = String(PENS[kind].haloAlpha);
  }
  /** The note being typed in its colour. */
  function paintEntry() {
    if (!entry) return;
    const { input, kind } = entry;
    input.style.color = input.style.caretColor = inkOf(kind);
    input.style.textShadow = `0 0 ${HALO_BLUR}px ${kind === "chalk" ? "oklch(0 0 0 / 0.4)" : "oklch(1 0 0 / 0.6)"}`;
  }
  function drawInk() {
    // A note still being typed is ink already: said along with something, it goes too.
    const has = strokes.length > 0 || typed();
    if (has !== saidInk) {
      saidInk = has;
      talkman.say("ink", { on: has });
    }
    inkLayer.classList.toggle("open", markingOn());
    inkLayer.classList.toggle("typing", textOn());
    const ready = markingOn() && (strokes.length > 0 || typed());
    sendButton.hidden = !ready;
    clearButton.hidden = !ready;
    // Clear sits beside Send, which keeps the middle, however wide Send is drawn.
    if (ready) clearButton.style.setProperty("--send-half", `${sendButton.offsetWidth / 2}px`);
    bar.classList.toggle("raised", ready);
    // Redo is there for a stroke to put back as it is for a change of pi's.
    /** @type {HTMLButtonElement} */ (root.querySelector('.menu [data-item="redo"]')).disabled = !(unstroked() || (talkman.state && talkman.state.redo));
  }
  /** Takes back the last stroke drawn. */
  function unstroke() {
    const last = strokes.pop();
    if (last) {
      last.path.remove();
      undone.push(last);
    }
    drawInk();
  }
  /** There is a stroke that was taken back, to put back. */
  const unstroked = () => markingOn() && undone.length > 0 && !sending;
  /** Puts back the stroke last taken back. */
  function restroke() {
    const last = undone.pop();
    if (last) {
      inkLayer.append(last.path);
      strokes.push(last);
    }
    drawInk();
  }
  /** Gives up the note being typed. */
  function dropNote() {
    if (!entry) return;
    const { input, was } = entry;
    entry = null;
    input.remove();
    // A note that was being edited is left as it was, where it was among the rest.
    if (was) {
      inkLayer.append(was.stroke.path);
      strokes.splice(Math.min(was.index, strokes.length), 0, was.stroke);
    }
    drawInk();
  }
  /** Keeps the note being typed, as ink: its words written where it was begun. One with no words is no note. */
  function keepNote() {
    if (!entry) return;
    const { input, x, y, was, kind: typedKind } = entry;
    entry = null;
    const words = input.value.replace(/\s+/g, " ").trim();
    input.remove();
    if (words) {
      const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
      text.setAttribute("x", x);
      text.setAttribute("y", y);
      text.textContent = words;
      inkLayer.append(text);
      // What it is written on is what a line through the middle of its letters lies on.
      const box = text.getBBox();
      const points = Array.from({ length: 15 }, (_, i) => [box.x + (box.width * i) / 14, box.y + box.height / 2]);
      // Chalk or marker by what most of the way along it is.
      const kind = kindAt(Array.from({ length: 5 }, (_, i) => [box.x + (box.width * (i + 0.5)) / 5, box.y + box.height / 2])) ?? typedKind;
      paintNote(text, kind);
      // A note edited keeps its turn among the rest; a new one is the last.
      strokes.splice(was ? Math.min(was.index, strokes.length) : strokes.length, 0, { points, path: text, note: words, at: [x, y], kind, box: { x: box.x, y: box.y, width: box.width, height: box.height } });
      undone = [];
    }
    drawInk();
  }
  /** Begins a note at a place: somewhere to type, in the letters and colour it will be written in. */
  function startNote(x, y, was) {
    keepNote();
    const input = document.createElement("input");
    input.className = "note";
    input.type = "text";
    input.setAttribute("aria-label", "Note");
    input.spellcheck = false;
    input.autocomplete = "off";
    input.size = 1;
    // The place clicked is where the letters stand: the line they are written on.
    input.style.left = `${x}px`;
    input.style.top = `${y - NOTE_SIZE}px`;
    // Chalk or marker by what is under the place clicked, until it is kept.
    entry = { input, x, y, was, kind: kindAt([[x, y]]) ?? "marker" };
    paintEntry();
    if (was) {
      input.value = was.stroke.note;
      input.size = Math.max(1, input.value.length);
    }
    input.addEventListener("input", () => {
      input.size = Math.max(1, input.value.length);
      drawInk();
    });
    // Enter keeps the note and Escape gives it up. Every other key is a letter of it, and the app's own code hears none.
    input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      // Undo and redo in a note with no letters are the ink's: the note is given up, and the one before it is taken back, or one put back.
      if (event.code === "KeyZ" && (mac ? event.metaKey : event.ctrlKey) && !event.altKey && !input.value) {
        event.preventDefault();
        dropNote();
        return void (event.shiftKey ? restroke() : unstroke());
      }
      if (event.key !== "Enter" && event.key !== "Escape") return;
      event.preventDefault();
      if (event.key === "Enter") keepNote();
      else dropNote();
    });
    for (const kind of ["keyup", "keypress", "beforeinput", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick"]) input.addEventListener(kind, (event) => event.stopPropagation());
    // Left for something else, the toolbar or the app, it is kept.
    input.addEventListener("blur", () => {
      if (entry && entry.input === input) keepNote();
    });
    inkLayer.after(input);
    input.focus();
    drawInk();
  }
  // Another theme draws the ink there is again in its colours, and Send with it.
  tinted = () => {
    for (const stroke of [...strokes, ...undone]) {
      if (stroke.note === undefined) bake(stroke);
      else paintNote(stroke.path, stroke.kind);
    }
    paintEntry();
    if (pen) drawLive();
    sendButton.style.setProperty("--chalk", inkOf("chalk"));
    sendButton.style.setProperty("--marker", inkOf("marker"));
  };
  tinted();
  /** Rubs out all the ink. */
  function wipe() {
    dropNote();
    for (const stroke of strokes) stroke.path.remove();
    strokes = [];
    undone = [];
    drawInk();
  }
  talkman.follow((state) => {
    // With pi gone there is nobody to send the ink to.
    if (!state) wipe();
    if (state && (state.tool === "pencil" || state.tool === "text")) getReady();
    // A note being typed when another tool is chosen is kept.
    if (state && state.tool !== "text") keepNote();
    drawInk();
  });
  /** Whether something happened on the ink, and not on the toolbar or the page. */
  const onInk = (event) => {
    const first = event.composedPath()[0];
    return first === inkLayer || (first instanceof Element && first.parentNode === inkLayer);
  };
  function lift() {
    if (!pen) return;
    const done = pen;
    pen = null;
    drawLive();
    if (lengthOf(done.points) >= SHORTEST) {
      // Begun on one and gone on mostly over the other, it is the other.
      done.kind = settled(done.points, done.kind);
      bake(done);
      inkLayer.append(done.path);
      strokes.push(done);
      undone = [];
    }
    drawInk();
  }
  // What happens on the ink is the pencil's alone: it is heard first, here, and the page's own code is told nothing of it.
  const INK_HEARS = {
    pointerdown(event) {
      if (event.button !== 0) return;
      if (textOn()) {
        // A click on a note already written edits it, where it stands.
        keepNote();
        const index = strokes.findIndex((stroke) => stroke.note !== undefined && stroke.path === event.composedPath()[0]);
        if (index < 0) return startNote(event.clientX, event.clientY);
        const [stroke] = strokes.splice(index, 1);
        stroke.path.remove();
        return startNote(stroke.at[0], stroke.at[1], { stroke, index });
      }
      if (!pencilOn()) return;
      // Drawn, a stroke is shown as a picture of itself.
      const path = document.createElementNS("http://www.w3.org/2000/svg", "image");
      const at = [event.clientX, event.clientY];
      pen = { points: [at], path, kind: kindAt(roundAbout(at)) ?? "marker" };
      inkLayer.setPointerCapture(event.pointerId);
      drawLive();
    },
    pointermove(event) {
      if (!pen) return;
      pen.points.push([event.clientX, event.clientY]);
      if (!liveFrame) liveFrame = requestAnimationFrame(drawLive);
    },
    pointerup: lift,
    pointercancel: lift,
  };
  for (const kind of ["pointerdown", "pointermove", "pointerup", "pointercancel", "mousedown", "mousemove", "mouseup", "click", "dblclick", "contextmenu"]) {
    addEventListener(kind, (event) => {
      if (!onInk(event)) return;
      // The pointer's moving is still seen by what shows the toolbar.
      if (kind !== "pointermove" && kind !== "mousemove") event.preventDefault();
      event.stopPropagation();
      if (INK_HEARS[kind]) INK_HEARS[kind](event);
    }, true);
  }
  // A press on the ink that begins a note is let go over the note, which is by then under the pointer: the
  // click that makes is on neither, and is no more the app's than the press was. So is all that happens on a note.
  for (const kind of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu"]) {
    addEventListener(kind, (event) => {
      const first = event.composedPath()[0];
      if ((first === host && markingOn()) || (first instanceof Element && first.matches("input.note"))) event.stopPropagation();
    }, true);
  }
  // With ink on the page, the page is not scrolled from under it.
  inkLayer.addEventListener("wheel", (event) => {
    if (strokes.length || pen) event.preventDefault();
  }, { passive: false });

  /** Whether a place is inside a stroke taken as a closed shape. */
  function inside(points, x, y) {
    let hit = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }
  /** How much of an element's box lies inside a stroke taken as a closed shape, from none to all of it. */
  function share(points, element) {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return 0;
    const grid = 5;
    let count = 0;
    for (let i = 0; i < grid; i++) for (let j = 0; j < grid; j++) if (inside(points, box.left + ((i + 0.5) * box.width) / grid, box.top + ((j + 0.5) * box.height) / grid)) count += 1;
    return count / (grid * grid);
  }
  /** The page itself is never what was drawn over: a note is about something on it. */
  const thing = (element) => element && element !== document.body && element !== document.documentElement;
  /** How much of a thing must lie inside a ring for the ring to be round it. */
  const WITHIN = 0.7;
  /**
   * What a stroke was drawn over. One that ends near where it began is a ring: the things that lie inside
   * it, each taken at the outermost that still does, so a ring round a card is round the card and not its
   * words. Any other is a line: the things under its two ends, and whatever a quarter of it or more lies over,
   * but not what one of those lies in.
   */
  /** The box a stroke's places lie in. */
  function boxOf(points) {
    const xs = points.map((point) => point[0]);
    const ys = points.map((point) => point[1]);
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
  }
  /** Whether a stroke is a ring: it ends near where it began, round something of a size. */
  function closed(points) {
    const box = boxOf(points);
    const gap = Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]);
    return gap < lengthOf(points) * 0.2 && box.right - box.left > 16 && box.bottom - box.top > 16;
  }
  function overOf(points) {
    const box = boxOf(points);
    const found = new Set();
    if (closed(points)) {
      const step = Math.max(6, Math.min(box.right - box.left, box.bottom - box.top) / 12);
      for (let x = box.left; x <= box.right; x += step) {
        for (let y = box.top; y <= box.bottom; y += step) {
          if (!inside(points, x, y)) continue;
          let element = under(x, y);
          if (!thing(element) || share(points, element) < WITHIN) continue;
          while (thing(element.parentElement) && share(points, element.parentElement) >= WITHIN) element = element.parentElement;
          found.add(element);
        }
      }
      if (found.size) return { how: "around", elements: [...found] };
    }
    const counts = new Map();
    const samples = 40;
    for (let i = 0; i <= samples; i++) {
      const element = under(...points[Math.round((i / samples) * (points.length - 1))]);
      if (thing(element)) counts.set(element, (counts.get(element) || 0) + 1);
    }
    const ends = [under(...points[0]), under(...points.at(-1))];
    for (const [element, count] of counts) if (count / (samples + 1) >= 0.25 || ends.includes(element)) found.add(element);
    // What another thing found lies in is only what the line crossed on its way: an arrow from one thing to another is about those two.
    return { how: "on", elements: [...found].filter((element) => ![...found].some((other) => other !== element && element.contains(other))) };
  }
  /** What every stroke was drawn over, as pi is told: nothing twice, in the order of the page, and no more than a few in all. */
  async function marksOf() {
    const had = new Set();
    let room = MOST_DRAWN;
    const marks = [];
    for (const stroke of strokes) {
      const { how, elements } = overOf(stroke.points);
      const fresh = elements.filter((element) => !had.has(element)).sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).slice(0, room);
      for (const element of fresh) had.add(element);
      room -= fresh.length;
      // Words written say something by themselves, on nothing too, and are always on what they are over.
      if (stroke.note) marks.push({ how: "on", note: stroke.note, all: await Promise.all(fresh.map(recordOf)) });
      else if (fresh.length) marks.push({ how, all: await Promise.all(fresh.map(recordOf)) });
    }
    return marks;
  }

  // The picture. The page draws itself: the document as it stands, with its style sheets beside it, is put
  // in an SVG and that is drawn on a canvas, so no leave is asked of the browser. An SVG drawn so may fetch
  // nothing, so what the page's styles and pictures fetch is fetched here first and put in as it is. That
  // starts when the pencil is picked up, to be there by the time something is sent.
  /** What was fetched, by its address: itself as a data address, or null when it could not be. */
  const fetched = new Map();
  function asData(address) {
    if (!fetched.has(address)) {
      fetched.set(address, fetch(address).then((answer) => (answer.ok ? answer.blob() : null)).then((blob) => blob && new Promise((done) => {
        const reader = new FileReader();
        reader.onload = () => done(String(reader.result));
        reader.onerror = () => done(null);
        reader.readAsDataURL(blob);
      })).catch(() => null));
    }
    return fetched.get(address);
  }
  /** The words of style sheets from elsewhere, which the page may not read rule by rule, by their address. */
  const sheetWords = new Map();
  const ADDRESS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*\)/g;
  /** A sheet's words with everything it fetches put in as it is. What cannot be fetched is left as written. */
  async function filled(words, from) {
    const found = new Set();
    for (const match of words.matchAll(ADDRESS)) {
      const address = (match[1] ?? match[2] ?? match[3] ?? "").trim();
      if (address && !address.startsWith("data:") && !address.startsWith("#")) found.add(address);
    }
    const data = new Map();
    await Promise.all([...found].slice(0, 60).map(async (address) => {
      try {
        data.set(address, await asData(new URL(address, from).href));
      } catch {
        // No address at all.
      }
    }));
    return words.replace(ADDRESS, (all, a, b, c) => {
      const got = data.get((a ?? b ?? c ?? "").trim());
      return got ? `url("${got}")` : all;
    });
  }
  /** Every style sheet of the page, as words, in the order they apply. */
  async function sheets() {
    const all = [...document.styleSheets, ...(document.adoptedStyleSheets || [])];
    const parts = await Promise.all(all.map(async (sheet) => {
      if (sheet.disabled) return "";
      const from = sheet.href || document.baseURI;
      let words = "";
      try {
        for (const rule of sheet.cssRules) words += `${rule.cssText}\n`;
      } catch {
        // A sheet from elsewhere: its words are fetched, where that is allowed.
        if (!sheet.href) return "";
        if (!sheetWords.has(sheet.href)) sheetWords.set(sheet.href, fetch(sheet.href).then((answer) => (answer.ok ? answer.text() : ""), () => ""));
        words = await sheetWords.get(sheet.href);
      }
      const media = sheet.media && sheet.media.mediaText;
      words = await filled(words, from);
      return media && media !== "all" ? `@media ${media} {\n${words}}\n` : words;
    }));
    return parts.join("\n");
  }
  /** Starts fetching what the picture will need. */
  function getReady() {
    sheets().catch(() => {});
  }
  const waited = (promise, ms) => Promise.race([promise, new Promise((done) => setTimeout(() => done(null), ms))]);
  /** A picture or a canvas of the page's as a data address, drawn at the size it shows at, or null when the page may not read it. */
  function drawnAs(element, box) {
    try {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(box.width));
      canvas.height = Math.max(1, Math.round(box.height));
      canvas.getContext("2d").drawImage(element, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/png");
    } catch {
      return null;
    }
  }
  /** How much smaller than the window the pictures are, and how big they are, in pixels. */
  function sizeOf() {
    const scale = Math.min(1, LONGEST / Math.max(innerWidth, innerHeight, 1));
    return { scale, wide: Math.round(innerWidth * scale), tall: Math.round(innerHeight * scale) };
  }
  /** What the window shows of the page, at a scale, on a canvas, with nothing of this layer's. Null when it cannot be made. */
  async function pageOf({ scale, wide: across, tall: down }) {
    const [wide, tall] = [innerWidth, innerHeight];
    if (!wide || !tall) return null;
    const copy = /** @type {HTMLElement} */ (document.documentElement.cloneNode(true));
    // What only the page as it stands knows is written onto the copy: pictures as they are, what is typed, what is drawn.
    const live = [...document.documentElement.querySelectorAll("img, canvas, video, input, textarea, select")];
    const copies = [...copy.querySelectorAll("img, canvas, video, input, textarea, select")];
    for (let i = 0; i < live.length && live.length === copies.length; i++) {
      const [element, twin] = [live[i], copies[i]];
      const box = element.getBoundingClientRect();
      const seen = box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 && box.top < tall && box.left < wide;
      if (element instanceof HTMLInputElement) {
        if (element.type === "checkbox" || element.type === "radio") element.checked ? twin.setAttribute("checked", "") : twin.removeAttribute("checked");
        else if (element.type !== "file" && element.type !== "password") twin.setAttribute("value", element.value);
      } else if (element instanceof HTMLTextAreaElement) twin.textContent = element.value;
      else if (element instanceof HTMLSelectElement) [.../** @type {HTMLSelectElement} */ (twin).options].forEach((option, at) => (at === element.selectedIndex ? option.setAttribute("selected", "") : option.removeAttribute("selected")));
      else {
        // A picture, a canvas or a film: as it shows now, where the page may read it, and else its place left empty.
        const ready = element instanceof HTMLImageElement ? element.complete && element.naturalWidth > 0 : element instanceof HTMLVideoElement ? element.readyState >= 2 : true;
        let data = seen && ready ? drawnAs(element, box) : null;
        if (!data && seen && element instanceof HTMLImageElement && element.currentSrc) data = await waited(asData(element.currentSrc), 1500);
        const picture = document.createElement("img");
        for (const name of ["class", "style", "id", "alt"]) if (twin.hasAttribute(name)) picture.setAttribute(name, twin.getAttribute(name));
        picture.setAttribute("width", String(Math.round(box.width)));
        picture.setAttribute("height", String(Math.round(box.height)));
        if (data) picture.setAttribute("src", data);
        twin.replaceWith(picture);
      }
    }
    for (const gone of copy.querySelectorAll("script, noscript, link, style, template, iframe, object, embed, talkman-overlay, base, meta")) gone.remove();
    const style = document.createElement("style");
    style.textContent = (await waited(sheets(), 2500)) || "";
    (copy.querySelector("head") || copy).append(style);
    // Scrolled, the whole page is moved up and along by that much. What is fixed to the window stays where it is.
    // What is placed from the top of the page moves with it.
    if (getComputedStyle(document.documentElement).position === "static") copy.style.position = "relative";
    copy.style.marginTop = `${-scrollY}px`;
    copy.style.marginLeft = `${-scrollX}px`;
    copy.style.width = `${Math.max(document.documentElement.scrollWidth, wide)}px`;
    copy.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
    const markup = new XMLSerializer().serializeToString(copy).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "");
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${wide}" height="${tall}"><foreignObject x="0" y="0" width="${wide}" height="${tall}">${markup}</foreignObject></svg>`)}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    [canvas.width, canvas.height] = [across, down];
    const draw = canvas.getContext("2d");
    // Behind everything is the page's own colour, which a browser spreads over the whole window.
    draw.fillStyle = groundOf();
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  }
  /** Draws the ink on a canvas at a scale, as it is on the page: each stroke as it was drawn, each note in its letters. */
  function paintInk(draw, scale, all) {
    for (const stroke of all) {
      draw.save();
      if (stroke.note === undefined) {
        const { left, top, width, height } = stroke.box;
        draw.drawImage(stroke.baked, left * scale, top * scale, width * scale, height * scale);
      } else {
        const [x, y] = [stroke.at[0] * scale, stroke.at[1] * scale];
        draw.font = `700 ${NOTE_SIZE * scale}px ${HAND}`;
        draw.lineJoin = "round";
        draw.lineWidth = 3 * scale;
        draw.strokeStyle = PENS[stroke.kind].halo;
        draw.globalAlpha = PENS[stroke.kind].haloAlpha;
        draw.strokeText(stroke.note, x, y);
        draw.globalAlpha = 1;
        draw.fillStyle = inkOf(stroke.kind);
        draw.fillText(stroke.note, x, y);
      }
      draw.restore();
    }
  }
  /**
   * The pictures: the page as the window shows it with the ink on it, the same without the ink, and the ink
   * alone on grey, which both chalk and marker show on. The page is pictured once, for the first two. When it
   * cannot be, those are null and the ink alone still goes.
   */
  async function picturesOf(all) {
    const size = sizeOf();
    const page = await waited(pageOf(size).catch(() => null), PICTURE_WAIT);
    const canvas = () => {
      const one = document.createElement("canvas");
      [one.width, one.height] = [size.wide, size.tall];
      return one;
    };
    const ink = canvas();
    const pen = ink.getContext("2d");
    pen.fillStyle = "oklch(0.6 0 0)";
    pen.fillRect(0, 0, ink.width, ink.height);
    paintInk(pen, size.scale, all);
    if (!page) return { picture: null, clean: null, ink: ink.toDataURL("image/jpeg", 0.8) };
    const picture = canvas();
    const draw = picture.getContext("2d");
    draw.drawImage(page, 0, 0);
    paintInk(draw, size.scale, all);
    return { picture: picture.toDataURL("image/jpeg", 0.8), clean: page.toDataURL("image/jpeg", 0.8), ink: ink.toDataURL("image/jpeg", 0.8) };
  }
  /** The most strokes said to be anywhere, and the most places told of one. */
  const MOST_SHAPES = 40;
  const MOST_PLACES = 16;
  /** A stroke's places with those left out that the line goes on through near enough (Ramer, Douglas and Peucker). Both ends stay. */
  function simplified(points, tolerance) {
    const keep = new Array(points.length).fill(false);
    keep[0] = keep[points.length - 1] = true;
    const spans = [[0, points.length - 1]];
    while (spans.length) {
      const [from, to] = spans.pop();
      const [[ax, ay], [bx, by]] = [points[from], points[to]];
      const long = Math.hypot(bx - ax, by - ay);
      let [far, at] = [0, -1];
      for (let i = from + 1; i < to; i++) {
        const [x, y] = points[i];
        const off = long ? Math.abs((bx - ax) * (ay - y) - (ax - x) * (by - ay)) / long : Math.hypot(x - ax, y - ay);
        if (off > far) [far, at] = [off, i];
      }
      if (at >= 0 && far > tolerance) {
        keep[at] = true;
        spans.push([from, at], [at, to]);
      }
    }
    return points.filter((_, i) => keep[i]);
  }
  /** Where each stroke is, as pi is told: a ring, a line or a note, its colour, and its places in the picture's pixels, a few. */
  function shapesOf(all) {
    const { scale, wide, tall } = sizeOf();
    const at = ([x, y]) => [Math.min(wide - 1, Math.max(0, Math.round(x * scale))), Math.min(tall - 1, Math.max(0, Math.round(y * scale)))];
    return all.slice(0, MOST_SHAPES).map((stroke) => {
      const colour = stroke.kind === "chalk" ? "white" : "black";
      // A note is the line its letters stand on, from end to end.
      if (stroke.note !== undefined) return { kind: "note", colour, points: [at(stroke.at), at([stroke.box.x + stroke.box.width, stroke.at[1]])], note: stroke.note };
      // Within a pixel and a half of the line is on it; looser and looser until it is few enough.
      const drawnThrough = stroke.points.length > 1 ? stroke.points : [stroke.points[0], stroke.points[0]];
      let points = simplified(drawnThrough, 1.5);
      for (let tolerance = 2.25; points.length > MOST_PLACES; tolerance *= 1.5) points = simplified(drawnThrough, tolerance);
      return { kind: closed(stroke.points) ? "ring" : "line", colour, points: points.map(at) };
    });
  }
  /** Sends what is drawn to pi. Taken, the ink fades away. Not taken, it stays to be sent again, and the button says no. */
  /**
   * Sends what is drawn. With `asked`, pi asked for it, to go with something said or typed: it goes whatever
   * tool is on, under the number it was asked with.
   */
  async function sendInk(asked) {
    // A note still being typed goes too.
    keepNote();
    if (asked === undefined ? !inked() : !strokes.length || sending) return;
    sending = true;
    const all = strokes.slice();
    const [marks, { picture, clean, ink }] = await Promise.all([marksOf().catch(() => []), picturesOf(all).catch(() => ({ picture: null, clean: null, ink: null }))]);
    let shapes = [];
    try {
      shapes = shapesOf(all);
    } catch {
      // Where they are goes unsaid.
    }
    const taken = base !== null && await fetch(`${base}/draw`, { method: "POST", body: JSON.stringify({ picture, clean, ink, shapes, marks, asked }) }).then((answer) => answer.ok, () => false);
    sending = false;
    // What pi asked for and no longer waits for stays, with nothing said of it.
    if (!taken && asked !== undefined) return drawInk();
    if (!taken) {
      sendButton.classList.remove("refused");
      void sendButton.offsetWidth;
      sendButton.classList.add("refused");
      return drawInk();
    }
    const sent = strokes;
    strokes = [];
    undone = [];
    drawInk();
    // Sent, the ink fades away slowly, as ink that disappears does: each stroke by itself, so that what is
    // drawn meanwhile is as dark as ever.
    for (const stroke of sent) stroke.path.classList.add("gone");
    setTimeout(() => {
      for (const stroke of sent) stroke.path.remove();
    }, FADE);
  }
  sendButton.addEventListener("click", () => sendInk());

  // Comments. With the tool on, a click on the page leaves one where it was clicked, on what was under the
  // pointer, and it is typed at once. Enter leaves it there; Command Enter, or its Send button, sends that
  // one to pi; Send all sends every one. They stay, whatever else is sent or whichever tool is on, until
  // they are sent, and then fade away. A pin opens its thread again, to add to it.
  const catcher = /** @type {HTMLElement} */ (root.querySelector(".catch"));
  const sendAllButton = /** @type {HTMLButtonElement} */ (root.querySelector("button.sendall"));
  /** The comments there are, in the order they were left: where each is, its notes, and its pin and card. */
  let kept = [];
  let commentFrame = 0;
  const SEND_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></svg>';
  const BIN_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /></svg>';
  /** Puts each comment where what it was left on now is, numbers them, and shows Send all while there is one to send. */
  function drawComments() {
    cancelAnimationFrame(commentFrame);
    catcher.classList.toggle("on", toolNow() === "comment");
    let number = 0;
    for (const one of kept) {
      if (one.element && one.element.isConnected) {
        const rect = one.element.getBoundingClientRect();
        one.x = rect.left + one.fx * rect.width;
        one.y = rect.top + one.fy * rect.height;
      }
      one.box.style.left = `${one.x}px`;
      one.box.style.top = `${one.y}px`;
      one.box.classList.toggle("left", one.x + 290 > innerWidth);
      one.box.classList.toggle("low", one.y < 200);
      one.pin.textContent = String(++number);
    }
    const ready = kept.filter((one) => one.notes.length).length;
    sendAllButton.hidden = ready === 0 || !talkman.state;
    sendAllButton.querySelector("b").textContent = String(ready);
    sendAllButton.classList.toggle("over", !sendButton.hidden);
    if (kept.length) commentFrame = requestAnimationFrame(drawComments);
  }
  const openComment = () => kept.find((one) => !one.card.hidden);
  /** Takes what is typed in a comment's card as a note of its thread. */
  function noteTyped(one) {
    const words = one.area.value.trim();
    one.area.value = "";
    one.area.style.height = "";
    if (!words) return;
    one.notes.push(words);
    const said = document.createElement("div");
    said.className = "said";
    said.textContent = words;
    one.area.before(said);
  }
  function forget(one) {
    kept = kept.filter((each) => each !== one);
    one.box.remove();
  }
  /** Closes a comment's card. What is typed is kept as a note unless it is given up; a comment with no note is not left. */
  function shut(one, giveUp = false) {
    if (giveUp) one.area.value = "";
    else noteTyped(one);
    one.card.hidden = true;
    one.box.classList.remove("open");
    if (!one.notes.length) forget(one);
    drawComments();
  }
  function show(one) {
    const other = openComment();
    if (other && other !== one) shut(other);
    one.card.hidden = false;
    one.box.classList.add("open");
    one.area.placeholder = one.notes.length ? "Reply" : "Add a comment";
    drawComments();
    one.area.focus();
  }
  /** Sends comments to pi: those with a note. Taken, they fade away; not taken, they stay. */
  async function sendComments(which) {
    for (const one of which) if (!one.card.hidden) noteTyped(one);
    const going = which.filter((one) => one.notes.length && !one.sending);
    if (!going.length || base === null) return;
    for (const one of going) one.sending = true;
    let taken = false;
    try {
      const comments = await Promise.all(going.map(async (one) => ({ notes: one.notes, all: one.element && one.element.isConnected ? [await recordOf(one.element)] : [] })));
      taken = (await fetch(`${base}/comment`, { method: "POST", body: JSON.stringify({ comments }) })).ok;
    } catch {
      // pi is not there to take them.
    }
    for (const one of going) one.sending = false;
    if (!taken) return;
    kept = kept.filter((one) => !going.includes(one));
    for (const one of going) {
      one.card.hidden = true;
      one.box.classList.remove("open");
      one.box.classList.add("gone");
      setTimeout(() => one.box.remove(), FADE);
    }
    drawComments();
  }
  function leaveComment(x, y) {
    const element = under(x, y);
    const rect = element ? element.getBoundingClientRect() : null;
    const box = document.createElement("div");
    box.className = "comment";
    box.innerHTML = `<button type="button" class="pin" aria-label="Comment"></button><div class="card" hidden><textarea rows="1" aria-label="Comment" spellcheck="false"></textarea><div class="row"><button type="button" class="bin" aria-label="Delete comment" title="Delete">${BIN_ICON}</button><button type="button" class="go" aria-label="Send comment" title="Send (${mac ? "⌘" : "Ctrl+"}↵)">${SEND_ICON}</button></div></div>`;
    const one = { element, fx: rect && rect.width ? (x - rect.left) / rect.width : 0, fy: rect && rect.height ? (y - rect.top) / rect.height : 0, x, y, notes: [], box, pin: /** @type {HTMLButtonElement} */ (box.querySelector(".pin")), card: /** @type {HTMLElement} */ (box.querySelector(".card")), area: /** @type {HTMLTextAreaElement} */ (box.querySelector("textarea")), sending: false };
    one.pin.addEventListener("click", () => (one.card.hidden ? show(one) : shut(one)));
    box.querySelector(".bin").addEventListener("click", () => {
      forget(one);
      drawComments();
    });
    box.querySelector(".go").addEventListener("click", () => sendComments([one]));
    one.area.addEventListener("input", () => {
      one.area.style.height = "auto";
      one.area.style.height = `${one.area.scrollHeight}px`;
    });
    // Enter leaves the comment, Command Enter sends it, Shift Enter is a new line of it, Escape closes it.
    one.area.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        return shut(one, true);
      }
      if (event.key !== "Enter" || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      if (event.metaKey || event.ctrlKey) return void sendComments([one]);
      shut(one);
    });
    // Nothing that happens on a comment is the app's.
    for (const kind of ["keydown", "keyup", "keypress", "beforeinput", "input", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "wheel"]) box.addEventListener(kind, (event) => event.stopPropagation());
    kept.push(one);
    sendAllButton.before(box);
    show(one);
  }
  for (const kind of /** @type {const} */ (["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "contextmenu"])) {
    catcher.addEventListener(kind, (/** @type {MouseEvent} */ event) => {
      event.stopPropagation();
      if (kind !== "click") return;
      // A click with a card open closes that one; with none open it leaves a new comment.
      const open = openComment();
      if (open) shut(open);
      else leaveComment(event.clientX, event.clientY);
    });
  }
  // With another tool on, a click anywhere else closes the card that is open.
  addEventListener("pointerdown", (event) => {
    const open = openComment();
    if (!open || toolNow() === "comment") return;
    if (!event.composedPath().includes(open.box)) shut(open);
  }, true);
  sendAllButton.addEventListener("click", () => sendComments(kept));
  talkman.follow(() => drawComments());
  drawFollowers.add((event) => {
    try {
      sendInk(JSON.parse(event.data).n);
    } catch {
      // Not an asking.
    }
  });
  clearButton.addEventListener("click", wipe);

  const mount = () => document.documentElement.appendChild(host);
  if (document.documentElement) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
