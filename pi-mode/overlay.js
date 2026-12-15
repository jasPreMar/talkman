// What the mode puts on the designer's own page. page.ts serves this file, and the app's page brings it in
// with one tag:
//
//   <script src="http://127.0.0.1:3418/pablo.js" async></script>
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
// and speaks to that one alone. While no Pablo is running for its app it draws nothing, though one may be
// running for another, and asks again every little while.
//
// It touches nothing of the page's own: what it draws is in a shadow root on one element of its own, what
// goes wrong on the page it only listens for, and when pi is not there it draws nothing and quietly keeps trying.
(() => {
  if (window.__pablo) return;
  /** The address in the tag: where the scripts come from, and where the page asks which pi is its own. */
  const door = new URL(document.currentScript.src).origin;
  /** Where this page's own pi answers, or null while no Pablo is found for this page's app. */
  let base = null;

  const followers = new Set();
  /** What is told of each line of the status panel pi sends, whichever pi this page comes to listen to. */
  const lineFollowers = new Set();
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
      if (!base) return Promise.resolve(false);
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

  /** How long until the page asks again which pi is its own, in ms: when it has none, and when the one it had is gone. */
  const ASK_AGAIN = 2000;
  const LOST = 1000;
  /** Asks at the tag's address which pi is this page's app's, and listens to it. With none, or no answer, asks again later. */
  async function find() {
    let port = null;
    try {
      const answer = await fetch(`${door}/mine`);
      if (answer.ok) port = (await answer.json()).port;
    } catch {
      // No pi is in the mode at all.
    }
    if (!port) return void setTimeout(find, ASK_AGAIN);
    const mine = new URL(door);
    mine.port = port;
    base = mine.origin;
    const source = new EventSource(`${base}/events`);
    source.addEventListener("log", (event) => {
      for (const fn of lineFollowers) fn(event);
    });
    source.onopen = () => {
      failing = dialog();
      pablo.say("hello", { url: location.href, failing });
    };
    source.onmessage = (event) => {
      const first = !pablo.state;
      set(JSON.parse(event.data));
      // A page that is in front when it finds its pi is the one turned to.
      if (first && document.hasFocus()) front();
    };
    // Its pi is gone, or has left the mode. Another may be this app's by now, so it is asked for afresh.
    source.onerror = () => {
      source.close();
      base = null;
      setTimeout(find, LOST);
      set(null);
    };
  }
  find();

  // With more than one Pablo, the one that hears is the one last turned to. A page whose pi is not hearing
  // says when it is turned to: brought to the front, or clicked. A pi that was muted stays muted for that.
  function front() {
    if (pablo.state && pablo.state.hearing === "off" && document.visibilityState === "visible") pablo.say("front");
  }
  addEventListener("focus", front);
  addEventListener("pointerdown", front, true);
  document.addEventListener("visibilitychange", front);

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
  library.src = `${door}/source.js`;
  library.async = true;
  library.onload = () => {
    for (const element of document.querySelectorAll("body *")) pablo.sourceOf(element).catch(() => {});
    library.remove();
  };
  (document.head || document.documentElement).appendChild(library);

  // The toolbar, and the outlines, which lie wherever their elements are.
  const host = document.createElement("pablo-overlay");
  host.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:2147483647;pointer-events:none;";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      @keyframes pulse { 50% { opacity: 0.25; } }
      .mark, .lock { position: fixed; box-sizing: border-box; --tint: 245 158 11; --r: 4px; }
      .mark { opacity: 1; transition: opacity 0.35s ease-out; }
      .mark.written { --tint: 34 197 94; }
      .mark.out { opacity: 0; }
      .lock { display: none; --tint: 59 130 246; }
      .mark::before, .lock::before { content: ""; position: absolute; inset: -4px; box-sizing: border-box; border: 2px solid rgb(var(--tint));
        background: rgb(var(--tint) / 0.1); border-radius: var(--r); transition: border-color 0.2s, background-color 0.2s; }
      .mark:not(.written)::before { animation: glow 2s cubic-bezier(0.4, 0, 0.6, 1) infinite; }
      @keyframes glow { 50% { opacity: 0.5; } }
      .mark::after, .lock::after, .label { font: 11px/16.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: #fff;
        padding: 2px 6px; border-radius: 6px; white-space: nowrap; }
      .mark::after, .lock::after { position: absolute; left: -4px; top: -28px; background: rgb(var(--tint)); transition: background-color 0.2s; }
      .mark.low::after, .lock.low::after { left: 2px; top: 2px; }
      .mark::after { content: "Changing…"; }
      .mark.written::after { content: "✓ Changed"; }
      .lock::after { content: attr(data-label); }
      .margin, .edge, .padding, .point, .label, .num, .edgenum, .radius, .arc, .wide, .tall { position: fixed; box-sizing: border-box; display: none; }
      .margin, .edge, .padding { border: 0 solid; }
      .margin { border-color: rgba(246, 178, 107, 0.66); }
      .edge { border-color: rgba(255, 214, 102, 0.85); }
      .padding { border-color: rgba(147, 196, 125, 0.55); }
      .point { outline: 1px solid #0d99ff; }
      .label { background: #0d99ff; max-width: 90vw; overflow: hidden; text-overflow: ellipsis; }
      .num, .chip { font: 10px/16px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; white-space: nowrap; }
      .num { color: #171717; transform: translate(-50%, -50%); }
      .chip { padding: 0 4px; border-radius: 2px; color: #fff; background: #f24822; }
      .edgenum { color: #171717; background: #ffd666; transform: translate(-50%, -50%); }
      .arc { overflow: visible; fill: none; stroke: #f24822; stroke-width: 1.5; stroke-linecap: round; }
      .wide, .tall { background: #f24822; }
      .wide { height: 1px; }
      .tall { width: 1px; }
      .wide i, .tall i { position: absolute; background: #f24822; }
      .wide i { top: -4px; width: 1px; height: 9px; }
      .tall i { left: -4px; width: 9px; height: 1px; }
      .wide i + i { right: 0; }
      .tall i + i { bottom: 0; }
      .wide .chip { position: absolute; left: 50%; top: 4px; transform: translateX(-50%); }
      .tall .chip { position: absolute; left: 4px; top: 50%; transform: translateY(-50%); }
      .recorder { display: none; position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); pointer-events: auto;
        min-width: 300px; max-width: 80vw; padding: 14px 16px; border-radius: 12px; color: #fff; background: rgba(20, 20, 20, 0.94);
        box-shadow: 0 8px 30px rgba(0, 0, 0, 0.35); font: 13px/1.5 ui-sans-serif, system-ui, sans-serif; }
      .recorder.open { display: block; }
      .recorder .title { font-weight: 600; margin-bottom: 8px; }
      .recorder .keys { display: flex; flex-wrap: wrap; gap: 6px; min-height: 26px; }
      .recorder .key { display: inline-flex; align-items: center; gap: 4px; padding: 2px 4px 2px 9px; border-radius: 6px; background: #3b82f6; }
      .recorder .key button { all: unset; cursor: pointer; padding: 0 5px; border-radius: 4px; opacity: 0.8; }
      .recorder .key button:hover { background: rgba(255, 255, 255, 0.2); opacity: 1; }
      .recorder .pressing { margin: 10px 0; padding: 8px 10px; border: 1px dashed rgba(255, 255, 255, 0.35); border-radius: 8px; color: rgba(255, 255, 255, 0.6); }
      .recorder .pressing.down { color: #fff; border-color: #3b82f6; }
      .recorder .row { display: flex; align-items: center; gap: 8px; }
      .recorder .hint { flex: 1; color: rgba(255, 255, 255, 0.5); font-size: 11px; }
      .recorder .row button { all: unset; cursor: pointer; padding: 4px 12px; border-radius: 6px; background: rgba(255, 255, 255, 0.14); }
      .recorder .row .save { background: #3b82f6; }
      .recorder .row .save[disabled] { opacity: 0.4; cursor: default; }
      .toolbar { display: none; position: fixed; left: 50%; bottom: 16px; z-index: 1; align-items: center; gap: 4px; padding: 4px;
        border-radius: 9999px; font: 14px/20px ui-sans-serif, system-ui, sans-serif; color: oklch(0.205 0 0); background: rgb(255 255 255 / 0.9);
        box-shadow: 0 0 0 1px rgb(0 0 0 / 0.1), 0 1px 3px 0 rgb(0 0 0 / 0.05), 0 1px 2px -1px rgb(0 0 0 / 0.05);
        opacity: 0; visibility: hidden; transform: translate(-50%, 6px); pointer-events: none;
        transition: opacity 0.15s ease-out, transform 0.15s ease-out, visibility 0s 0.15s; }
      .toolbar.there { display: flex; }
      .toolbar.raised { bottom: 60px; }
      .ink { position: fixed; left: 0; top: 0; width: 100vw; height: 100vh; overflow: visible; pointer-events: none; touch-action: none; opacity: 1; }
      .ink.open { pointer-events: auto; cursor: crosshair; }
      .ink.out { opacity: 0; transition: opacity 0.5s ease-out; }
      .ink path { fill: none; stroke: #ec4899; stroke-width: 3; stroke-linecap: round; stroke-linejoin: round; }
      @keyframes shake { 25% { transform: translateX(calc(-50% - 5px)); } 75% { transform: translateX(calc(-50% + 5px)); } }
      button.send { all: unset; box-sizing: border-box; position: fixed; left: 50%; bottom: 16px; z-index: 1; transform: translateX(-50%); display: flex; align-items: center; gap: 6px;
        height: 36px; padding: 0 12px 0 16px; border-radius: 9999px; cursor: pointer; pointer-events: auto; font: 500 14px/20px ui-sans-serif, system-ui, sans-serif; color: #fff; background: #ec4899;
        box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1); }
      button.send[hidden] { display: none; }
      button.send:hover { filter: brightness(0.94); }
      button.send:focus-visible { outline: 2px solid #3b82f6; outline-offset: 2px; }
      button.send.refused { animation: shake 0.3s ease-in-out; }
      button.send svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
      .toolbar.near { opacity: 1; visibility: visible; transform: translate(-50%, 0); pointer-events: auto; transition-delay: 0s; }
      .toolbar { --tone: #9ca3af; }
      .toolbar:has(.light[data-state="working"]) { --tone: #f59e0b; }
      .toolbar:has(.light[data-state="done"]) { --tone: oklch(0.723 0.219 149.579); }
      .toolbar button.status { position: relative; display: flex; align-items: center; align-self: stretch; padding: 0 12px; }
      .toolbar .status[aria-expanded="true"] { background: rgb(0 0 0 / 0.1); }
      .toolbar .status[aria-expanded="true"] .tip { display: none; }
      .toolbar .tip::after { content: attr(data-keys); margin-left: 6px; padding: 0 4px; border-radius: 4px; font-size: 10px; color: rgb(255 255 255 / 0.8); background: rgb(255 255 255 / 0.2); }
      .toolbar .panel { position: absolute; bottom: 100%; left: 50%; width: max(100%, 340px); max-width: 94vw; transform: translateX(-50%); margin-bottom: 8px; overflow: hidden;
        border-radius: 16px; text-align: left; font: 11px/1.625 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; color: #d4d4d4; background: #0c0c0c;
        box-shadow: 0 0 0 1px rgb(255 255 255 / 0.1), 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1); }
      .toolbar .panel .head { display: flex; align-items: center; gap: 6px; padding: 6px 12px; border-bottom: 1px solid rgb(255 255 255 / 0.1); color: #737373; }
      .toolbar .panel .dot { width: 6px; height: 6px; border-radius: 50%; background: var(--tone); }
      .toolbar .panel button.shut { margin: 0 -4px 0 auto; padding: 2px; border-radius: 4px; color: #737373; }
      .toolbar .panel button.shut:hover { color: #fff; background: rgb(255 255 255 / 0.1); }
      .toolbar .panel .shut svg { width: 12px; height: 12px; }
      .toolbar .panel .lines { display: flex; flex-direction: column; gap: 4px; max-height: 220px; padding: 8px 12px; overflow-y: auto; overscroll-behavior: contain; }
      .toolbar .panel .foot { display: flex; justify-content: flex-end; gap: 2px; padding: 4px 8px; border-top: 1px solid rgb(255 255 255 / 0.1); }
      .toolbar .panel .foot[hidden] { display: none; }
      .toolbar .panel .foot button { padding: 1px 8px; border-radius: 9999px; color: #737373; }
      .toolbar .panel .foot button:hover { color: #fff; background: rgb(255 255 255 / 0.1); }
      .toolbar .panel .foot button[aria-checked="true"] { color: #0c0c0c; background: #d4d4d4; }
      .toolbar .panel .line, .toolbar .panel .now { flex: none; padding-left: 14px; white-space: pre-wrap; overflow-wrap: anywhere; color: #a3a3a3; }
      .toolbar .panel .sign { color: #737373; }
      .toolbar .panel [data-kind="asked"] { padding-left: 0; color: #fff; }
      .toolbar .panel [data-kind="outcome"] { color: #fbbf24; }
      .toolbar .panel [data-kind="outcome"][data-ok] { padding-left: 0; color: #4ade80; }
      .toolbar .panel [data-kind="outcome"] .sign { color: inherit; }
      .toolbar .panel [data-level="warning"] { color: #fbbf24; }
      .toolbar .panel [data-kind="trouble"], .toolbar .panel [data-level="error"] { color: #f87171; }
      .toolbar .panel [data-kind="model"] { font-style: italic; }
      .toolbar .panel .now { padding-left: 0; color: #fff; }
      .toolbar .panel .now[data-state="working"] { padding-left: 14px; color: #f59e0b; }
      .toolbar .panel .cursor { display: inline-block; width: 6px; height: 12px; margin-left: 6px; vertical-align: -2px; background: #d4d4d4; animation: pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite; }
      .toolbar .light { width: 8px; height: 8px; border-radius: 50%; background: var(--tone); }
      .toolbar .light[data-state="working"] { animation: pulse 0.9s ease-in-out infinite; }
      .toolbar .tip { position: absolute; bottom: 100%; left: 16px; transform: translateX(-50%); margin-bottom: 8px; padding: 4px 8px; border-radius: 6px; white-space: nowrap;
        font-size: 12px; line-height: 16px; color: #fff; background: var(--tone); box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1);
        opacity: 0; pointer-events: none; transition: opacity 0.15s cubic-bezier(0.4, 0, 0.2, 1); }
      .toolbar .status:hover .tip { opacity: 1; }
      .toolbar .rule { width: 1px; height: 16px; background: rgb(0 0 0 / 0.15); }
      .toolbar .group { display: flex; align-items: center; gap: 4px; }
      .toolbar [hidden] { display: none; }
      .toolbar button { all: unset; box-sizing: border-box; cursor: pointer; padding: 6px 8px; border-radius: 9999px; color: oklch(0.205 0 0 / 0.7); }
      .toolbar button:hover { color: oklch(0.205 0 0); background: rgb(0 0 0 / 0.1); }
      .toolbar button:active { background: rgb(0 0 0 / 0.15); }
      .toolbar button:focus-visible { outline: 2px solid #3b82f6; outline-offset: 1px; }
      .toolbar .tools { position: relative; display: flex; align-items: center; gap: 4px; border-radius: 9999px; background: rgb(0 0 0 / 0.05); }
      .toolbar .pill { position: absolute; top: 0; bottom: 0; left: 0; width: 32px; border-radius: 9999px; background: #3b82f6;
        transform: translateX(calc(var(--at, 0) * 36px)); transition: transform 0.2s ease-out; }
      .toolbar [role="radio"] { position: relative; transition: color 0.2s; }
      .toolbar [role="radio"][aria-checked="true"], .toolbar [role="radio"][aria-checked="true"]:hover { color: #fff; background: none; }
      .toolbar .group { position: relative; }
      .toolbar .hint { position: absolute; bottom: 100%; left: 50%; transform: translateX(-50%); margin-bottom: 8px; display: flex; align-items: center; gap: 6px;
        padding: 4px 8px; border-radius: 6px; white-space: nowrap; font-size: 12px; line-height: 16px; color: #fff; background: oklch(0.205 0 0);
        box-shadow: 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1); opacity: 0; pointer-events: none; transition: opacity 0.15s cubic-bezier(0.4, 0, 0.2, 1); }
      .toolbar .group:has(button:hover) .hint { opacity: 1; }
      .toolbar kbd { padding: 0 4px; border-radius: 4px; font: 10px/16px ui-sans-serif, system-ui, sans-serif; color: rgb(255 255 255 / 0.7); background: rgb(255 255 255 / 0.15); }
      .toolbar [data-tool="end"] { color: #fff; background: oklch(0.637 0.237 25.331); }
      .toolbar [data-tool="end"]:hover { color: #fff; background: oklch(0.577 0.245 27.325); }
      .toolbar [data-tool="end"]:active { background: oklch(0.505 0.213 27.518); }
      .toolbar svg { display: block; width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
      .toolbar [data-tool="redo"] svg { transform: scaleX(-1); }
      .toolbar .struck { display: none; }
      .toolbar :is([data-tool="voice"], [data-tool="computer"])[aria-pressed="true"] svg { color: oklch(0.637 0.237 25.331); }
      .toolbar [aria-pressed="true"] .struck { display: inline; }
      @media (prefers-color-scheme: dark) {
        .toolbar { color: #fff; background: oklch(0.205 0 0 / 0.9); box-shadow: 0 0 0 1px rgb(255 255 255 / 0.1), 0 1px 3px 0 rgb(0 0 0 / 0.05), 0 1px 2px -1px rgb(0 0 0 / 0.05); }
        .toolbar .rule { background: rgb(255 255 255 / 0.2); }
        .toolbar button { color: rgb(255 255 255 / 0.8); }
        .toolbar button:hover { color: #fff; background: rgb(255 255 255 / 0.15); }
        .toolbar button:active { background: rgb(255 255 255 / 0.25); }
        .toolbar [data-tool="end"], .toolbar [data-tool="end"]:hover { color: #fff; }
        .toolbar .tools { background: rgb(255 255 255 / 0.1); }
        .toolbar .status[aria-expanded="true"] { background: rgb(255 255 255 / 0.15); }
        .toolbar .hint { color: oklch(0.205 0 0); background: #fff; }
        .toolbar .hint kbd { color: oklch(0.205 0 0 / 0.6); background: rgb(0 0 0 / 0.1); }
      }
      @media (prefers-reduced-motion: reduce) { .toolbar .light, .toolbar .cursor, .mark::before { animation: none !important; } .toolbar, .toolbar .tip, .toolbar .hint, .toolbar .pill, .ink.out { transition: none; } button.send.refused { animation: none; } }
    </style>
    <div class="margin"></div><div class="edge"></div><div class="padding"></div><div class="point"></div>
    <span class="num"></span><span class="chip edgenum"></span><svg class="arc"><path /></svg><span class="chip radius"></span>
    <div class="wide"><i></i><i></i><span class="chip"></span></div><div class="tall"><i></i><i></i><span class="chip"></span></div>
    <div class="label"></div>
    <div class="recorder" role="dialog" aria-label="Keys to hold for pointing">
      <div class="title">Keys to hold for pointing</div>
      <div class="keys"></div>
      <div class="pressing"></div>
      <div class="row"><span class="hint">Enter saves, Escape closes</span><button class="cancel">Cancel</button><button class="save">Save</button></div>
    </div>
    <svg class="ink" aria-hidden="true"></svg>
    <button type="button" class="send" aria-label="Send what is drawn" hidden>Send<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 4v7a4 4 0 0 1-4 4H4" /><path d="m9 10-5 5 5 5" /></svg></button>
    <div class="toolbar" role="toolbar" aria-label="Pablo">
      <div class="panel" role="log" aria-label="What Pablo is doing" hidden>
        <div class="head"><span class="dot"></span>pi · pablo<button type="button" class="shut" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12" /><path d="M18 6 6 18" /></svg></button></div>
        <div class="lines"><div class="now"></div></div>
        <div class="foot" role="radiogroup" aria-label="Model" hidden></div>
      </div>
      <button type="button" class="status" data-tool="status" aria-expanded="false"><span class="light"></span><span class="tip" role="tooltip"></span></button>
      <span class="tools" role="radiogroup" aria-label="Tool"><span class="pill"></span>
        <span class="group"><button type="button" role="radio" data-tool="point" aria-label="Point" aria-checked="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3l7 17 2.5-7.5L21 10z" /></svg></button></span>
        <span class="group"><button type="button" role="radio" data-tool="inspect" aria-label="Inspect" aria-checked="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12.034 12.681a.498.498 0 0 1 .647-.647l9 3.5a.5.5 0 0 1-.033.943l-3.444 1.068a1 1 0 0 0-.66.66l-1.067 3.443a.5.5 0 0 1-.943.033z" /><path d="M21 11V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6" /></svg></button></span>
        <span class="group"><button type="button" role="radio" data-tool="pencil" aria-label="Pencil" aria-checked="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></svg></button></span>
      </span>
      <span class="group"><button type="button" data-tool="voice" aria-label="Mute" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v1a7 7 0 0 0 14 0v-1" /><path d="M12 18v4" /><path class="struck" d="M3 3l18 18" /></svg></button></span>
      <span class="group"><button type="button" data-tool="computer" aria-label="Hear the computer" aria-pressed="false"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8" /><path d="M12 17v4" /><path class="struck" d="M3 3l18 18" /></svg></button></span>
      <span class="group"><span class="rule"></span><button type="button" data-tool="undo" aria-label="Undo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg></button></span>
      <span class="group" hidden><button type="button" data-tool="redo" aria-label="Redo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></svg></button></span>
      <span class="group"><button type="button" data-tool="end" aria-label="End"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12" /><path d="M18 6 6 18" /></svg></button></span>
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

  // Pointing. Nothing of it shows, and nothing of the page's is touched, until it is on. What is under the
  // pointer then has a thin box around it, rounded as it is, and a label saying what it is. What else shows
  // is the measure of the part of it the pointer is on. In the middle: its width and its height. On its
  // padding: the padding tinted, and that side's size. On its border: the border tinted, and its thickness.
  // Near a corner: how round that corner is. And gone out into its margin, it is still what is pointed at:
  // the margin is tinted, with that side's size. What is pointed at is said to pi each time it changes, with
  // where it is written, so that "this" can be understood.
  //
  // Pointing is one of the tools, of which one is on at a time: with Point nothing of this shows and the
  // page is the app's, and Inspect is pointing. There are two ways to have it on. A key held on this page:
  // the tool is Inspect while it is held, and when it is let go the tool is the one before, nothing is pointed
  // at any more and the page is the app's again. Or Inspect chosen, on the toolbar, with its keys, or by pi or
  // any other program flipping the switch (`state.pointing`): then it is on until another tool is chosen,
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
  const [marginBox, edgeBox, paddingBox, pointBox, label, num, edgeNum, radiusNum, arc, wide, tall] =
    ["margin", "edge", "padding", "point", "label", "num", "edgenum", "radius", "arc", "wide", "tall"].map((name) => root.querySelector(`.${name}`));
  /** All that is drawn for what the pointer is over. */
  const drawn = [marginBox, edgeBox, paddingBox, pointBox, label, num, edgeNum, radiusNum, arc, wide, tall];
  let pointing = false;
  /** Pointing was begun with the key on this page. */
  let keyed = false;
  /** A recorded key, or several recorded as one, is held now. */
  let aiming = false;
  /** The key was let go and pi has yet to say pointing is off: nothing shows meanwhile. */
  let ending = false;
  /** Where the pointer last was, or null before it has moved. */
  let lastAt = null;
  /** Pointing is on, or has been asked for from here and pi has yet to say so. */
  const live = () => !ending && (pointing || aiming);
  /** What was last asked of the switch: what is said to pi waits for it, so pi hears them in order. */
  let switched = Promise.resolve();
  const turn = (tool) => (switched = switched.then(() => (base ? fetch(`${base}/tool`, { method: "POST", body: JSON.stringify({ tool }) }) : undefined)).catch(() => {}));
  /** The tools, in the order the toolbar has them. */
  const TOOLS = ["point", "inspect", "pencil"];
  /** The tool pi says is on. */
  const toolNow = () => (pablo.state && pablo.state.pointing ? "inspect" : pablo.state && pablo.state.pencil ? "pencil" : "point");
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
    for (const lock of locks) lock.mark.style.display = "none";
    if (!live()) return;
    for (const lock of locks) {
      const rect = lock.element.getBoundingClientRect();
      put(lock.mark, rect.left, rect.top, rect.width, rect.height);
      lock.mark.style.setProperty("--r", around(roundingOf(lock.element, rect)));
      lock.mark.dataset.label = `${labelOf(lock.element)} · locked`;
      lock.mark.classList.toggle("low", rect.top < ROOM);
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
    const zone = !TINTS ? "" : far[side] < 0 ? "margin" : border[side] > 0 && far[side] <= border[side] + 1 ? "border" : far[side] <= border[side] + padding[side] ? "padding" : "middle";
    /** Puts a number in the middle of a band along the nearest side, this far in from that edge. */
    const number = (part, words, inward, along = 0.5) => {
      part.textContent = words;
      part.style.display = "block";
      part.style.left = `${side === 1 ? rect.right - inward : side === 3 ? rect.left + inward : rect.left + rect.width / 2}px`;
      part.style.top = `${side === 0 ? rect.top + inward : side === 2 ? rect.bottom - inward : rect.top + rect.height * along}px`;
    };
    /** Draws a band inside these edges, as wide on each side as given. */
    const band = (part, out, widths, round) => {
      put(part, rect.left - out[3], rect.top - out[0], rect.width + out[1] + out[3], rect.height + out[0] + out[2]);
      part.style.borderWidth = widths.map((width) => `${width}px`).join(" ");
      part.style.borderRadius = round;
    };
    if (zone === "margin") {
      band(marginBox, margin, margin, radius(margin[0]));
      if (margin[side] > 0) number(num, Math.round(margin[side]), -margin[side] / 2);
    }
    if (zone === "border") {
      band(edgeBox, [0, 0, 0, 0], border, radius(0));
      number(edgeNum, `border ${Math.round(border[side])}`, border[side] / 2, 0.3);
    } else {
      put(pointBox, rect.left, rect.top, rect.width, rect.height);
      pointBox.style.borderRadius = radius(0);
    }
    if (zone === "padding") {
      band(paddingBox, border.map((width) => -width), padding, radius(-border[0]));
      if (padding[side] > 0) number(num, Math.round(padding[side]), border[side] + padding[side] / 2);
    }
    if (zone === "middle") {
      put(wide, rect.left, rect.bottom + 24, rect.width, 1);
      wide.lastElementChild.textContent = Math.round(rect.width);
      put(tall, rect.right + 24, rect.top, 1, rect.height);
      tall.lastElementChild.textContent = Math.round(rect.height);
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
      radiusNum.textContent = r;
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
      locks.push({ element, mark, tag: element.tagName.toLowerCase(), text: wordsOf(element), box: element.getBoundingClientRect() });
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
  const drawnInto = () => (drawing() ? { file: pablo.state.file, ...pablo.state.at } : null);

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
    const source = await pablo.sourceOf(element).catch(() => null);
    if (source && source.filePath) {
      record.file = source.filePath;
      const ahead = [drawn, drawnInto()].some((into) => into && sameFile(source.filePath, into));
      if (source.lineNumber && !ahead) {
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
  /** Says to pi what is now pointed at, if that is not what was last said: all that is locked, then what the pointer is over. */
  async function tell() {
    clearTimeout(resting);
    const mine = ++tellings;
    const over = live() && HOVER_COUNTS && aimed && aimed.isConnected && !lockOf(aimed) ? aimed : null;
    const elements = live() ? locks.map((lock) => lock.element).filter((element) => element.isConnected) : [];
    const all = await Promise.all([...elements, ...(over ? [over] : [])].map(recordOf));
    if (over) all.at(-1).hover = true;
    const record = all.length ? { all } : { none: true };
    const saying = JSON.stringify(record);
    await switched;
    if (mine !== tellings || !live() || saying === lastSaid) return;
    lastSaid = saying;
    pablo.say("pointed", record);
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
  pablo.follow(() => {
    const now = drawing();
    if (wasDrawn && !now && (locks.length || aimed)) tellSoon(250);
    wasDrawn = now;
  });
  pablo.follow((state) => {
    const on = Boolean(state && state.pointing);
    if (on === pointing) return;
    pointing = on;
    // Switched off, from anywhere, nothing is pointed at. Switched on from elsewhere, it starts afresh.
    if (!on) keyed = aiming = ending = false;
    if (!keyed) clear();
    if (on) pointWatcher.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    else pointWatcher.disconnect();
    drawPoint();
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
  for (const kind of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "auxclick", "contextmenu"]) {
    addEventListener(kind, (event) => {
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
    aiming = keyed = true;
    ending = false;
    clear();
    aimed = lastAt ? under(...lastAt) : null;
    turn("inspect");
    flash();
    drawPoint();
    if (HOVER_COUNTS) tellSoon();
  }
  /** The key is let go: the tool is the one before, and nothing stays pointed at or locked. */
  function stop() {
    aiming = keyed = false;
    ending = true;
    clear();
    tellings += 1;
    turn(before);
    flash();
    drawPoint();
  }
  /** Inspect is chosen while the key is held: it stays on when the key is let go, with what is kept. */
  function stay() {
    aiming = keyed = false;
    flash();
  }

  // The shortcuts. Each is Option with a key, known by the key's place on the keyboard, since a Mac types
  // another letter for a key held with Option. They are the page's own only while pi is there. Undo and redo
  // are the keys they are everywhere, and stay a field's own while something is typed into it.
  const SHORTCUTS = { KeyV: "point", KeyI: "inspect", KeyP: "pencil", KeyM: "voice", KeyC: "computer", KeyL: "panel", Escape: "end" };
  /** Whether a key was pressed in something of the page's that is typed into. */
  function typing(event) {
    const at = event.composedPath()[0];
    return at instanceof Element && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName));
  }
  /** What a key pressed asks for, or null when it is no shortcut. */
  function shortcutOf(event) {
    if (!pablo.state) return null;
    if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      // With the key held and something kept, Escape lets go of what is kept, as it does with no key held.
      if (event.code === "Escape" && aiming && locks.length) return null;
      return SHORTCUTS[event.code] || null;
    }
    const command = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
    if (command && !event.altKey && event.code === "KeyZ" && !typing(event)) return event.shiftKey ? "redo" : "undo";
    return null;
  }
  /** Does what a shortcut asks. A tool the key held has already gone to is not asked for again. */
  function act(name, turned) {
    const state = pablo.state;
    if (TOOLS.includes(name)) {
      if (!turned) turn(name);
      return flash();
    }
    // Whether the status panel is open is the page's own: pi is not asked.
    if (name === "panel") return openPanel(!panelOpen);
    // A pi with no hearing has no microphone to switch, and no computer to hear.
    if (name === "voice" && state.hearing === "none") return;
    if (name === "computer" && (state.hearing === "none" || !state.computer)) return;
    pablo.say(name);
  }
  /** A key that says it is held when it is not, since its letting go was not seen, is taken as let go. */
  function settle(event) {
    for (const [flag, name] of [["altKey", "Alt"], ["ctrlKey", "Control"], ["shiftKey", "Shift"], ["metaKey", "Meta"]]) {
      if (!event[flag]) for (const side of ["Left", "Right"]) down.delete(name + side);
    }
  }
  addEventListener("keydown", (event) => {
    if (recording) return recordDown(event);
    settle(event);
    const short = shortcutOf(event);
    // With the pencil on and ink on the page, Enter sends it and Escape rubs it out. In a field they are the field's.
    if (!short && inked() && !typing(event) && !event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey && (event.key === "Enter" || event.key === "Escape")) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      return void (event.key === "Enter" ? sendInk() : wipe());
    }
    // While pointing, these three steer it, and are no part of the keys held.
    if (!short && live() && ["Escape", "ArrowUp", "ArrowDown"].includes(event.key)) {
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
    const match = Boolean(pablo.state) && matched();
    /** The key held has already gone to the tool a shortcut asks for. */
    let turned = false;
    // With Inspect chosen and no key held, the key changes nothing.
    if (match && !aiming && !event.repeat && !(pointing && !keyed)) begin();
    // Another key pressed with it means something else was meant: nothing is pointed at. Unless it is the
    // key for Inspect, which then stays; and the key for another tool is the tool to go back to.
    else if (!match && aiming) {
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
    if (aiming && !matched()) stop();
  }, true);
  // Keys let go while the page is not looked at are not seen: all are taken as let go.
  addEventListener("blur", () => {
    down.clear();
    pressed.clear();
    chord.length = 0;
    if (aiming) stop();
  });

  // The recorder: the keys there are, each to be taken out; a place that shows what is being pressed, which
  // is added when it is let go; and saving, which gives them to pi to keep. Nothing is kept until it is saved.
  const panel = root.querySelector(".recorder");
  const listed = panel.querySelector(".keys");
  const pressing = panel.querySelector(".pressing");
  const saveButton = panel.querySelector(".save");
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
  pablo.follow((state) => {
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
    if (aiming) stop();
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
  const bar = root.querySelector(".toolbar");
  const light = bar.querySelector(".light");
  const tip = bar.querySelector(".tip");
  const toolOf = (name) => bar.querySelector(`[data-tool="${name}"]`);
  /** The pointer is near the bottom of the page. */
  let near = false;
  /** How long the toolbar shows after a key changed the tool, in milliseconds: long enough to see which is on. */
  const FLASH = 1500;
  let flashing = 0;
  // It stays up while the pencil is the tool: what is drawn is sent from beside it.
  const showBar = () => bar.classList.toggle("near", near || flashing !== 0 || panelOpen || toolNow() === "pencil");
  /** Shows the toolbar for a moment, wherever the pointer is. */
  function flash() {
    clearTimeout(flashing);
    flashing = setTimeout(() => {
      flashing = 0;
      showBar();
    }, FLASH);
    showBar();
  }
  // Each tool has a tip above it: its name and its keys.
  const OPTION = mac ? "⌥" : "Alt+";
  const COMMAND = mac ? "⌘" : "Ctrl+";
  const SHIFT = mac ? "⇧" : "Shift+";
  const HINTS = { point: ["Point", `${OPTION}V`], inspect: ["Inspect", `${OPTION}I`], pencil: ["Pencil", `${OPTION}P`], voice: ["Microphone", `${OPTION}M`], computer: ["Hear the computer", `${OPTION}C`],
    undo: ["Undo", `${COMMAND}Z`], redo: ["Redo", `${SHIFT}${COMMAND}Z`], end: ["End Pablo", `${OPTION}Esc`] };
  for (const [name, [words, keys]] of Object.entries(HINTS)) {
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.setAttribute("role", "tooltip");
    const key = document.createElement("kbd");
    key.textContent = keys;
    hint.append(words, key);
    toolOf(name).before(hint);
  }
  addEventListener("pointermove", (event) => {
    const now = innerHeight - event.clientY <= NEAR;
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
  pablo.follow((state) => {
    bar.classList.toggle("there", Boolean(state));
    if (!state) return;
    light.dataset.state = state.working ? "working" : state.line ? "done" : "idle";
    tip.textContent = state.working ? "Working" : state.line || "Pablo";
    toolOf("status").setAttribute("aria-label", `Pablo: ${tip.textContent}`);
    // The switch: the one tool that is on, and the pill behind it.
    for (const name of TOOLS) toolOf(name).setAttribute("aria-checked", String(name === toolNow()));
    bar.querySelector(".tools").style.setProperty("--at", TOOLS.indexOf(toolNow()));
    showBar();
    // A pi with no hearing has no microphone to switch.
    toolOf("voice").parentElement.hidden = state.hearing === "none";
    toolOf("voice").setAttribute("aria-pressed", String(state.hearing === "off"));
    toolOf("voice").setAttribute("aria-label", state.hearing === "off" ? "Unmute" : "Mute");
    // The computer's own sound is heard only when asked for, and where there is no way to hear it there is no tool.
    toolOf("computer").parentElement.hidden = state.hearing === "none" || !state.computer;
    // Struck through in red while it is not heard, as the microphone is while it is off.
    toolOf("computer").setAttribute("aria-pressed", String(state.computer !== "on"));
    toolOf("computer").setAttribute("aria-label", state.computer === "on" ? "Stop hearing the computer" : "Hear the computer");
    toolOf("redo").parentElement.hidden = !state.redo;
  });
  for (const name of TOOLS) toolOf(name).addEventListener("click", () => turn(name));
  for (const name of ["voice", "computer", "undo", "redo", "end"]) toolOf(name).addEventListener("click", () => pablo.say(name));

  // The status panel: a small terminal over the toolbar, opened with the light or Option L. It shows the
  // lines pi sends: what was asked, each tool of the model's as it began, what changed as worked out from
  // the files, what the mode says in the terminal, and words of the model's own, marked as that. Its last
  // line counts the seconds while pi says it is working. It never says a change is on the page: pi does not
  // know that. Whether it is open is this page's own, kept through a reload, and pi is not asked. Its footer
  // offers the models there are to pick from.
  /** The most lines shown. */
  const MOST_LINES = 200;
  /** Where the page keeps whether the panel is open, for when it is loaded afresh. */
  const PANEL_KEPT = "__pablo_panel";
  const logPanel = bar.querySelector(".panel");
  const linesBox = logPanel.querySelector(".lines");
  const nowLine = logPanel.querySelector(".now");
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
    const working = Boolean(pablo.state && pablo.state.working);
    nowLine.dataset.state = working ? "working" : "idle";
    if (working) nowLine.textContent = `Working… ${Math.max(0, Math.floor((Date.now() - since) / 1000))}s`;
    else nowLine.innerHTML = '<span class="sign">&gt;</span><span class="cursor"></span>';
  }
  pablo.follow((state) => {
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
  // The model picker, in the panel's footer: the models pi offers, with the one in use filled. A click asks
  // pi for another, and the filled one moves only when pi says the model changed.
  const foot = logPanel.querySelector(".foot");
  let offeredAs = "";
  pablo.follow((state) => {
    const model = state && state.model && Array.isArray(state.model.choices) ? state.model : null;
    const now = JSON.stringify(model);
    if (now === offeredAs) return;
    offeredAs = now;
    foot.hidden = !model;
    foot.textContent = "";
    for (const choice of model ? model.choices : []) {
      const button = document.createElement("button");
      button.type = "button";
      button.setAttribute("role", "radio");
      button.dataset.model = String(choice.id);
      button.setAttribute("aria-checked", String(choice.id === model.now));
      button.textContent = String(choice.label);
      button.addEventListener("click", () => {
        if (button.getAttribute("aria-checked") !== "true") pablo.say("model", { id: choice.id });
      });
      foot.append(button);
    }
  });
  toolOf("status").addEventListener("click", () => openPanel(!panelOpen));
  logPanel.querySelector(".shut").addEventListener("click", () => openPanel(false));
  tip.dataset.keys = `${OPTION}L`;
  openPanel(panelOpen);

  // The pencil: with it on, a drag on the page draws a note in ink, fixed to the window. The ink stays until
  // it is sent or rubbed out. Sending gives pi a picture of the page as the window shows it with the ink on
  // it, and what each stroke was drawn round or on, each as inspecting would say it.
  const INK = "#ec4899";
  /** A stroke shorter than this, in pixels, is a slip of the hand and not kept. */
  const SHORTEST = 4;
  /** The longer side of the picture sent, at most, in pixels: more than this a model is not shown anyway. */
  const LONGEST = 1568;
  /** The most things said to be drawn over, in all. */
  const MOST_DRAWN = 12;
  /** How long the picture may take, in milliseconds, before the drawing goes without it. */
  const PICTURE_WAIT = 4000;
  const inkLayer = root.querySelector(".ink");
  const sendButton = root.querySelector(".send");
  /** The strokes there are: the places each went through, in the window, and the line drawn for it. */
  let strokes = [];
  /** The stroke being drawn, or null. */
  let pen = null;
  let sending = false;
  const pencilOn = () => toolNow() === "pencil";
  /** The pencil is on and there is ink: there is something to send. */
  const inked = () => pencilOn() && strokes.length > 0 && !sending;
  const lengthOf = (points) => points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point[0] - points[i][0], point[1] - points[i][1]), 0);
  const pathOf = (points) => points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join("");
  function drawInk() {
    inkLayer.classList.toggle("open", pencilOn());
    const ready = pencilOn() && strokes.length > 0;
    sendButton.hidden = !ready;
    bar.classList.toggle("raised", ready);
  }
  /** Rubs out all the ink. */
  function wipe() {
    for (const stroke of strokes) stroke.path.remove();
    strokes = [];
    drawInk();
  }
  pablo.follow((state) => {
    // With pi gone there is nobody to send the ink to.
    if (!state) wipe();
    if (state && state.pencil) getReady();
    drawInk();
  });
  /** Whether something happened on the ink, and not on the toolbar or the page. */
  const onInk = (event) => {
    const first = event.composedPath()[0];
    return first === inkLayer || (first instanceof Element && first.parentNode === inkLayer);
  };
  function lift() {
    if (!pen) return;
    if (lengthOf(pen.points) < SHORTEST) pen.path.remove();
    else strokes.push(pen);
    pen = null;
    drawInk();
  }
  // What happens on the ink is the pencil's alone: it is heard first, here, and the page's own code is told nothing of it.
  const INK_HEARS = {
    pointerdown(event) {
      if (event.button !== 0 || !pencilOn()) return;
      inkLayer.classList.remove("out");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      pen = { points: [[event.clientX, event.clientY]], path };
      inkLayer.append(path);
      inkLayer.setPointerCapture(event.pointerId);
    },
    pointermove(event) {
      if (!pen) return;
      pen.points.push([event.clientX, event.clientY]);
      pen.path.setAttribute("d", pathOf(pen.points));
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
  function overOf(points) {
    const long = lengthOf(points);
    const xs = points.map((point) => point[0]);
    const ys = points.map((point) => point[1]);
    const box = { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
    const gap = Math.hypot(points[0][0] - points.at(-1)[0], points[0][1] - points.at(-1)[1]);
    const found = new Set();
    if (gap < long * 0.2 && box.right - box.left > 16 && box.bottom - box.top > 16) {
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
      if (fresh.length) marks.push({ how, all: await Promise.all(fresh.map(recordOf)) });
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
  /** The picture: what the window shows of the page, with the ink on it and nothing of this layer's. Null when it cannot be made. */
  async function pictureOf() {
    const [wide, tall] = [innerWidth, innerHeight];
    if (!wide || !tall) return null;
    const copy = document.documentElement.cloneNode(true);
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
      else if (element instanceof HTMLSelectElement) [...twin.options].forEach((option, at) => (at === element.selectedIndex ? option.setAttribute("selected", "") : option.removeAttribute("selected")));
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
    for (const gone of copy.querySelectorAll("script, noscript, link, style, template, iframe, object, embed, pablo-overlay, base, meta")) gone.remove();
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
    const scale = Math.min(1, LONGEST / Math.max(wide, tall));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(wide * scale);
    canvas.height = Math.round(tall * scale);
    const draw = canvas.getContext("2d");
    // Behind everything is the page's own colour, which a browser spreads over the whole window.
    const clear = (colour) => !colour || colour === "transparent" || /^rgba\(.*,\s*0\)$/.test(colour);
    const ground = [getComputedStyle(document.documentElement).backgroundColor, document.body && getComputedStyle(document.body).backgroundColor].find((colour) => !clear(colour));
    draw.fillStyle = ground || "#fff";
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.drawImage(image, 0, 0, canvas.width, canvas.height);
    draw.strokeStyle = INK;
    draw.lineWidth = Math.max(2, 3 * scale);
    draw.lineCap = draw.lineJoin = "round";
    for (const stroke of strokes) {
      draw.beginPath();
      stroke.points.forEach(([x, y], i) => (i ? draw.lineTo(x * scale, y * scale) : draw.moveTo(x * scale, y * scale)));
      draw.stroke();
    }
    return canvas.toDataURL("image/jpeg", 0.8);
  }
  /** Sends what is drawn to pi. Taken, the ink fades away. Not taken, it stays to be sent again, and the button says no. */
  async function sendInk() {
    if (!inked()) return;
    sending = true;
    const [marks, picture] = await Promise.all([marksOf().catch(() => []), waited(pictureOf().catch(() => null), PICTURE_WAIT)]);
    const taken = base !== null && await fetch(`${base}/draw`, { method: "POST", body: JSON.stringify({ picture, marks }) }).then((answer) => answer.ok, () => false);
    sending = false;
    if (!taken) {
      sendButton.classList.remove("refused");
      void sendButton.offsetWidth;
      sendButton.classList.add("refused");
      return drawInk();
    }
    const sent = strokes;
    strokes = [];
    drawInk();
    inkLayer.classList.add("out");
    setTimeout(() => {
      for (const stroke of sent) stroke.path.remove();
      if (!pen) inkLayer.classList.remove("out");
    }, 500);
  }
  sendButton.addEventListener("click", sendInk);

  const mount = () => document.documentElement.appendChild(host);
  if (document.documentElement) mount();
  else document.addEventListener("DOMContentLoaded", mount);
})();
