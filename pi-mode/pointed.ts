// What is pointed at on the page, as a small record, and the one line a model is told of it.
//
// The record says what the element is and where it is written, and nothing of how the page is made: a layer
// over another kind of app could send the same. This file knows nothing of pi or of the channel.

/** An element pointed at. Only `tag` is always there. */
export type Pointed = {
  /** What kind of element: "button", "h1". */
  tag: string;
  /** The words on it, cut short. */
  text?: string;
  /** The component that draws it. */
  component?: string;
  /** The file it is written in, and the line, counted from 1. */
  file?: string;
  line?: number;
  /** Which one it is, counted from 1, of how many drawn from that same line: the items of a list. */
  nth?: number;
  of?: number;
  /** Where it is on the page: left, top, width, height. */
  box?: [number, number, number, number];
  /** The pointer is only over it: it was not chosen with a click. */
  hover?: true;
};

/** The most letters kept of an element's words, and of anything else said of it. */
const MOST_TEXT = 80;
const MOST_NAME = 200;

/** Words on one line, and not at any length. */
function words(value: unknown, most: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const line = value.replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").replace(/\s+/g, " ").trim();
  return line ? (line.length > most ? `${line.slice(0, most)}…` : line) : undefined;
}

const whole = (value: unknown): number | undefined => (typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined);

/** What a page says it points at, taken as a record: only what a record has, each as what it should be. Null for nothing, or for what is no element. */
export function taken(said: Record<string, unknown>): Pointed | null {
  const tag = typeof said.tag === "string" ? said.tag.toLowerCase() : "";
  if (!/^[a-z][a-z0-9-]{0,40}$/.test(tag)) return null;
  const pointed: Pointed = { tag };
  const text = words(said.text, MOST_TEXT);
  const component = words(said.component, MOST_NAME);
  const file = words(said.file, 4 * MOST_NAME);
  if (text) pointed.text = text;
  if (component) pointed.component = component;
  if (file) pointed.file = file;
  if (whole(said.line)) pointed.line = said.line as number;
  if (whole(said.nth) && whole(said.of)) {
    pointed.nth = said.nth as number;
    pointed.of = said.of as number;
  }
  if (Array.isArray(said.box) && said.box.length === 4 && said.box.every((part) => typeof part === "number" && Number.isFinite(part))) pointed.box = said.box.map(Math.round) as Pointed["box"];
  if (said.hover === true) pointed.hover = true;
  return pointed;
}

/** 1st, 2nd, 3rd, 4th. */
function ordinal(n: number): string {
  const tens = n % 100;
  const end = tens >= 11 && tens <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th";
  return `${n}${end}`;
}

/** The line a model is told: what is pointed at and where it is written. Null when nothing is. */
export function describe(pointed: Partial<Pointed> | null): string | null {
  if (!pointed?.tag) return null;
  // What was chosen is what is meant. What the pointer only rests on may be, or may not.
  let line = `${pointed.hover ? "Under the pointer" : "Pointed at"}: <${pointed.tag}>`;
  if (pointed.text) line += ` ${JSON.stringify(pointed.text)}`;
  if (pointed.component) line += ` in ${pointed.component}`;
  if (pointed.file) {
    const where = pointed.line ? `${pointed.file}:${pointed.line}` : pointed.file;
    const which = pointed.line && pointed.nth && pointed.of && pointed.of > 1 ? `, ${ordinal(pointed.nth)} of ${pointed.of} drawn from this line` : "";
    line += ` (${where}${which})`;
  }
  return line;
}

/** The most things pointed at together that are kept. */
const MOST_POINTED = 12;

/** All a page says it points at: several under `all`, or one said by itself. What is no element is left out. */
export function takenAll(said: Record<string, unknown>): Pointed[] {
  const each = Array.isArray(said.all) ? said.all.slice(0, MOST_POINTED) : [said];
  return each.map((one) => (one && typeof one === "object" ? taken(one as Record<string, unknown>) : null)).filter((one): one is Pointed => one !== null);
}

/** What a model is told of several things pointed at: a line for each. Null when there are none. */
export function describeAll(pointed: Partial<Pointed>[]): string | null {
  const lines = pointed.map(describe).filter((line): line is string => line !== null);
  return lines.length ? lines.join("\n") : null;
}
