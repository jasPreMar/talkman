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
  /** On a website, where there is no code to point to: a CSS selector that finds it, and a few words on how it looks. */
  select?: string;
  look?: string;
};

/** The most letters kept of an element's words, and of anything else said of it. */
const MOST_TEXT = 80;
const MOST_NAME = 200;
/** The most letters kept of a selector, and of how an element looks. */
const MOST_SELECT = 300;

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
  const select = words(said.select, MOST_SELECT);
  const look = words(said.look, MOST_SELECT);
  if (select) pointed.select = select;
  if (look) pointed.look = look;
  return pointed;
}

/** 1st, 2nd, 3rd, 4th. */
function ordinal(n: number): string {
  const tens = n % 100;
  const end = tens >= 11 && tens <= 13 ? "th" : n % 10 === 1 ? "st" : n % 10 === 2 ? "nd" : n % 10 === 3 ? "rd" : "th";
  return `${n}${end}`;
}

/** The line a model is told: what is pointed at and where it is written. Null when nothing is. With `lead`, the line starts with that in place of how it was pointed at. */
export function describe(pointed: Partial<Pointed> | null, lead?: string): string | null {
  if (!pointed?.tag) return null;
  // What was chosen is what is meant. What the pointer only rests on may be, or may not.
  let line = `${lead ?? (pointed.hover ? "Under the pointer" : "Pointed at")}: <${pointed.tag}>`;
  if (pointed.text) line += ` ${JSON.stringify(pointed.text)}`;
  if (pointed.component) line += ` in ${pointed.component}`;
  if (pointed.file) {
    const where = pointed.line ? `${pointed.file}:${pointed.line}` : pointed.file;
    const which = pointed.line && pointed.nth && pointed.of && pointed.of > 1 ? `, ${ordinal(pointed.nth)} of ${pointed.of} drawn from this line` : "";
    line += ` (${where}${which})`;
  }
  const site = [pointed.select ? `selector: ${pointed.select}` : "", pointed.look ? `look: ${pointed.look}` : ""].filter(Boolean);
  if (site.length) line += ` (${site.join("; ")})`;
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
  const lines = pointed.map((one) => describe(one)).filter((line): line is string => line !== null);
  return lines.length ? lines.join("\n") : null;
}

/** A stroke of the pencil, as what it was drawn over: round them, or on them. */
export type Mark = { how: "around" | "on"; all: Pointed[]; note?: string };
/** The most letters kept of words written on the page. */
const MOST_NOTE = 200;

/**
 * The strokes a page says were drawn, each with what it was drawn over, and the notes it says were written,
 * each with its words. A stroke drawn over nothing is left out; words written over nothing are kept, since
 * they say something by themselves. No more things are kept in all than may be pointed at together.
 */
export function takenMarks(given: unknown): Mark[] {
  const marks: Mark[] = [];
  let room = MOST_POINTED;
  for (const one of Array.isArray(given) ? given : []) {
    if (!one || typeof one !== "object" || (one.how !== "around" && one.how !== "on") || !Array.isArray(one.all)) continue;
    const all = (one.all as unknown[]).map((each) => (each && typeof each === "object" ? taken(each as Record<string, unknown>) : null)).filter((each): each is Pointed => each !== null).slice(0, room);
    for (const each of all) delete each.hover;
    room -= all.length;
    const note = typeof one.note === "string" ? one.note.replace(/\s+/g, " ").trim().slice(0, MOST_NOTE) : "";
    if (all.length || note) marks.push({ how: one.how, ...(note ? { note } : {}), all });
  }
  return marks;
}

/** What a model is told of what was drawn: a line for each thing, led by how the stroke lay on it, or by the words written on it. Null when nothing was drawn over or written. */
export function describeMarks(marks: Mark[]): string | null {
  const lines = marks.flatMap((mark) => {
    const said = mark.note ? JSON.stringify(mark.note) : null;
    if (said && !mark.all.length) return [`Written on the page, on nothing of its own: ${said}`];
    return mark.all.map((one) => describe(one, said ? `Written ${said} on` : mark.how === "around" ? "Drawn around" : "Drawn on"));
  }).filter((line): line is string => line !== null);
  return lines.length ? lines.join("\n") : null;
}

/**
 * A stroke as it lies on the picture: a ring (a closed stroke), a line, or a note of words; whether it is in
 * white chalk or black marker; and the places it goes through, in the picture's pixels. A note's places are
 * the two ends of the line its letters stand on.
 */
export type Shape = { kind: "ring" | "line" | "note"; colour: "white" | "black"; points: [number, number][]; note?: string };
/** The most strokes told, and the most places of one. */
const MOST_SHAPES = 40;
const MOST_PLACES = 16;
/** How far from the picture a place may be said to be, in pixels: more than this is no place on it. */
const FARTHEST = 100_000;

/** What a page says of where its strokes are, kept as far as it can be trusted. What is not a stroke is left out. */
export function takenShapes(given: unknown): Shape[] {
  const shapes: Shape[] = [];
  for (const one of Array.isArray(given) ? given : []) {
    if (shapes.length >= MOST_SHAPES) break;
    if (!one || typeof one !== "object" || !["ring", "line", "note"].includes(one.kind) || !["white", "black"].includes(one.colour) || !Array.isArray(one.points)) continue;
    const place = (point: unknown) => Array.isArray(point) && point.length === 2 && point.every((part) => typeof part === "number" && Number.isFinite(part) && Math.abs(part) <= FARTHEST);
    if (!one.points.length || !one.points.every(place)) continue;
    const points = (one.points as [number, number][]).slice(0, MOST_PLACES).map(([x, y]) => [Math.round(x), Math.round(y)] as [number, number]);
    if (one.kind !== "note") {
      shapes.push({ kind: one.kind, colour: one.colour, points });
      continue;
    }
    const note = typeof one.note === "string" ? one.note.replace(/\s+/g, " ").trim().slice(0, MOST_NOTE) : "";
    if (note) shapes.push({ kind: "note", colour: one.colour, points: points.slice(0, 2), note });
  }
  return shapes;
}

/** What a model is told of where each stroke is: a line for each, in its turn, under one that says what the numbers are. Null when there are none. */
export function describeShapes(shapes: Shape[]): string | null {
  if (!shapes.length) return null;
  const place = ([x, y]: [number, number]) => `${x},${y}`;
  const lines = shapes.map((shape, i) => {
    if (shape.kind === "note") return `${i + 1}. Written ${JSON.stringify(shape.note)}, ${shape.colour}, from ${place(shape.points[0])} to ${place(shape.points.at(-1)!)}`;
    return `${i + 1}. A ${shape.kind}, ${shape.colour}: ${shape.points.map(place).join(" ")}`;
  });
  return ["Where each note is, in the picture's pixels:", ...lines].join("\n");
}

/** A comment left on the page: its notes, the first and those added after, and what it was left on. */
export type Comment = { notes: string[]; all: Pointed[] };
/** The most letters of one note of a comment. */
const MOST_COMMENT = 500;
/** The most comments taken at once, and the most notes of one. */
const MOST_COMMENTS = 30;

/** What a page says was commented, kept as far as it can be trusted. A comment with no note is left out. */
export function takenComments(given: unknown): Comment[] {
  const comments: Comment[] = [];
  for (const one of Array.isArray(given) ? given : []) {
    if (!one || typeof one !== "object" || !Array.isArray(one.notes)) continue;
    const notes = (one.notes as unknown[]).map((note) => (typeof note === "string" ? note.replace(/\s+/g, " ").trim().slice(0, MOST_COMMENT) : "")).filter(Boolean).slice(0, MOST_COMMENTS);
    if (!notes.length) continue;
    const all = (Array.isArray(one.all) ? (one.all as unknown[]) : []).map((each) => (each && typeof each === "object" ? taken(each as Record<string, unknown>) : null)).filter((each): each is Pointed => each !== null).slice(0, MOST_POINTED);
    for (const each of all) delete each.hover;
    comments.push({ notes, all });
    if (comments.length === MOST_COMMENTS) break;
  }
  return comments;
}

/** What a model is told of comments: a line for each note, with what it was left on. Null when there are none. */
export function describeComments(comments: Comment[]): string | null {
  const lines = comments.flatMap((comment) =>
    comment.notes.flatMap((note) => {
      const said = JSON.stringify(note);
      if (!comment.all.length) return [`Comment on the page, on nothing of its own: ${said}`];
      return comment.all.map((one) => describe(one, `Comment ${said} on`));
    }),
  ).filter((line): line is string => line !== null);
  return lines.length ? lines.join("\n") : null;
}
