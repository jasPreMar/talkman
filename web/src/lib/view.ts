// How the design is looked at: filling the window, at its own size, or in a
// viewport of a fixed size such as a phone's.

export type View =
  /** The design gets the whole window, and responds to its size. */
  | { kind: "fill" }
  /** The design at its natural size, centred. Larger than the window, it scrolls. */
  | { kind: "fit" }
  /** A viewport of exactly this size, centred. */
  | { kind: "size"; width: number; height: number };

export type Size = { width: number; height: number };

export const TABLET: Size = { width: 768, height: 1024 };
export const PHONE: Size = { width: 390, height: 844 };

export const PRESETS: { name: string; size: Size }[] = [
  { name: "Phone", size: PHONE },
  { name: "Small phone", size: { width: 360, height: 640 } },
  { name: "Tablet", size: TABLET },
  { name: "Laptop", size: { width: 1280, height: 800 } },
  { name: "Desktop", size: { width: 1440, height: 900 } },
];

export const MIN_SIDE = 120;
export const MAX_SIDE = 4000;

export const isSize = (view: View, size: Size) =>
  view.kind === "size" && view.width === size.width && view.height === size.height;

export const clampSide = (value: number) => Math.min(MAX_SIDE, Math.max(MIN_SIDE, Math.round(value)));
