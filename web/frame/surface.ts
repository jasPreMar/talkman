// The surface a component is shown on by itself.
//
// Pulled out of its page, a component still has the colours the page gave it:
// light words for a dark page, dark words for a light one. Put on any other
// surface those words can vanish. So the surface is the colour the app itself
// puts behind the component: the nearest thing behind it with a colour of its
// own, down to the page's background. When that cannot be read from colours (a
// picture or a gradient behind it) and the words would not show, a plain
// surface they do show on is used instead.

/** Red, green and blue from 0 to 255, and how solid it is from 0 to 1. */
export type Rgba = [number, number, number, number];

/** Words need at least this much contrast with what is behind them to be read at all. */
const READABLE = 3;
const LIGHT: Rgba = [255, 255, 255, 1];
const DARK: Rgba = [10, 10, 10, 1];

const channel = (value: number) => {
  const part = value / 255;
  return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
};
const luminance = ([r, g, b]: Rgba) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);

/** How far apart two solid colours are, from 1 (the same) to 21 (black on white). */
export function contrast(a: Rgba, b: Rgba): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** One colour laid over another. */
const over = (top: Rgba, under: Rgba): Rgba => {
  const alpha = top[3];
  return [0, 1, 2].map((i) => top[i] * alpha + under[i] * (1 - alpha)).concat(1) as Rgba;
};

type Seen = {
  /** The background colours behind the component, nearest first: its parent's, and so on out to the page's. */
  behind: Rgba[];
  /** The browser's own page colour, behind everything. */
  canvas: Rgba;
  /** The colour of the component's words. Null when it has none to read, or draws them on a colour of its own. */
  text: Rgba | null;
  /** Talkman's own surface, used when the app's colours give no answer. */
  preferred: Rgba;
};

export function chooseSurface({ behind, canvas, text, preferred }: Seen): Rgba {
  // What is painted behind it: each colour over the ones further back.
  const backdrop = [...behind].reverse().reduce((under, colour) => over(colour, under), canvas);
  if (!text || contrast(text, backdrop) >= READABLE) return backdrop;
  if (contrast(text, preferred) >= READABLE) return preferred;
  return contrast(text, LIGHT) >= contrast(text, DARK) ? LIGHT : DARK;
}
