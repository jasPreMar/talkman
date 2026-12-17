// What Talkman's own pointer puts on the design's page to say what it is doing: selecting, being
// talked to, put away for not moving. Each changes the cursor over every element. They are
// Talkman's, not the design's, so the design is read with them taken off.

export const MODES = {
  talking: "data-talkman-talking",
  idle: "data-talkman-idle",
  selecting: "data-talkman-selecting",
} as const;

type Marked = {
  hasAttribute(name: string): boolean;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
};

/**
 * Run `read` with the modes off `root`, and put them back as they were. All in one go, with
 * nothing drawn in between, so the pointer on screen does not change.
 */
export function withoutModes<T>(root: Marked, read: () => T): T {
  const on = Object.values(MODES)
    .filter((name) => root.hasAttribute(name))
    .map((name) => [name, root.getAttribute(name) ?? ""] as const);
  for (const [name] of on) root.removeAttribute(name);
  try {
    return read();
  } finally {
    for (const [name, value] of on) root.setAttribute(name, value);
  }
}
