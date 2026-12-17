// Pointing: what the designer's pointer is on, and what they have selected.
//
// Every rendered element knows the source line it was written on (see
// compile.ts). This module watches the pointer, reports the element under it
// to the parent, and draws the outline that shows what "this" means. The
// outline lives outside the design's root and never takes pointer events, so
// the design itself is not changed by being pointed at.
import { CURSORS } from "./cursors";
import { MODES } from "./modes";
import { SOURCE_LINE } from "./source";
import { createMeasurer, show as showSize } from "./measure";
import { ownersOf } from "./owners";
import { createPresence } from "./presence";

export type PointTarget = {
  /** Stable for as long as the same DOM element is on screen. */
  id: number;
  line: number;
  tag: string;
  /** What the element shows: its text, label, placeholder or icon name. */
  text: string;
  /** The source line it was written on. */
  src: string;
  /** Enclosing elements, nearest first. The nearest also says what it shows. */
  path: { line: number; tag: string; text?: string }[];
  /** The words right under the pointer, when the element holds more than those. */
  under?: string;
  /** Its class names, which are usually written in the source as they appear. */
  cls?: string;
  /** Where it sits in the tree, as look.ts names elements. */
  key?: string;
  /** Left, top, width and height in CSS pixels, from the top left of the document. */
  box?: [number, number, number, number];
  /** Its position among the elements rendered from the same line, when a loop repeats it. */
  nth?: number;
  of?: number;
  /** The components that draw it, nearest first, when the framework's development build says. */
  by?: { name?: string; file?: string }[];
};

type Options = {
  root: HTMLElement;
  post: (message: Record<string, unknown>) => void;
  /** The text of a line of the source on screen. */
  sourceLine: (line: number) => string;
  /**
   * Whether elements carry the source line they were written on. They do in
   * Talkman's own canvas. On a page from a real project they do not, and an
   * element is known only by how it looks: its tag, text and class names.
   */
  tagged?: boolean;
};

const ACCENT = "#2f6bff";
const MAX_TEXT = 60;
const MAX_SRC = 160;
const MAX_PATH = 3;

const ids = new WeakMap<Element, number>();
let nextId = 1;

function idOf(element: Element): number {
  let id = ids.get(element);
  if (!id) ids.set(element, (id = nextId++));
  return id;
}

/** Where an element sits in the tree: its position among its parent's elements, from the root down. The same as look.ts gives. */
function keyOf(element: Element, root: Element): string {
  const steps: number[] = [];
  for (let at: Element | null = element; at && at !== root; at = at.parentElement) {
    const parent: Element | null = at.parentElement;
    if (!parent) return "";
    steps.unshift([...parent.children].indexOf(at));
  }
  return steps.join("/");
}

/** Left, top, width and height in CSS pixels from the top left of the document, as look.ts measures. */
function boxOf(element: Element): [number, number, number, number] {
  const rect = element.getBoundingClientRect();
  const round = (value: number) => Math.round(value * 10) / 10;
  return [round(rect.left + window.scrollX), round(rect.top + window.scrollY), round(rect.width), round(rect.height)];
}

const squeeze = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);

/** The name of the icon an <svg> draws, when it says: "lucide lucide-arrow-up" is the arrow-up icon. */
export function iconOf(element: Element): string {
  const icon = /lucide-([a-z0-9-]+)/.exec(element.getAttribute("class") ?? "");
  return icon ? `${icon[1]} icon` : "";
}

/** What an element shows: its words, its placeholder, the name of its icon. */
export function textOf(element: Element): string {
  const label = element.getAttribute("aria-label");
  if (label) return squeeze(label, MAX_TEXT);
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    return squeeze(element.placeholder || element.value, MAX_TEXT);
  }
  // A closed dropdown shows one option, not all of them.
  if (element instanceof HTMLSelectElement) return squeeze(element.selectedOptions[0]?.text ?? "", MAX_TEXT);
  if (element instanceof HTMLImageElement) return squeeze(element.alt, MAX_TEXT);
  if (element instanceof SVGElement) return iconOf(element);
  return squeeze((element as HTMLElement).innerText ?? element.textContent ?? "", MAX_TEXT);
}

export function setupPointer({ root, post, sourceLine, tagged = true }: Options) {
  const selector = `[${SOURCE_LINE}]`;
  let hover: Element | null = null;
  let pin: Element | null = null;
  /** The next click selects instead of reaching the design. */
  let picking = false;
  /** Selecting stays on after a click: pointing is a mode the designer switches on and off. */
  let sticky = false;
  let at: { x: number; y: number } | null = null;
  let posted = "";
  /** Where the selection was written, for finding it again when an edit replaces its element. */
  let pinnedAt: { line: number; index: number; around: string } | null = null;

  // -- what is under the pointer ------------------------------------------------

  const written = (node: EventTarget | null): Element | null => {
    if (!(node instanceof Element)) return null;
    if (!tagged) {
      if (node === root || !root.contains(node)) return null;
      // The shapes inside a drawing are not things a designer points at: the drawing is.
      return node instanceof SVGElement ? (node.ownerSVGElement?.closest("svg:not(svg svg)") ?? node.ownerSVGElement ?? node) : node;
    }
    const element = node.closest(selector);
    return element && root.contains(element) ? element : null;
  };

  /** An element known only by how it looks. */
  const byLooks = (element: Element): PointTarget => {
    const path: PointTarget["path"] = [];
    for (let parent = element.parentElement; parent && parent !== root && path.length < MAX_PATH; parent = parent.parentElement) {
      path.push({ line: 0, tag: parent.tagName.toLowerCase() });
    }
    if (path.length) path[0].text = textOf(element.parentElement!).slice(0, 40);
    const cls = squeeze(element.getAttribute("class") ?? "", MAX_SRC);
    const target: PointTarget = {
      id: idOf(element),
      line: 0,
      tag: element.tagName.toLowerCase(),
      text: textOf(element),
      src: "",
      path,
      key: keyOf(element, root),
      box: boxOf(element),
    };
    if (cls) target.cls = cls;
    // Siblings that look the same are copies of one thing, usually drawn by a loop.
    const alike = [...(element.parentElement?.children ?? [])].filter(
      (e) => e.tagName === element.tagName && e.getAttribute("class") === element.getAttribute("class"),
    );
    if (alike.length > 1) {
      target.nth = alike.indexOf(element) + 1;
      target.of = alike.length;
    }
    // Whether the file being worked on writes this element, or only uses what does.
    const by = ownersOf(element);
    if (by.length) target.by = by;
    return target;
  };

  const describe = (element: Element | null): PointTarget | null => {
    if (!element) return null;
    if (!tagged) return byLooks(element);
    const line = Number(element.getAttribute(SOURCE_LINE));
    const tag = element.tagName.toLowerCase();
    const path: PointTarget["path"] = [];
    for (
      let parent = element.parentElement?.closest(selector);
      parent && root.contains(parent) && path.length < MAX_PATH;
      parent = parent.parentElement?.closest(selector)
    ) {
      path.push({ line: Number(parent.getAttribute(SOURCE_LINE)), tag: parent.tagName.toLowerCase() });
    }
    // An icon or an image has no words of its own: its parent's words say which one it is.
    if (path.length) path[0].text = textOf(element.parentElement!.closest(selector)!).slice(0, 40);
    const target: PointTarget = {
      id: idOf(element),
      line,
      tag,
      text: textOf(element),
      src: sourceLine(line).trim().slice(0, MAX_SRC),
      path,
      key: keyOf(element, root),
      box: boxOf(element),
    };
    const alike = [...root.querySelectorAll(`[${SOURCE_LINE}="${line}"]`)].filter((e) => e.tagName === element.tagName);
    if (alike.length > 1) {
      target.nth = alike.indexOf(element) + 1;
      target.of = alike.length;
    }
    return target;
  };

  const around = (line: number) => `${sourceLine(line - 1)}\n${sourceLine(line + 1)}`;
  const fromLine = (line: number) => [...root.querySelectorAll(`[${SOURCE_LINE}="${line}"]`)];

  const setPin = (element: Element | null) => {
    pin = element;
    if (!element || !tagged) {
      pinnedAt = null;
      return;
    }
    const line = Number(element.getAttribute(SOURCE_LINE));
    pinnedAt = { line, index: fromLine(line).indexOf(element), around: around(line) };
  };

  /**
   * An edit can swap the selected element for a new one (another icon, another
   * tag) written on the same line. Follow it there, but only when the lines
   * either side are untouched: otherwise that line number now means something else.
   */
  const keepPin = () => {
    if (pin?.isConnected) setPin(pin);
    else if (pinnedAt && around(pinnedAt.line) === pinnedAt.around) {
      setPin(fromLine(pinnedAt.line)[pinnedAt.index] ?? null);
    } else setPin(null);
  };

  // An element can hold a lot of text. The words the pointer is actually on say
  // far more exactly what "this" is.
  const wordsUnder = (): string => {
    if (!at || !hover) return "";
    if (hover instanceof HTMLSelectElement) return textOf(hover);
    const range = through(() => document.caretRangeFromPoint?.(at!.x, at!.y));
    const node = range?.startContainer;
    if (!node || node.nodeType !== Node.TEXT_NODE || !hover.contains(node)) return "";
    // The caret snaps to the nearest text even from empty space, so check the pointer is really on it.
    const box = document.createRange();
    box.selectNodeContents(node);
    const onText = [...box.getClientRects()].some(
      (r) => at!.x >= r.left - 2 && at!.x <= r.right + 2 && at!.y >= r.top - 2 && at!.y <= r.bottom + 2,
    );
    return onText ? squeeze(node.textContent ?? "", MAX_TEXT) : "";
  };
  let under = "";

  // What the pointer is on only counts while it is showing over the design. Left
  // still it is hidden, and then, as over Talkman's own toolbar, it points at nothing.
  const presence = createPresence((state) => {
    document.documentElement.toggleAttribute(MODES.idle, state.idle);
    post({ type: "presence", ...state });
    report();
  });

  const report = () => {
    const pointed = presence.pointing() ? describe(hover) : null;
    if (pointed && under && under !== pointed.text) pointed.under = under;
    const message = { type: "point", hover: pointed, pin: describe(pin) };
    const key = JSON.stringify(message);
    if (key === posted) return;
    posted = key;
    post(message);
  };

  // -- the outline ----------------------------------------------------------------

  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483647;contain:strict;";
  document.documentElement.appendChild(layer);

  // While pointing is on, the pointer is Talkman's and not the design's: the design must not take
  // it for a hover. A design that did would be read with its hover colours on whatever the
  // pointer happened to rest on, and those would be reported as changes an edit made. So a
  // clear sheet lies over the design and takes the pointer, and what is under it is looked up.
  const shield = document.createElement("div");
  shield.setAttribute("aria-hidden", "true");
  shield.style.cssText = "position:fixed;inset:0;z-index:2147483646;background:transparent;display:none;";
  document.documentElement.appendChild(shield);
  /** Run `look` with the sheet out of the way of what the browser finds at a point. */
  const through = <T,>(look: () => T): T => {
    if (shield.style.display === "none") return look();
    shield.style.pointerEvents = "none";
    try {
      return look();
    } finally {
      shield.style.pointerEvents = "";
    }
  };
  /** What an event was on: the design's element under the sheet, when the sheet took it. */
  const targetOf = (event: MouseEvent): EventTarget | null =>
    event.target === shield ? through(() => document.elementFromPoint(event.clientX, event.clientY)) : event.target;
  // The wheel still scrolls what is under the pointer, though the sheet is what it is over.
  shield.addEventListener(
    "wheel",
    (event) => {
      let scroller = through(() => document.elementFromPoint(event.clientX, event.clientY));
      for (; scroller && scroller !== document.documentElement && scroller !== document.body; scroller = scroller.parentElement) {
        const style = getComputedStyle(scroller);
        const down = /(auto|scroll)/.test(style.overflowY) && scroller.scrollHeight > scroller.clientHeight;
        const across = /(auto|scroll)/.test(style.overflowX) && scroller.scrollWidth > scroller.clientWidth;
        if (down || across) {
          scroller.scrollBy(across ? event.deltaX : 0, down ? event.deltaY : 0);
          event.preventDefault();
          return;
        }
      }
    },
    { passive: false },
  );

  // While selecting, the cursor says so over every element, whatever cursor it sets itself.
  // The pointer is Talkman's own. An element that asks for a cursor of its own (a link's hand, a
  // field's text bar) keeps it, except while talking, when the pointer shows the voice everywhere.
  const cursor = document.createElement("style");
  cursor.textContent =
    `html { cursor: ${CURSORS.arrow}; }` +
    `html[${MODES.talking}], html[${MODES.talking}] * { cursor: ${CURSORS.talk} !important; }` +
    // Put away for not moving. It comes back the moment it moves.
    `html[${MODES.idle}], html[${MODES.idle}] * { cursor: none !important; }` +
    `html[${MODES.selecting}], html[${MODES.selecting}] * { cursor: ${CURSORS.measure} !important; }`;
  document.head.appendChild(cursor);

  const makeBox = (selected: boolean) => {
    const box = document.createElement("div");
    box.style.cssText =
      `position:absolute;box-sizing:border-box;display:none;border-radius:3px;` +
      (selected
        ? `border:2px solid ${ACCENT};`
        : `border:1px solid ${ACCENT};`);
    const tab = document.createElement("div");
    tab.style.cssText =
      `position:absolute;left:-1px;padding:1px 5px;border-radius:3px;white-space:nowrap;` +
      `font:500 10px/14px ui-sans-serif,system-ui,sans-serif;` +
      (selected ? `background:${ACCENT};color:#fff;` : `background:#fff;color:${ACCENT};box-shadow:0 0 0 1px ${ACCENT};`);
    box.appendChild(tab);
    layer.appendChild(box);
    return { box, tab };
  };
  const measurer = createMeasurer(layer);
  const hoverBox = makeBox(false);
  const pinBox = makeBox(true);

  const place = ({ box, tab }: { box: HTMLElement; tab: HTMLElement }, element: Element | null, sized = false) => {
    if (!element || !element.isConnected) {
      box.style.display = "none";
      return;
    }
    const rect = element.getBoundingClientRect();
    box.style.display = "block";
    box.style.left = `${rect.left}px`;
    box.style.top = `${rect.top}px`;
    box.style.width = `${rect.width}px`;
    box.style.height = `${rect.height}px`;
    const name = element.tagName.toLowerCase();
    // While measuring, the name carries the element's size.
    tab.textContent = sized ? `${name}  ${showSize(rect.width)} × ${showSize(rect.height)}` : name;
    // The name sits above the element, or inside it when there is no room above.
    tab.style.top = rect.top >= 18 ? "-17px" : "1px";
  };

  let drawing = 0;
  const draw = () => {
    drawing = 0;
    if (pin && !pin.isConnected) {
      keepPin();
      report();
    }
    // Only selecting outlines what is under the pointer. Speaking does not: the
    // words flying from the pointer say what is being pointed at.
    const selecting = picking;
    const showHover = hover && hover !== pin && selecting;
    // Selecting also measures: the element under the pointer, or the selected
    // one when the pointer is on it, with its distance from the selection.
    const measured = selecting ? (hover ?? pin) : null;
    if (measured?.isConnected) measurer.show(measured, pin);
    else measurer.hide();
    place(pinBox, pin, selecting && measured === pin);
    place(hoverBox, showHover ? hover : null, true);
    document.documentElement.toggleAttribute(MODES.selecting, picking);
    shield.style.display = picking ? "block" : "none";
    // Follow the element while it is outlined: the design can move under it.
    if (pin || showHover || measured) drawing = requestAnimationFrame(draw);
  };
  const redraw = () => {
    if (!drawing) drawing = requestAnimationFrame(draw);
  };

  // -- the pointer --------------------------------------------------------------------

  // The page shows the designer's words beside the pointer, so it needs to know
  // where the pointer is, often enough that the words keep up with it.
  let cursorTold = 0;
  const tellCursor = () => {
    const now = performance.now();
    if (!at || now - cursorTold < 16) return;
    cursorTold = now;
    post({ type: "cursor", at });
    // The pointer may have moved onto other words inside the same element.
    const words = wordsUnder();
    if (words !== under) {
      under = words;
      report();
    }
  };

  const setHover = (element: Element | null) => {
    if (element === hover) return;
    hover = element;
    report();
    redraw();
  };

  window.addEventListener(
    "pointermove",
    (event) => {
      at = { x: event.clientX, y: event.clientY };
      tellCursor();
      presence.moved();
      setHover(written(targetOf(event)));
    },
    { capture: true, passive: true },
  );
  // Clicking and scrolling with the wheel are the designer's hand at work too.
  for (const type of ["pointerdown", "wheel"]) {
    window.addEventListener(type, () => at && presence.moved(), { capture: true, passive: true });
  }
  // The pointer went off the design: out of the window, or onto Talkman's own controls.
  const leave = () => {
    at = null;
    post({ type: "cursor", at: null });
    setHover(null);
    presence.left();
  };
  document.documentElement.addEventListener("pointerleave", leave);
  // The design scrolled or changed under a pointer that did not move.
  const recheck = () => {
    if (at) setHover(written(through(() => document.elementFromPoint(at!.x, at!.y))));
    redraw();
  };
  window.addEventListener("scroll", recheck, { capture: true, passive: true });

  const stopPicking = () => {
    if (!picking) return;
    picking = false;
    shield.style.display = "none";
    post({ type: "picked" });
    redraw();
  };

  // While selecting, clicks belong to Talkman: the design must not react to them.
  const selecting = () => picking;
  for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "dblclick", "contextmenu"]) {
    window.addEventListener(
      type,
      (event) => {
        if (!selecting()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      { capture: true },
    );
  }
  window.addEventListener(
    "click",
    (event) => {
      if (!selecting()) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const element = written(targetOf(event));
      // Clicking the selection again, or empty space, clears it.
      setPin(element === pin ? null : element);
      report();
      if (!sticky) stopPicking();
      redraw();
    },
    { capture: true },
  );

  window.addEventListener(
    "keydown",
    (event) => {
      // In the mode that stays on, Escape lets go of the selection (below) and leaves the mode alone.
      if (event.key === "Escape" && picking && !sticky) {
        event.preventDefault();
        event.stopImmediatePropagation();
        stopPicking();
      }
    },
    { capture: true },
  );
  // Escape lets go of the selection, unless the design used the key itself.
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !pin || event.defaultPrevented) return;
    setPin(null);
    report();
    redraw();
  });

  return {
    /** The design changed: line numbers moved and elements may be gone. */
    refresh() {
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          keepPin();
          if (hover && !hover.isConnected) hover = null;
          recheck();
          report();
        }),
      );
    },
    configure(next: { picking?: boolean; talking?: boolean; sticky?: boolean }) {
      if (next.picking !== undefined) picking = next.picking;
      // Straight away, not on the next frame drawn: a page that is not showing draws none.
      shield.style.display = picking ? "block" : "none";
      if (next.sticky !== undefined) sticky = next.sticky;
      if (next.talking !== undefined) document.documentElement.toggleAttribute(MODES.talking, next.talking);
      redraw();
    },
    unpin() {
      setPin(null);
      report();
      redraw();
    },
    /** Words are being said or typed: a pointer that is showing stays for them. */
    keep() {
      presence.keep();
    },
    /**
     * The pointer is over Talkman's own controls, which float above the design. A frame
     * is not always told when the pointer leaves it for something drawn over it.
     */
    away() {
      if (at) leave();
    },
  };
}
