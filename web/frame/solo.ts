// Showing one component on its own.
//
// A project's page shows a whole screen. When the designer picks a component
// to work on, this pulls it out: everything else on the page is hidden and the
// component is moved to the middle, on a plain surface. It is still the real,
// live component, with the props, state and styles the app gives it. Nothing
// is rebuilt and no preview file is written: the rest of the page is only
// hidden, and the component is only shifted with a transform.
//
// Finding which elements a file draws is the one thing here that depends on
// the framework. Each framework's development build remembers it in its own
// way, so each has a small finder. With none that matches, nothing is hidden.

type Post = (message: Record<string, unknown>) => void;

const ON = "data-pablo-solo";
const ROOT = "data-pablo-solo-root";
const PATH = "data-pablo-solo-path";
/** Room kept clear around a component too large to centre. */
const EDGE = 32;

// -- finders ------------------------------------------------------------------------------

type Fiber = {
  type?: unknown;
  stateNode?: unknown;
  child?: Fiber | null;
  sibling?: Fiber | null;
  return?: Fiber | null;
};

const fiberOf = (element: Element): Fiber | null => {
  for (const key of Object.keys(element)) {
    if (key.startsWith("__reactFiber$")) return (element as unknown as Record<string, Fiber>)[key];
  }
  return null;
};

/** The name a React component was written with, through memo and forwardRef wrappers. */
const reactName = (type: unknown): string => {
  if (typeof type === "function") {
    const component = type as { displayName?: string; name?: string };
    return component.displayName || component.name || "";
  }
  if (type && typeof type === "object") {
    const wrapped = type as { displayName?: string; render?: unknown; type?: unknown };
    return wrapped.displayName || reactName(wrapped.render) || reactName(wrapped.type);
  }
  return "";
};

/** React: the first component with one of these names, and the elements it renders. */
function reactRoots(names: Set<string>): Element[] {
  let fiber: Fiber | null = null;
  for (const element of document.body.querySelectorAll("*")) {
    fiber = fiberOf(element);
    if (fiber) break;
  }
  if (!fiber) return [];
  while (fiber.return) fiber = fiber.return;
  // The tree that is on screen, not the one React keeps for its next render.
  fiber = (fiber.stateNode as { current?: Fiber } | null)?.current ?? fiber;

  const pending: Fiber[] = [fiber];
  let found: Fiber | null = null;
  for (let steps = 0; pending.length && steps < 200_000; steps++) {
    const next = pending.pop()!;
    if (typeof next.type !== "string" && names.has(reactName(next.type))) {
      found = next;
      break;
    }
    // The sibling goes in first so the child comes out first: document order.
    if (next.sibling) pending.push(next.sibling);
    if (next.child) pending.push(next.child);
  }
  if (!found) return [];

  const roots: Element[] = [];
  const collect = (first: Fiber | null | undefined) => {
    for (let node = first; node; node = node.sibling) {
      if (node.stateNode instanceof Element) roots.push(node.stateNode);
      else collect(node.child);
    }
  };
  collect(found.child);
  return roots;
}

type VueInstance = {
  type?: { __file?: string };
  parent?: VueInstance | null;
  subTree?: { el?: unknown };
};

/** Vue: the first component written in this file. */
function vueRoots(file: string): Element[] {
  for (const element of document.body.querySelectorAll("*")) {
    let instance = (element as unknown as { __vueParentComponent?: VueInstance }).__vueParentComponent;
    for (; instance; instance = instance.parent ?? undefined) {
      if (instance.type?.__file?.endsWith(file) && instance.subTree?.el instanceof Element) return [instance.subTree.el];
    }
  }
  return [];
}

/** Svelte: the outermost elements written in this file, for its first use. */
function svelteRoots(file: string): Element[] {
  const from = (element: Element | null) =>
    (element as unknown as { __svelte_meta?: { loc?: { file?: string } } } | null)?.__svelte_meta?.loc?.file ?? "";
  const mine = (element: Element | null) => {
    const source = from(element);
    return source !== "" && (file.endsWith(source) || source.endsWith(file));
  };
  const first = [...document.body.querySelectorAll("*")].find((element) => mine(element) && !mine(element.parentElement));
  if (!first) return [];
  return [...(first.parentElement?.children ?? [first])].filter(mine);
}

const find = (names: string[], file: string): Element[] => {
  // Names come most likely first: the file's own component before the helpers it also defines.
  const react = names.map((name) => () => reactRoots(new Set([name])));
  for (const finder of [...react, () => vueRoots(file), () => svelteRoots(file)]) {
    try {
      const roots = finder().filter((element) => element.isConnected);
      if (roots.length) return roots;
    } catch {
      // A framework's internals changed shape. Try the next one.
    }
  }
  return [];
};

// -- showing it alone ----------------------------------------------------------------------

export function setupSolo(post: Post) {
  const style = document.createElement("style");
  // Visibility is inherited, so hiding the body hides the page, and making the
  // component visible again shows it and what is in it, while anything the
  // component itself hides stays hidden.
  style.textContent = `
    html[${ON}], html[${ON}] body { background: var(--pablo-surface, #fff) !important; }
    html[${ON}] body { visibility: hidden !important; }
    html[${ON}] [${ROOT}] { visibility: visible !important; }
    /* Moved out of its place, the component must not be clipped by what holds it. */
    html[${ON}] [${PATH}] { overflow: visible !important; contain: none !important; clip-path: none !important; }
  `;
  document.head.appendChild(style);

  let wanted: { names: string[]; file: string; surface: string } | null = null;
  let roots: Element[] = [];
  let before: string[] = [];
  let shift = { x: 0, y: 0 };
  let told = "";
  let frame = 0;
  let watch = 0;
  let looked = 0;

  const unmark = () => {
    roots.forEach((root, index) => {
      root.removeAttribute(ROOT);
      (root as HTMLElement).style.translate = before[index] ?? "";
    });
    document.querySelectorAll(`[${PATH}]`).forEach((element) => element.removeAttribute(PATH));
    document.documentElement.removeAttribute(ON);
    roots = [];
    before = [];
    shift = { x: 0, y: 0 };
  };

  const tell = (message: Record<string, unknown>) => {
    const key = JSON.stringify(message);
    if (key === told) return;
    told = key;
    post(message);
  };

  const mark = () => {
    if (!wanted) return;
    looked = performance.now();
    unmark();
    roots = find(wanted.names, wanted.file);
    if (!roots.length) {
      tell({ type: "soloed", found: false });
      return;
    }
    before = roots.map((root) => (root as HTMLElement).style.translate);
    for (const root of roots) {
      root.setAttribute(ROOT, "");
      for (let parent = root.parentElement; parent && parent !== document.documentElement; parent = parent.parentElement) {
        parent.setAttribute(PATH, "");
      }
    }
    document.documentElement.style.setProperty("--pablo-surface", wanted.surface);
    document.documentElement.setAttribute(ON, "");
  };

  /** Put the component in the middle, wherever its own layout puts it, and say how large it is. */
  const place = () => {
    if (roots.length) {
      const rects = roots.map((root) => root.getBoundingClientRect());
      const left = Math.min(...rects.map((r) => r.left)) - shift.x;
      const top = Math.min(...rects.map((r) => r.top)) - shift.y;
      const width = Math.max(...rects.map((r) => r.right)) - shift.x - left;
      const height = Math.max(...rects.map((r) => r.bottom)) - shift.y - top;
      // Centred when it fits. When it does not, it starts at the edge and the page scrolls.
      const x = width <= window.innerWidth - EDGE * 2 ? (window.innerWidth - width) / 2 - left : EDGE - (left + window.scrollX);
      const y = height <= window.innerHeight - EDGE * 2 ? (window.innerHeight - height) / 2 - top : EDGE - (top + window.scrollY);
      if (Math.abs(x - shift.x) > 0.5 || Math.abs(y - shift.y) > 0.5) {
        shift = { x, y };
        // `translate` is separate from `transform`, so a transform the component has of its own still applies.
        for (const root of roots) (root as HTMLElement).style.translate = `${x}px ${y}px`;
      }
      tell({ type: "soloed", found: true, width: Math.round(width * 10) / 10, height: Math.round(height * 10) / 10 });
    }
  };

  /** Find the component again when it has gone, then place it. */
  const settle = (now: boolean) => {
    if (!wanted) return;
    // Looking through the page is not free: when the component is not there, look again only now and then.
    const lost = !roots.length || roots.some((root) => !root.isConnected);
    if (lost && (now || roots.length || performance.now() - looked > 600)) mark();
    place();
  };

  /** Keep it in the middle as the page moves under it. */
  const centre = () => {
    frame = 0;
    if (!wanted) return;
    settle(false);
    frame = requestAnimationFrame(centre);
  };

  return {
    /** Show only what `file` draws. `names` are the components it defines, for frameworks that know them by name. */
    show(names: string[], file: string, surface: string) {
      wanted = { names, file, surface };
      told = "";
      mark();
      // Said straight away, not on the next frame: a page in a background tab draws no frames.
      place();
      if (!frame) frame = requestAnimationFrame(centre);
      // For the same reason a timer keeps looking too: a component that appears
      // only once the page has finished starting up is still found in a hidden tab.
      if (!watch) watch = window.setInterval(() => settle(false), 500);
    },
    /** Put the whole page back. */
    clear() {
      wanted = null;
      told = "";
      cancelAnimationFrame(frame);
      frame = 0;
      window.clearInterval(watch);
      watch = 0;
      unmark();
    },
    /** The page changed: the component's elements may be new ones. */
    refresh() {
      settle(true);
      if (wanted && !frame) frame = requestAnimationFrame(centre);
    },
  };
}
