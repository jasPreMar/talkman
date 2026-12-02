// Reads what the page has drawn, and reports what changed since the last look.
//
// The reading is the same for a design made in Pablo's canvas and for a page of
// the designer's own project: it only looks at the DOM. See seen.ts for what is
// read and how two readings are compared.
import { iconOf, textOf } from "./pointer";
import { compare, Readings, type Box, type Facts } from "./seen";
import { SOURCE_LINE } from "./source";

type Post = (message: Record<string, unknown>) => void;

/** Elements whose size and place are read. Past this a page is too large to read whole. */
const MAX_ELEMENTS = 1500;
/** Elements whose styles are read too: the ones in view, which is what the designer can see. */
const MAX_STYLED = 400;
/** How much of a look is sent on: the rest is counted. */
const MAX_SENT_ELEMENTS = 150;
const MAX_SENT_CHANGES = 60;
/** How long a look waits for a transition the change set off, so it reads where things end up. */
const SETTLE_MS = 600;

const NOT_DRAWN = new Set(["SCRIPT", "STYLE", "LINK", "META", "TEMPLATE", "NOSCRIPT", "TITLE", "BASE"]);

const round = (value: number) => Math.round(value * 10) / 10;

// -- which styles ----------------------------------------------------------------------------

// Every style the browser computes is read, so that no kind of change goes unseen. Left out
// are only other names for the same thing: vendor spellings, the direction-relative twins of
// left, top and the rest, and sizes that are already in the element's box.
const IN_THE_BOX = new Set(["width", "height", "perspective-origin", "transform-origin"]);
const twin = (name: string) => name.startsWith("-") || /(^|-)(inline|block)(-|$)/.test(name) || IN_THE_BOX.has(name);

let names: string[] | null = null;
function styleNames(computed: CSSStyleDeclaration): string[] {
  if (!names) {
    names = [];
    for (let i = 0; i < computed.length; i++) if (!twin(computed[i])) names.push(computed[i]);
  }
  return names;
}

// -- colours ---------------------------------------------------------------------------------

// A colour is computed in whatever notation it was written in. Painting it and reading the
// pixel back gives every colour in the one notation a designer reads: hex.
let pixel: CanvasRenderingContext2D | null | undefined;
const hexOf = new Map<string, string>();
const two = (value: number) => value.toString(16).padStart(2, "0");

function colour(value: string): string {
  const known = hexOf.get(value);
  if (known !== undefined) return known;
  if (pixel === undefined) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    pixel = canvas.getContext("2d", { willReadFrequently: true });
  }
  let out = value;
  if (pixel) {
    try {
      pixel.clearRect(0, 0, 1, 1);
      pixel.fillStyle = "#000";
      pixel.fillStyle = value;
      pixel.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data;
      if (a === 0) out = "transparent";
      else out = `#${two(r)}${two(g)}${two(b)}${a < 255 ? ` at ${Math.round((a / 255) * 100)}%` : ""}`;
    } catch {
      /* a canvas that cannot be read back: the colour stays as written */
    }
  }
  if (hexOf.size < 2000) hexOf.set(value, out);
  return out;
}

const isColour = (name: string) => name.endsWith("color") || name === "fill" || name === "stroke";

function stylesOf(computed: CSSStyleDeclaration): Record<string, string> {
  const styles: Record<string, string> = {};
  for (const name of styleNames(computed)) {
    const value = computed.getPropertyValue(name);
    styles[name] = isColour(name) && value && value !== "none" ? colour(value) : value;
  }
  return styles;
}

// -- whether it can be seen --------------------------------------------------------------------

/**
 * Why an element cannot be seen, or "" when it can. Whether something is in the
 * source says nothing about this: it can be switched off, clear, without size,
 * turned away, clipped by what holds it, or under something else.
 */
function hiddenWhy(element: Element, rect: DOMRect, computed: CSSStyleDeclaration, opacity: number, root: Element): string {
  const displayed = (element as HTMLElement).checkVisibility?.() ?? computed.display !== "none";
  if (!displayed) return "not displayed";
  if (computed.visibility !== "visible") return "hidden";
  if (opacity < 0.01) return "fully transparent";
  if (rect.width < 0.5 || rect.height < 0.5) return "no size";
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) return ""; // out of view: nothing to test
  // What the browser would hand a click at its middle. Something that takes no clicks cannot be asked this way.
  if (computed.pointerEvents === "none") return "";
  const top = document.elementsFromPoint(x, y).find((hit) => root.contains(hit));
  if (!top || top === element || element.contains(top)) return "";
  if (top.contains(element)) return "facing away or clipped";
  return `covered by <${top.tagName.toLowerCase()}>`;
}

// -- reading -----------------------------------------------------------------------------------

const squeeze = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, 80);

/**
 * What an element itself puts on screen that is neither its box nor a style: its own words
 * (not those of the elements inside it), what a field holds, which picture or icon it draws.
 * Only what is drawn counts: a name given for screen readers is not.
 */
/**
 * What an element is known by: what it shows, and for one that shows only icons (a round
 * play button, a row of controls), the names of the first of them. Without this such an
 * element has no name, and one written out again cannot be told from a new one.
 */
function nameOf(element: Element): string {
  const shown = textOf(element);
  if (shown || element instanceof SVGElement) return shown;
  const icons: string[] = [];
  for (const svg of element.querySelectorAll("svg")) {
    const icon = iconOf(svg);
    if (icon) icons.push(icon);
    if (icons.length === 2) break;
  }
  return icons.join(", ");
}

function ownWords(element: Element): string {
  if (element instanceof HTMLInputElement) {
    if (element.type === "checkbox" || element.type === "radio") return element.checked ? "checked" : "not checked";
    return squeeze(element.value || element.placeholder);
  }
  if (element instanceof HTMLTextAreaElement) return squeeze(element.value || element.placeholder);
  if (element instanceof HTMLSelectElement) return squeeze(element.selectedOptions[0]?.text ?? "");
  if (element instanceof HTMLImageElement) {
    // The picture it draws is known by where it comes from.
    const source = (element.currentSrc || element.src).split(/[?#]/)[0];
    return source ? `picture ${squeeze(source.slice(source.lastIndexOf("/") + 1) || source)}` : "";
  }
  if (element instanceof SVGSVGElement) return iconOf(element);
  let words = "";
  for (const node of element.childNodes) if (node.nodeType === Node.TEXT_NODE) words += `${node.textContent ?? ""} `;
  return squeeze(words);
}

// Attributes that act through the styles, which are read for themselves, and Pablo's own mark.
const NOT_KEPT = new Set(["class", "style", SOURCE_LINE]);
const MAX_ATTRS = 24;

function attrsOf(element: Element): Record<string, string> {
  const attrs: Record<string, string> = {};
  let kept = 0;
  for (const attr of element.attributes) {
    if (NOT_KEPT.has(attr.name) || kept >= MAX_ATTRS) continue;
    attrs[attr.name] = attr.value.slice(0, 120);
    kept += 1;
  }
  return attrs;
}

export function createReader(root: Element) {
  const uids = new WeakMap<Element, number>();
  let nextUid = 1;

  /** Every element under the root, as it is drawn now. `beyond` counts what a very large page left unread. */
  return function read(): { facts: Facts[]; beyond: number } {
    const facts: Facts[] = [];
    let styled = 0;
    let beyond = 0;
    const visit = (element: Element, key: string, opacityAbove: number) => {
      if (NOT_DRAWN.has(element.tagName)) return;
      if (facts.length >= MAX_ELEMENTS) {
        beyond += 1;
        return;
      }
      let uid = uids.get(element);
      if (!uid) {
        uid = nextUid++;
        uids.set(element, uid);
      }
      const rect = element.getBoundingClientRect();
      const computed = getComputedStyle(element);
      const opacity = opacityAbove * (parseFloat(computed.opacity) || 0);
      const box: Box = [round(rect.left + window.scrollX), round(rect.top + window.scrollY), round(rect.width), round(rect.height)];
      const inView = rect.bottom > 0 && rect.right > 0 && rect.top < window.innerHeight && rect.left < window.innerWidth;
      const mine: Facts = {
        uid,
        key,
        tag: element.tagName.toLowerCase(),
        line: Number(element.getAttribute(SOURCE_LINE)) || 0,
        text: nameOf(element),
        own: ownWords(element),
        cls: (element.getAttribute("class") ?? "").replace(/\s+/g, " ").trim().slice(0, 200),
        box,
        hidden: hiddenWhy(element, rect, computed, opacity, root),
        attrs: attrsOf(element),
      };
      if (inView && styled < MAX_STYLED) {
        mine.styles = stylesOf(computed);
        styled += 1;
      }
      facts.push(mine);
      let i = 0;
      for (const child of element.children) visit(child, `${key}/${i++}`, opacity);
    };
    let i = 0;
    for (const child of root.children) visit(child, String(i++), 1);
    return { facts, beyond };
  };
}

// -- looking -----------------------------------------------------------------------------------

/** The next frame, or a moment later where no frames are drawn (a tab that is not showing). */
const frame = () =>
  new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (!done) resolve();
      done = true;
    };
    requestAnimationFrame(finish);
    setTimeout(finish, 80);
  });

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Wait until what a change set in motion has come to rest: styles applied, transitions run. */
async function settled() {
  await frame();
  await frame();
  const running = document.getAnimations().filter((animation) => {
    const end = animation.effect?.getComputedTiming().endTime;
    return animation.playState === "running" && typeof end === "number" && Number.isFinite(end);
  });
  if (running.length) {
    await Promise.race([Promise.allSettled(running.map((animation) => animation.finished)), sleep(SETTLE_MS)]);
    await frame();
  }
}

export function setupLook(root: Element, post: Post, layout: () => string = () => "") {
  const read = createReader(root);
  const readings = new Readings();
  let turn = 0;

  return {
    /**
     * Note what is on screen now without reporting it. The next look is measured
     * from here: call it right before a change whose arrival is not in our hands.
     */
    mark(id: string | null = null) {
      turn += 1;
      readings.keep(id, read().facts);
    },
    /**
     * State `id` has just been put on screen: read it once it has come to rest, and say what
     * changed. With `since`, what changed is measured from that state's reading when it is
     * still kept: a state that takes another's place is measured from the one before both.
     */
    async look(id: string, since: string | null = null) {
      const mine = ++turn;
      await settled();
      // A later change is on screen already. Its look covers this one, measured from the same place.
      if (mine !== turn) return;
      const { facts, beyond } = read();
      const before = readings.before(since);
      readings.keep(id, facts);
      const changes = before ? compare(before.facts, facts) : [];
      post({
        type: "seen",
        id,
        // The state the changes are measured from. Null on the first look, which has nothing to compare with.
        since: before?.id ?? null,
        first: !before,
        view: [window.innerWidth, window.innerHeight],
        layout: layout(),
        elements: facts
          .filter((f) => f.styles)
          .slice(0, MAX_SENT_ELEMENTS)
          .map((f) => ({ line: f.line, tag: f.tag, text: f.text, box: f.box, ...(f.hidden ? { hidden: f.hidden } : {}) })),
        changes: changes.slice(0, MAX_SENT_CHANGES),
        more: Math.max(0, changes.length - MAX_SENT_CHANGES),
        beyond,
      });
    },
  };
}
