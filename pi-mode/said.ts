// What passes between pi and a page: how things stand, which pi tells every page (`State`), the lines of the
// status panel (`Line`), and what a page says to pi and what the channel says to pi for a page (`Said`), each
// kind with exactly what goes with it.
//
// A page says things with a POST to /say (see page.ts): a kind, `type`, and whatever goes with it. That is
// checked here, once, where it arrives. A kind nobody knows, or one with what goes with it missing or of the
// wrong sort, is not taken. So whatever goes on past the channel is one of these, and nothing after needs to
// look again at what sort a field is.
//
// The channel also says some things for a page itself, from what came another way: the keys held to point,
// pointing switched, comments, where the dials are, and a drawing. A page cannot say those to /say.
//
// This file knows nothing of pi, and needs nothing of Node: the page script (overlay.js) is checked against it.
import { type Comment, type Mark, type Pointed, type Shape, takenAll } from "./pointed.ts";

/**
 * The tools, of which one is on at a time. With "point" nothing of the mode's is over the page. "inspect" is
 * pointing switched on: the page shows what is under the pointer, and says what is pointed at. "pencil" draws
 * a note with a drag, "text" starts a typed note with a click, and "comment" leaves a comment where clicked.
 */
export const TOOLS = ["point", "inspect", "pencil", "text", "comment"] as const;
export type Tool = (typeof TOOLS)[number];

/** The values of each panel of dials, by panel and then by key. */
export type Values = Record<string, Record<string, unknown>>;

/** How things stand: what every page is told, whole, each time any of it changes. */
export type State = {
  /** pi is at work on something asked. */
  working: boolean;
  /** The file being edited, from the project's folder, or null. */
  file: string | null;
  /** The last line the mode showed: what changed, or what was taken back. */
  line: string | null;
  /** Where in `file` the edit is, or null when that is not known. */
  at: At | null;
  /** The tool that is on, the one of them. */
  tool: Tool;
  /** The recorder of the keys held to point is open on the page. Not there when closed. */
  recording?: true;
  /** How many times the keys held to point have been saved since the channel was made: a page that sees it change asks for them anew. Not there until they are. */
  keysSaved?: number;
  /** A change was taken back and can be put back. Not there when none can. */
  redo?: true;
  /** There is a change in the files that a reset would take back: the page's Reset can be pressed. Not there when there is none. */
  reset?: true;
  /** Talkman rests: a page put it away, the mode is off, and the page may start it again. Not there otherwise. */
  resting?: true;
  /** How much of the model's limit is used, from 0 to 1, as the service last said. Not there until it has said. */
  usage?: number;
  /** pi is not listening for a voice: "off" when listening is switched off, "none" when this pi has no hearing at all. Not there while it listens. */
  hearing?: "off" | "none";
  /** A voice is being heard, now. Not there otherwise. */
  speaking?: true;
  /** The model in use, by its id, and those a page may pick from, each with the name to show it by. Not there when none is offered. */
  model?: { now: string; choices: { id: string; label: string }[] };
  /** How hard the model thinks: what is chosen ("auto", or an effort), the effort in use, and those a page may pick from. Not there when none is offered. */
  effort?: { now: string; level: string; choices: string[] };
  /** Whether what the computer plays is heard as well as the microphone: "on" while it is, "off" when it is not and could be. Not there when this pi has no way to hear it. */
  computer?: "on" | "off";
  /** The microphones there are to listen with, and the one in use. Not there where pi cannot say. */
  mics?: { id: string; name: string }[];
  mic?: string;
  /** The dials: "on" while a panel is up or can be, "making" while one is made for the last change, "none" where this app cannot have them. Not there when the tool is off. */
  dials?: "on" | "making" | "none";
  /** Why the dials cannot be had here, in a few words, with "none". */
  dialsWhy?: string;
  /** Values a page is to put into its dials, for a panel that came back or a dial move taken back or put back. Not there otherwise. */
  dialSet?: Values;
  /** The versions, each by its id and name, in order, and the id of the one selected. Only while the dials are on. */
  versions?: { id: number; name: string }[];
  version?: number;
  /** How many patterns have come to the book of what the designer has settled since pi started: a page that sees it grow shows that one came. Not there until one has. */
  patterns?: number;
};

/**
 * Where an edit is: the file by its whole path, since a page may know its code by that and not from the
 * project's folder, and ranges of lines, counted from 1, both ends in. Before the edit is `written` the lines
 * are of the file as it still is; after, of the file as it now is, which the page may take a moment to draw.
 * With `early` the edit is not written yet, but as much of it as is typed has been put in the file for the
 * page to draw: the lines are of that, and `piece` is the number of what was put there, counted through all
 * that ever were. A page says `drawn` with that number when it has drawn the piece and nothing failed.
 */
export type At = { path: string; lines: [from: number, to: number][]; written: boolean; early?: boolean; piece?: number };

/** A pattern as a page lists it: its name in the book, its title, what it says in one line, the situation it is for, its problem, its solution and why that solves it, the names of the larger ones it is part of and of those that are part of it, and how it stands. `fresh` on one that came since pi started. */
export type Pattern = { name: string; title: string; about: string; when: string; problem: string; solution: string; why: string; larger: string[]; parts: string[]; standing: string; fresh?: true };

/** A picture a page sends: the picture itself in base64, and what kind it is. */
export type Picture = { data: string; mimeType: string };
/**
 * What a page drew: a picture of itself with the notes on it, the same without them, and the notes alone,
 * each when it could be taken; where each stroke is; and what each note was drawn round or on.
 */
export type Drawing = { picture: Picture | null; clean: Picture | null; ink: Picture | null; shapes: Shape[]; marks: Mark[] };

/**
 * A line of the status panel: something pi was given or did, said when it happened. `run` is the same for
 * every line of one pi and `n` counts them, so a page can tell a line it has from one it has not. `kind` says
 * what the line is: "asked" (what was asked), "pointed" (what was pointed at with it), "doing" (a tool of the
 * model's began), "outcome" (what changed, worked out from the files, with `ok` when a change was made),
 * "notice" (something the mode says, with its `level`), "model" (words the model wrote) and "trouble".
 */
export type Line = { run: string; n: number; at: number; kind: LineKind; text: string; ok?: boolean; level?: Level };
export type LineKind = "asked" | "pointed" | "doing" | "outcome" | "notice" | "model" | "trouble";
/** How much a notice matters, as pi's own notices have it. */
export type Level = "info" | "warning" | "error";


/** What a page says to /say. */
export type PageSaid =
  /** A page just loaded, at `url`, and whether it shows an error of its development server's. */
  | { type: "hello"; url: string; failing?: boolean }
  /** Whether the page shows an error of its development server's, each time that changes. */
  | { type: "page"; failing: boolean }
  /** The page was brought to the front, or clicked. */
  | { type: "front" }
  /** Something went wrong on the page. */
  | { type: "error"; message: string }
  /** A piece of a change written early was drawn, and nothing failed. */
  | { type: "drawn"; piece: number }
  /** What is pointed at: all that is locked, and what the pointer is over. `kept` when pointing is off and it is what stays locked. */
  | { type: "pointed"; all: Pointed[]; kept: boolean }
  /** Whether the page has notes drawn on it that were not sent. */
  | { type: "ink"; on: boolean }
  /** Words typed on the status panel's line, to be asked. */
  | { type: "ask"; text: string }
  /** The model picked, by its id. */
  | { type: "model"; id: string }
  /** The microphone picked, by its id. */
  | { type: "mic"; id: string }
  | { type: "effort"; level: string }
  /** Listening switched, and hearing the computer switched. */
  | { type: "voice" }
  | { type: "computer" }
  /** Take back the last change, put it back, or take back every change. */
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset" }
  /** The dials tool switched. */
  | { type: "dials" }
  /** Talkman put away, what pi is doing stopped, and Talkman started again. */
  | { type: "end" }
  | { type: "stop" }
  | { type: "start" }
  /** A version made, with DialKit's name for it when it has one; one selected, removed, or renamed. */
  | { type: "version"; name?: string }
  | { type: "select"; id: number }
  | { type: "remove"; id: number }
  | { type: "rename"; id: number; name: string };

/** What the channel says for a page, from what came another way than /say. */
export type ChannelSaid =
  /** The keys held to point, each one key or several held together. */
  | { type: "keys"; keys: string[][] }
  | { type: "point"; on: boolean }
  | { type: "comments"; comments: Comment[] }
  | { type: "dialValues"; values: Values }
  | ({ type: "drawing" } & Drawing);

/** Anything said for a page: what the channel gives pi. */
export type Said = PageSaid | ChannelSaid;
export type PageKind = PageSaid["type"];
/** One kind of what is said, by its type. */
export type SaidOf<K extends Said["type"]> = Extract<Said, { type: K }>;

/** Every kind a page may say. */
export const PAGE_KINDS = ["hello", "page", "front", "error", "drawn", "pointed", "ink", "ask", "model", "mic", "effort", "voice", "computer", "undo", "redo", "reset", "dials", "end", "stop", "start", "version", "select", "remove", "rename"] as const satisfies readonly PageKind[];
// Each kind of PageSaid is in the list: this does not compile when one is missing.
const _every: Exclude<PageKind, (typeof PAGE_KINDS)[number]> extends never ? true : never = true;
void _every;

/** Whether a word is a kind a page may say. */
export function isPageKind(type: unknown): type is PageKind {
  return typeof type === "string" && (PAGE_KINDS as readonly string[]).includes(type);
}

const isString = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";

/**
 * What a page said, from the wire, as one of the kinds a page says with only what goes with it. Null when it
 * is no object with a kind, a kind a page does not say, or what goes with it is missing or of the wrong sort.
 */
export function saidOf(given: unknown): PageSaid | null {
  if (!given || typeof given !== "object" || Array.isArray(given)) return null;
  const said = given as Record<string, unknown>;
  const type = said.type;
  if (!isPageKind(type)) return null;
  switch (type) {
    case "hello":
      if (!isString(said.url) || (said.failing !== undefined && !isBoolean(said.failing))) return null;
      return { type, url: said.url, ...(isBoolean(said.failing) ? { failing: said.failing } : {}) };
    case "page":
      return isBoolean(said.failing) ? { type, failing: said.failing } : null;
    case "error":
      return isString(said.message) ? { type, message: said.message } : null;
    case "drawn":
      return isNumber(said.piece) ? { type, piece: said.piece } : null;
    case "pointed":
      if (said.kept !== undefined && !isBoolean(said.kept)) return null;
      return { type, all: takenAll(said), kept: said.kept === true };
    case "ink":
      return isBoolean(said.on) ? { type, on: said.on } : null;
    case "ask":
      return isString(said.text) ? { type, text: said.text } : null;
    case "model":
    case "mic":
      return isString(said.id) ? { type, id: said.id } : null;
    case "effort":
      return isString(said.level) ? { type, level: said.level } : null;
    case "version":
      if (said.name !== undefined && !isString(said.name)) return null;
      return { type, ...(isString(said.name) ? { name: said.name } : {}) };
    case "select":
    case "remove":
      return isNumber(said.id) ? { type, id: said.id } : null;
    case "rename":
      return isNumber(said.id) && isString(said.name) ? { type, id: said.id, name: said.name } : null;
    case "front":
    case "voice":
    case "computer":
    case "undo":
    case "redo":
    case "reset":
    case "dials":
    case "end":
    case "stop":
    case "start":
      return { type };
  }
}

/**
 * What a page sends to /say, kind by kind: what it says, except that what is pointed at goes as the page has
 * it (each element a record, or `none`), and is made into a list of elements here.
 */
export type PageWire = Exclude<PageSaid, { type: "pointed" }> | { type: "pointed"; all?: Record<string, unknown>[]; none?: boolean; kept?: boolean };
/** What goes with a kind a page sends, besides its type. */
export type WireOf<K extends PageKind> = Omit<Extract<PageWire, { type: K }>, "type">;
/**
 * How a page says something (`talkman.say` in overlay.js): the kind, and what goes with it, which may be left
 * out when nothing must. Gives whether pi took it.
 */
export type Say = <K extends PageKind>(type: K, ...more: {} extends WireOf<K> ? [more?: WireOf<K>] : [more: WireOf<K>]) => Promise<boolean>;
