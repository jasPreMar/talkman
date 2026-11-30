// Measurements, drawn over the design while selecting.
//
// The conventions are the ones design tools and browser inspectors share:
// padding in green, margin in orange, the gaps a flex or grid container leaves
// between its children in purple, each band labelled with its size in pixels,
// and red lines for the distance between the selected element and the one
// under the pointer.

const PADDING = "rgba(134, 190, 106, 0.45)";
const MARGIN = "rgba(246, 166, 92, 0.5)";
const GAP = "rgba(168, 110, 247, 0.4)";
const DISTANCE = "#f24822";
const LABEL_FONT = "500 10px/13px ui-sans-serif,system-ui,sans-serif";

type Box = { left: number; top: number; width: number; height: number };

const px = (value: string) => parseFloat(value) || 0;
/** Whole numbers as they are, anything else to one decimal. */
export const show = (value: number) => String(Math.round(value * 10) / 10);

const boxOf = (rect: DOMRect): Box => ({ left: rect.left, top: rect.top, width: rect.width, height: rect.height });

export function createMeasurer(layer: HTMLElement) {
  const host = document.createElement("div");
  host.style.cssText = "position:absolute;inset:0;";
  layer.appendChild(host);
  let drawn = "";

  const band = (box: Box, color: string, label?: string, labelColor = "#1f2937") => {
    if (box.width <= 0 || box.height <= 0) return;
    const element = document.createElement("div");
    element.style.cssText =
      `position:absolute;left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;` +
      `background:${color};display:flex;align-items:center;justify-content:center;overflow:visible;`;
    if (label) {
      const text = document.createElement("span");
      text.textContent = label;
      // The number stays legible when the band is thinner than the number.
      text.style.cssText =
        `font:${LABEL_FONT};color:${labelColor};background:rgba(255,255,255,0.85);padding:0 3px;border-radius:3px;white-space:nowrap;`;
      element.appendChild(text);
    }
    host.appendChild(element);
  };

  /** A red line with its length written beside it. */
  const distance = (x1: number, y1: number, x2: number, y2: number) => {
    const length = Math.abs(x2 - x1) + Math.abs(y2 - y1);
    if (length < 0.5) return;
    const horizontal = y1 === y2;
    const line = document.createElement("div");
    line.style.cssText =
      `position:absolute;background:${DISTANCE};` +
      (horizontal
        ? `left:${Math.min(x1, x2)}px;top:${y1 - 0.5}px;width:${length}px;height:1px;`
        : `left:${x1 - 0.5}px;top:${Math.min(y1, y2)}px;width:1px;height:${length}px;`);
    const text = document.createElement("span");
    text.textContent = show(length);
    text.style.cssText =
      `position:absolute;font:${LABEL_FONT};color:#fff;background:${DISTANCE};padding:0 4px;border-radius:3px;white-space:nowrap;` +
      (horizontal
        ? "left:50%;top:-7px;transform:translateX(-50%);"
        : "top:50%;left:4px;transform:translateY(-50%);");
    line.appendChild(text);
    host.appendChild(line);
  };

  const spacing = (element: Element) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    const border = {
      top: px(style.borderTopWidth),
      right: px(style.borderRightWidth),
      bottom: px(style.borderBottomWidth),
      left: px(style.borderLeftWidth),
    };
    const padding = {
      top: px(style.paddingTop),
      right: px(style.paddingRight),
      bottom: px(style.paddingBottom),
      left: px(style.paddingLeft),
    };
    const margin = {
      top: px(style.marginTop),
      right: px(style.marginRight),
      bottom: px(style.marginBottom),
      left: px(style.marginLeft),
    };

    // Margin, outside the element's own box.
    band({ left: rect.left, top: rect.top - margin.top, width: rect.width, height: margin.top }, MARGIN, show(margin.top));
    band({ left: rect.left, top: rect.bottom, width: rect.width, height: margin.bottom }, MARGIN, show(margin.bottom));
    band({ left: rect.left - margin.left, top: rect.top, width: margin.left, height: rect.height }, MARGIN, show(margin.left));
    band({ left: rect.right, top: rect.top, width: margin.right, height: rect.height }, MARGIN, show(margin.right));

    // Padding, inside its border.
    const inner = {
      left: rect.left + border.left,
      top: rect.top + border.top,
      width: rect.width - border.left - border.right,
      height: rect.height - border.top - border.bottom,
    };
    const middle = inner.height - padding.top - padding.bottom;
    band({ left: inner.left, top: inner.top, width: inner.width, height: padding.top }, PADDING, show(padding.top));
    band(
      { left: inner.left, top: inner.top + inner.height - padding.bottom, width: inner.width, height: padding.bottom },
      PADDING,
      show(padding.bottom),
    );
    band({ left: inner.left, top: inner.top + padding.top, width: padding.left, height: middle }, PADDING, show(padding.left));
    band(
      { left: inner.left + inner.width - padding.right, top: inner.top + padding.top, width: padding.right, height: middle },
      PADDING,
      show(padding.right),
    );

    // The gaps a flex or grid container leaves between its children.
    if (/flex|grid/.test(style.display) && (px(style.columnGap) > 0 || px(style.rowGap) > 0)) {
      const children = [...element.children]
        .map((child) => child.getBoundingClientRect())
        .filter((child) => child.width > 0 && child.height > 0);
      for (let i = 1; i < children.length; i++) {
        const a = children[i - 1];
        const b = children[i];
        if (b.left >= a.right - 0.5) {
          const top = Math.min(a.top, b.top);
          band(
            { left: a.right, top, width: b.left - a.right, height: Math.max(a.bottom, b.bottom) - top },
            GAP,
            show(b.left - a.right),
          );
        } else if (b.top >= a.bottom - 0.5) {
          const left = Math.min(a.left, b.left);
          band(
            { left, top: a.bottom, width: Math.max(a.right, b.right) - left, height: b.top - a.bottom },
            GAP,
            show(b.top - a.bottom),
          );
        }
      }
    }
  };

  /** How far the selected element is from the one under the pointer. */
  const between = (from: DOMRect, to: DOMRect) => {
    const midX = from.left + from.width / 2;
    const midY = from.top + from.height / 2;
    const inside = (a: DOMRect, b: DOMRect) =>
      a.left >= b.left && a.right <= b.right && a.top >= b.top && a.bottom <= b.bottom;
    if (inside(from, to)) {
      // The other element holds this one: distance to each of its edges.
      distance(midX, to.top, midX, from.top);
      distance(midX, from.bottom, midX, to.bottom);
      distance(to.left, midY, from.left, midY);
      distance(from.right, midY, to.right, midY);
      return;
    }
    if (inside(to, from)) {
      between(to, from);
      return;
    }
    // Side by side or stacked: the space between the facing edges.
    const overlapX = Math.max(from.left, to.left) < Math.min(from.right, to.right);
    const overlapY = Math.max(from.top, to.top) < Math.min(from.bottom, to.bottom);
    const y = overlapY ? (Math.max(from.top, to.top) + Math.min(from.bottom, to.bottom)) / 2 : midY;
    const x = overlapX ? (Math.max(from.left, to.left) + Math.min(from.right, to.right)) / 2 : midX;
    if (to.left >= from.right) distance(from.right, y, to.left, y);
    else if (to.right <= from.left) distance(to.right, y, from.left, y);
    if (to.top >= from.bottom) distance(x, from.bottom, x, to.top);
    else if (to.bottom <= from.top) distance(x, to.bottom, x, from.top);
  };

  return {
    /** Measure `element`, and its distance from `selected` when that is another element. */
    show(element: Element, selected: Element | null) {
      const rect = element.getBoundingClientRect();
      const other = selected && selected !== element && selected.isConnected ? selected.getBoundingClientRect() : null;
      const style = getComputedStyle(element);
      // Redrawing every frame would be wasteful: only when something measured has changed.
      const key = [
        ...Object.values(boxOf(rect)),
        style.padding,
        style.margin,
        style.borderWidth,
        style.gap,
        style.display,
        element.childElementCount,
        other ? Object.values(boxOf(other)).join(",") : "",
      ].join("|");
      if (key === drawn) return;
      drawn = key;
      host.replaceChildren();
      spacing(element);
      if (other) between(other, rect);
    },
    hide() {
      if (!drawn) return;
      drawn = "";
      host.replaceChildren();
    },
  };
}
