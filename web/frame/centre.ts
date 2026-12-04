// A story in the middle of the canvas.
//
// Storybook draws a story at the top left of its page, inside a little padding, unless the
// story asks for another layout. In its own interface that sits under a toolbar; in Pablo's
// canvas it sits in a corner, partly under Pablo's controls. This moves what the story draws
// to the middle, the way Storybook's own "centered" layout does, but without changing any
// size: something that fills the width (a responsive page, a list, a table) keeps the place
// across that the page gives it, and is only centred up and down. A thing with a size of its
// own is moved to the middle both ways.
//
// It is a shift of the story's root with `translate`, like a component shown on its own
// (solo.ts): the live story, with its own layout, only moved.

type Post = (message: Record<string, unknown>) => void;
type Box = { left: number; top: number; right: number; bottom: number };

/** Storybook's own padding around a story: 1rem. */
const EDGE = 16;

/**
 * How far to move what a story draws, `box`, for it to be in the middle of `view`. Across only
 * when it does not fill the width: something that does is responsive, and its width is the
 * page's. Up and down only when it is shorter than the window: taller, it stays at the top.
 */
export function centring(box: Box | null, view: { width: number; height: number }): { x: number; y: number } {
  if (!box) return { x: 0, y: 0 };
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  if (width <= 0 || height <= 0) return { x: 0, y: 0 };
  return {
    x: width < view.width - EDGE * 2 - 1 ? (view.width - width) / 2 - box.left : 0,
    y: height <= view.height - EDGE * 2 ? (view.height - height) / 2 - box.top : 0,
  };
}

const DRAWN = new Set(["IMG", "svg", "CANVAS", "VIDEO", "INPUT", "TEXTAREA", "SELECT", "BUTTON", "IFRAME", "HR", "PROGRESS", "METER", "PICTURE"]);
const MAX_ELEMENTS = 4000;

const seen = (colour: string) => colour !== "transparent" && !/rgba?\([^)]*,\s*0\)$/.test(colour) && !/\/\s*0\)$/.test(colour);

/** Does this element put anything on the screen of its own: text, an image, a fill, a line? */
function paints(element: Element): boolean {
  if (DRAWN.has(element.tagName)) return true;
  for (const node of element.childNodes) if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) return true;
  const style = getComputedStyle(element);
  if (style.visibility === "hidden") return false;
  if (seen(style.backgroundColor) || style.backgroundImage !== "none" || style.boxShadow !== "none") return true;
  return ["Top", "Right", "Bottom", "Left"].some(
    (side) =>
      parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 &&
      style.getPropertyValue(`border-${side.toLowerCase()}-style`) !== "none" &&
      seen(style.getPropertyValue(`border-${side.toLowerCase()}-color`)),
  );
}

/** The box around everything a story draws, as it would be without the shift. */
function drawn(root: Element, shift: { x: number; y: number }): Box | null {
  let box: Box | null = null;
  let count = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  for (let node = walker.nextNode(); node && count < MAX_ELEMENTS; node = walker.nextNode(), count++) {
    const element = node as Element;
    // What an svg draws is the svg: its insides are not elements of the page's layout.
    if (element.closest("svg") && element.tagName !== "svg") continue;
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || !paints(element)) continue;
    const left = rect.left - shift.x;
    const top = rect.top - shift.y;
    const right = rect.right - shift.x;
    const bottom = rect.bottom - shift.y;
    box = box
      ? { left: Math.min(box.left, left), top: Math.min(box.top, top), right: Math.max(box.right, right), bottom: Math.max(box.bottom, bottom) }
      : { left, top, right, bottom };
  }
  return box;
}

/** The story's root on a page Storybook drew with its default layout, or null on any other page. */
function storyRoot(): HTMLElement | null {
  const body = document.body;
  if (!body.classList.contains("sb-show-main") || !body.classList.contains("sb-main-padded")) return null;
  return document.getElementById("storybook-root") ?? document.getElementById("root");
}

export function setupCentre(post: Post) {
  let wanted = false;
  let shift = { x: 0, y: 0 };
  let moved: HTMLElement | null = null;
  let told = "";
  let watch = 0;

  const put = (root: HTMLElement | null, to: { x: number; y: number }) => {
    if (moved && moved !== root) moved.style.removeProperty("translate");
    moved = root;
    shift = to;
    if (!root) return;
    if (to.x === 0 && to.y === 0) root.style.removeProperty("translate");
    else root.style.setProperty("translate", `${to.x}px ${to.y}px`);
  };

  const place = () => {
    const root = wanted ? storyRoot() : null;
    if (!root) {
      if (moved) put(null, { x: 0, y: 0 });
      return;
    }
    const was = moved === root ? shift : { x: 0, y: 0 };
    const box = drawn(root, was);
    const to = centring(box, { width: window.innerWidth, height: window.innerHeight });
    const rounded = { x: Math.round(to.x), y: Math.round(to.y) };
    if (moved !== root || Math.abs(rounded.x - shift.x) > 0.5 || Math.abs(rounded.y - shift.y) > 0.5) put(root, rounded);
    // How large it is, for the size the canvas says it is.
    const size = box ? { width: Math.round(box.right - box.left), height: Math.round(box.bottom - box.top) } : null;
    const message = JSON.stringify(size);
    if (message !== told) {
      told = message;
      post({ type: "centred", ...(size ?? { width: 0, height: 0 }) });
    }
  };

  window.addEventListener("resize", () => wanted && place());

  return {
    /** In the middle, or as Storybook lays it out. */
    set(on: boolean) {
      wanted = on;
      told = "";
      place();
      window.clearInterval(watch);
      // A story that draws late (a loader, an image) is placed again when it does, in a hidden tab too.
      watch = on ? window.setInterval(place, 700) : 0;
    },
    /** The story changed: what it draws may have moved or grown. */
    refresh() {
      if (wanted) place();
    },
    /** Whether a story is being moved to the middle now. */
    active: () => wanted && moved !== null,
  };
}
