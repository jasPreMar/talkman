// Talkman's own pointers, shared by Talkman's page and the design's frame so the
// pointer looks the same wherever it is.
//
// They are small drawings given to the browser as cursors, so they move with
// the system pointer and never lag behind it.

const VOICE = "#7c3aed";

const image = (body: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 32 32'>${body}</svg>`)}`;

const cursor = (body: string, x: number, y: number, fallback: string) => `url("${image(body)}") ${x} ${y}, ${fallback}`;

const arrow = (fill: string) =>
  `<path d='M5 3 L5 21.5 L10.4 16.6 L17.8 16.6 Z' fill='${fill}' stroke='white' stroke-width='1.6' stroke-linejoin='round'/>`;

const cross = "M16 5v8M16 19v8M5 16h8M19 16h8";

export const CURSORS = {
  /** The everyday pointer. */
  arrow: cursor(arrow("#111"), 5, 3, "default"),
  /** Selecting and measuring: a fine cross, for picking an exact element. */
  measure: cursor(
    `<path d='${cross}' stroke='white' stroke-width='3.6' stroke-linecap='round'/>` +
      `<path d='${cross}' stroke='#111' stroke-width='1.6' stroke-linecap='round'/>` +
      `<circle cx='16' cy='16' r='1.3' fill='#111' stroke='white' stroke-width='0.8'/>`,
    16,
    16,
    "crosshair",
  ),
  /**
   * While the microphone is open the system's pointer is hidden and Talkman draws
   * its own in its place (see TALK_POINTER). A browser hides the pointer while a
   * key is held, and the talk key is held: a drawn pointer stays.
   */
  talk: "none",
};

/** The pointer drawn while talking: the arrow in the voice's colour. `x` and `y` are where its tip is in the image. */
export const TALK_POINTER = { src: image(arrow(VOICE)), x: 5, y: 3, colour: VOICE };

export type CursorKind = keyof typeof CURSORS;
