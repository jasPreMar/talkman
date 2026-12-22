// The record of what the designer decided: one line for each decision, added as it is made and never changed.
//
// It says what happened and nothing of what it means: the words that led to a change, what was pointed at,
// what changed in the files, and what was taken back or put back. Whether a change stood is not said, since it
// is only known by what came after it, and that is the next lines. What it means is the pattern agent's to
// read (see keeper.ts), as often as wanted: the record is the truth, and the book can be written again from it.
//
// Words that led to no change are not in it: a microphone hears whole meetings. It is worked out from the
// files, never from what the model said, and it knows nothing of pi, of a page or of a model.
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { basename, isAbsolute, join, relative } from "node:path";
import { diff } from "../handoff.ts";
import { talkmanHome } from "../home.ts";
import type { Change } from "../steps.ts";

/** What was decided: a change asked for, a dial moved, or the way back or forward taken. */
export type DecisionKind = "change" | "dial" | "undo" | "redo" | "reset" | "version";
export type Decision = {
  id: string;
  /** When, as an ISO time. */
  at: string;
  /** The app's folder, or a website's. */
  app: string;
  /** Which sitting it was made in. */
  session: string;
  kind: DecisionKind;
  /** The words that led to it. */
  asked?: string;
  /** What was pointed at or drawn on with those words. */
  pointed?: string;
  /** What changed, file by file, as lines taken out and put in. */
  changes?: { file: string; diff: string }[];
  /** The patterns the model had been given in full when it did this, by name. */
  had?: string[];
  /** In words: the dial and its values, or what was gone back to. */
  what?: string;
};
/** What is given to be written down. */
export type Made = { kind: DecisionKind; asked?: string; pointed?: string; changes?: Change[]; what?: string; had?: string[] };

/** The most kept of the words, of what was pointed at, of one file's change, and of files. */
const WORDS = 1_500;
const DIFF = 3_000;
const FILES = 8;
/** The most cells the comparison of two texts may take: past that, only what went and what came is said. */
const CELLS = 1_000_000;

/** Where the memory is kept: `TALKMAN_MEMORY` names another folder. */
export function memoryDir(): string {
  return process.env.TALKMAN_MEMORY || join(talkmanHome(), "memory");
}

/** The end of a text that is too long: what was said last is nearest to the change. */
const ending = (text: string) => (text.length > WORDS ? `…${text.slice(-WORDS)}` : text);

/** What changed between two texts. Only the part between what both begin and end with is compared, so a large file costs little. */
export function changeOf(before: string | null, after: string | null): string {
  const a = before === null ? [] : before.split("\n");
  const b = after === null ? [] : after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  // One line either side is kept, to say where it is.
  const part = (lines: string[]) => lines.slice(Math.max(0, head - 1), lines.length - Math.max(0, tail - 1));
  const [was, now] = [part(a), part(b)];
  const said = was.length * now.length <= CELLS ? diff(before === null ? null : was.join("\n"), after === null ? null : now.join("\n")) : [...was.map((line) => `- ${line}`), ...now.map((line) => `+ ${line}`)].join("\n");
  return said.length > DIFF ? `${said.slice(0, DIFF)}\n…` : said;
}

const named = (path: string, app: string) => {
  const inside = relative(app, path);
  return !inside || inside.startsWith("..") || isAbsolute(inside) ? path : inside;
};

export class Record {
  readonly file: string;
  private readonly session: string;

  constructor(dir: string, session: string = randomBytes(3).toString("hex")) {
    this.file = join(dir, "decisions.jsonl");
    this.session = session;
  }

  /** Writes a decision down, and gives it. A step that changed no file is no decision. */
  add(app: string, made: Made, now: Date = new Date()): Decision | null {
    if (made.kind === "change" && !made.changes?.length) return null;
    const changes = made.changes?.slice(0, FILES).map((change) => ({ file: named(change.path, app), diff: changeOf(change.before, change.after) }));
    const decision: Decision = {
      id: randomBytes(4).toString("hex"),
      at: now.toISOString(),
      app,
      session: this.session,
      kind: made.kind,
      ...(made.asked?.trim() ? { asked: ending(made.asked.trim()) } : {}),
      ...(made.pointed?.trim() ? { pointed: ending(made.pointed.trim()) } : {}),
      ...(changes?.length ? { changes } : {}),
      ...(made.had?.length ? { had: made.had } : {}),
      ...(made.what ? { what: made.what } : {}),
    };
    mkdirSync(join(this.file, ".."), { recursive: true });
    // One write of one line, so that two Talkmans writing at once do not mix.
    appendFileSync(this.file, `${JSON.stringify(decision)}\n`);
    return decision;
  }

  /**
   * The decisions written after the first `from` bytes of the record, each with the byte its line ends at. A
   * line that is not whole yet is left for the next time, and one that cannot be read is passed over.
   */
  after(from = 0): { decision: Decision; end: number }[] {
    if (!existsSync(this.file)) return [];
    const bytes = readFrom(this.file, from);
    const out: { decision: Decision; end: number }[] = [];
    let at = 0;
    for (let stop = bytes.indexOf(10, at); stop >= 0; stop = bytes.indexOf(10, at)) {
      try {
        const decision = JSON.parse(bytes.subarray(at, stop).toString("utf8")) as Decision;
        if (typeof decision?.id === "string") out.push({ decision, end: from + stop + 1 });
      } catch {
        // Not a decision.
      }
      at = stop + 1;
    }
    return out;
  }
}

/** The bytes of a file from one on. */
function readFrom(file: string, from: number): Buffer {
  if (!from) return readFileSync(file);
  const open = openSync(file, "r");
  try {
    const bytes = Buffer.alloc(Math.max(0, fstatSync(open).size - from));
    readSync(open, bytes, 0, bytes.length, from);
    return bytes;
  } finally {
    closeSync(open);
  }
}

/** What the model had been given, as text. */
const hadBy = (one: Decision) => (one.had ?? []).join(", ");
/** Several decisions, one after another. */
export const toldAll = (all: Decision[]) => all.map((one, i) => told(one, i ? hadBy(all[i - 1]) : "")).join("\n\n");

const KINDS: { [K in DecisionKind]: string } = {
  change: "Asked for a change",
  dial: "Moved a dial by hand",
  undo: "Took a change back",
  redo: "Put a change back that had been taken back",
  reset: "Took every change back",
  version: "Went to another version",
};

/** A decision as the pattern agent is shown it. `had` is what the model had been given at the one before: said again only when it is another. */
export function told(one: Decision, had = ""): string {
  const lines = [`### ${one.id}`, `${KINDS[one.kind]}, in ${basename(one.app)}, sitting ${one.session}, ${one.at.slice(0, 16).replace("T", " ")}.`];
  if (one.asked) lines.push(`Said: ${one.asked}`);
  if (one.pointed) lines.push(`Pointed at: ${one.pointed}`);
  if (one.what) lines.push(one.what);
  if (hadBy(one) !== had) lines.push(`The model had these patterns from here on: ${hadBy(one) || "none"}.`);
  for (const change of one.changes ?? []) lines.push(`${change.file}:\n${change.diff.replace(/^/gm, "    ")}`);
  return lines.join("\n");
}
