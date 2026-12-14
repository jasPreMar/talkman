// Writes a change to the app's files while the model is still typing it, a piece at a time, so that the
// app's own dev server shows it building. It knows nothing of pi: it is told the tool calls of one reply as
// they grow, and it is asked what a file truly holds when a tool finally runs.
//
// The rule it keeps: what is on disk early is always a text the check let through (gate.ts), and when the
// reply is over the disk holds exactly what the tools would have written without it. If the reply is
// stopped, or a tool fails, the file goes back to what it was.
//
// The check reads code and does not run it, so a part it lets through can still fail when the page draws it.
// Someone watches the page for that (the page itself, through extension.ts) and says so: then all that was
// written early is taken back. Two things follow from it. Nothing is written early while no one is
// watching. And each part waits for word that the page drew the part before it: a part the page fails on is
// then the last thing put in the file before it is taken back. That matters more than it looks. After an
// error a development server may load the page afresh at the next change to a file, and a page loaded while
// a part that fails is in the file is the app's error page, which does not come back by itself.
import { apply, type LineEdit } from "../lines.ts";
import type { Files } from "../steps.ts";
import { added, byLine, clash, spanOfLines } from "./edits.ts";
import { Gate } from "./gate.ts";
import { guesses, locate } from "./predict.ts";

/** The tools whose calls are drawn while they are typed. */
const WRITES = new Set(["edit", "write"]);
const squash = (text: string) => text.replace(/\s+/g, "");
/** As pi's edit reads a text: every line break is the plain one. */
const plain = (text: string) => text.replace(/\r\n/g, "\n");

/** The longest a part is ever waited for, in ms, however slow the page has been. */
const MOST_HOLD = 3000;
/** How many of the last parts are remembered: when each was written, and how long each took to be drawn. */
const LATELY = 8;

type Call = { name: string; args: Record<string, unknown>; done: boolean; ran: boolean };
/** What a file should hold now. `exact`: no part of it is a guess. `of`: the unfinished edit it shows a part of. */
type Frame = { text: string; exact: boolean; of: string | null };
/**
 * One early write: the file, what it truly holds (null: there is no such file), and what it holds now. When
 * the two are the same, what was written early has been taken back.
 */
export type Early = { path: string; truly: string | null; text: string | null; /** The number of this part among all that were written early. None when it is a taking back. */ piece?: number };

/**
 * What keeps on record what a file truly holds while a part of a change is in it (record.ts keeps it on
 * disk, for a pi that is killed in between). `hold` is called before each part is written, and fails when the
 * record cannot be kept. `release` is called when the file is true again, or someone else's.
 */
export type Keeps = { hold(path: string, truly: string | null, text: string): void; release(path: string): void };

export type Options = {
  /** The app's folder. Its own TypeScript checks what is written early. */
  appDir: string;
  files: Files;
  /** Without one nothing is kept on record: a pi killed while a part is in a file leaves it there. */
  record?: Keeps;
  /** A path as a tool is given it, made whole as pi's tools make it. */
  resolve: (path: string) => string;
  /** The least time between two tries, in ms. */
  gap?: number;
  /**
   * How long the next part waits for word that the page drew the last one (`drawn`), in ms, when no word
   * comes: a part that changes nothing on the page is never said to be drawn. Without it parts do not wait.
   */
  hold?: number;
  /** Whether someone is watching the page, who would say when it fails on a part. Told later with `watch`. Unless said, someone is. */
  watched?: boolean;
  /** Called after each early write, and when one is taken back. */
  wrote?: (write: Early) => void;
  /** Tells the time a try takes, in ms. Tests give one that stands still. */
  clock?: () => number;
};

/** One edit of pi's edit tool, as far as it has arrived: whether its old text is whole, and whether all of it is. */
function stateOf(edit: unknown, last: boolean, callDone: boolean): { old: boolean; done: boolean } {
  const has = (key: string) => typeof (edit as Record<string, unknown> | null)?.[key] === "string";
  if (!last || callDone) return { old: has("oldText"), done: has("oldText") && has("newText") };
  // The last key of the last edit is the one still growing.
  const growing = edit && typeof edit === "object" ? Object.keys(edit).at(-1) : undefined;
  return { old: has("oldText") && growing !== "oldText", done: false };
}

export class Speculator {
  private readonly files: Files;
  private readonly record?: Keeps;
  private readonly resolve: (path: string) => string;
  private readonly gate: Gate;
  private readonly gap: number;
  private readonly hold: number;
  private readonly wrote?: (write: Early) => void;
  private readonly clock: () => number;

  /** The tool calls of this reply, in the order they appeared. */
  private calls = new Map<string, Call>();
  /** What each file held before anything was written early, for every file looked at in this reply. */
  private was = new Map<string, string | null>();
  /** What each file truly holds: what the tools that have run so far left in it. */
  private truth = new Map<string, string | null>();
  /** What was last written to each file, early or by a tool: what the disk holds unless someone else wrote. */
  private last = new Map<string, string | null>();
  /** Which unfinished edit the part on disk belongs to, for each file that holds a part of one. */
  private grown = new Map<string, string | null>();
  /** Files whose last try was held back. They are tried again when another file is written. */
  private waiting = new Set<string>();
  /** When the next try may be made. */
  private nextTry = 0;
  /** The call whose last update was not tried, because it came too soon after the try before it. */
  private untried: string | null = null;
  /** Nothing more is written early until the reply is over. */
  private off = false;
  /** Someone is watching the page. */
  private watched: boolean;
  /** How many parts have been written early, ever. The one watching knows each part by its number. */
  private pieces = 0;
  /** The last part written, while no one has said that the page drew it: its number, and until when the next part waits for that. */
  private undrawn: { piece: number; until: number } | null = null;
  /** When each of the last few parts was written, and how long the last few took to be said drawn, in ms. */
  private writtenAt = new Map<number, number>();
  private took: number[] = [];
  /** The time of the try under way, and when it began by the clock its own work is timed by. */
  private now = 0;
  private began = 0;

  constructor(options: Options) {
    this.files = options.files;
    this.record = options.record;
    this.resolve = options.resolve;
    this.gate = new Gate(options.appDir);
    this.gap = options.gap ?? 120;
    this.hold = options.hold ?? 0;
    this.watched = options.watched ?? true;
    this.wrote = options.wrote;
    this.clock = options.clock ?? (() => performance.now());
  }

  /** Whether anything can be written early at all: only when the app has a TypeScript to check with. */
  get available(): boolean {
    return this.gate.available;
  }

  /** Whether `path`, or with no path any file, holds an early write now: what is drawn is then ahead of what is true. */
  showing(path?: string): boolean {
    if (path !== undefined) return this.last.has(path) && this.last.get(path) !== this.truth.get(path);
    for (const [other, text] of this.last) if (text !== this.truth.get(other)) return true;
    return false;
  }

  /**
   * A tool call of the reply has grown, or (`done`) is whole. Gives what was written to its file, or null.
   * A reply that calls any tool but the ones that write is not drawn early: such a tool would read, or
   * change, what is drawn and not what is true.
   */
  update(id: string, name: string, args: unknown, done = false, now = Date.now()): Early | null {
    if (this.off || !this.available) return null;
    if (!WRITES.has(name)) {
      this.standDown();
      return null;
    }
    // A call is known by its id. Until it has one it cannot be told from another.
    if (!id || this.calls.get(id)?.ran) return null;
    this.calls.set(id, { name, args: args && typeof args === "object" ? (args as Record<string, unknown>) : {}, done, ran: false });
    // Not every update is tried: at most one in every `gap`, and never so many that the work takes more
    // than a fifth of the time. What is drawn early must not hold up the reply itself. Nor is one tried
    // while the page may still fail on the part before it, or while no one is watching the page. An update
    // that is not tried is kept for `flush`.
    if (!this.watched || (!done && this.tooSoon(now))) {
      this.untried = id;
      return null;
    }
    return this.attempt(id, now);
  }

  /** Whether a part written now would come too soon: after the last try, or while the last part is not known to be drawn. */
  private tooSoon(now: number): boolean {
    return now < this.nextTry || (this.undrawn !== null && now < this.undrawn.until);
  }

  /** How long until the update that was not tried may be, in ms. Null: none is waiting, or no one is watching. For a timer. */
  due(now = Date.now()): number | null {
    if (this.untried === null || this.off || !this.watched) return null;
    if (this.calls.get(this.untried)?.done) return 0;
    return Math.max(0, Math.max(this.nextTry, this.undrawn?.until ?? 0) - now);
  }

  /** Tries the update that was not tried when it came, if its time has come. */
  flush(now = Date.now()): Early | null {
    if (this.untried === null || this.off || !this.watched) return null;
    if (!this.calls.get(this.untried)?.done && this.tooSoon(now)) return null;
    return this.attempt(this.untried, now);
  }

  /** Whether someone is watching the page. While no one is, nothing is written early; what is drawn already stays. */
  watch(watched: boolean) {
    this.watched = watched;
  }

  /** The page has drawn part number `piece`, and did not fail on it. The next part need not wait for it any longer. */
  drawn(piece: number, now = Date.now()) {
    const written = this.writtenAt.get(piece);
    if (written !== undefined) {
      this.writtenAt.delete(piece);
      this.took.push(now - written);
      if (this.took.length > LATELY) this.took.shift();
    }
    if (this.undrawn?.piece === piece) this.undrawn = null;
  }

  private attempt(id: string, now: number): Early | null {
    this.untried = null;
    this.now = now;
    const call = this.calls.get(id);
    if (!call || call.ran) return null;
    // The path is whole once something comes after it. Until then it may be the start of a longer one
    // (`app/page.ts` on the way to `app/page.tsx`), and nothing is done on a guess at the file.
    const named = typeof call.args.path === "string" && call.args.path !== "" && (call.done || Object.keys(call.args).at(-1) !== "path");
    const path = named ? this.resolve(call.args.path as string) : null;
    if (!path || !this.gate.judges(path)) return null;
    const started = this.clock();
    this.began = started;
    const shown = this.show(path);
    // A file that was waiting on this one (it takes a name this one did not give out yet) may go now.
    if (shown) for (const other of [...this.waiting]) if (other !== path && !this.off) this.show(other);
    this.nextTry = now + Math.max(this.gap, (this.clock() - started) * 4);
    return shown;
  }

  /** Writes what `path` should hold now, if that is safe and new. Gives what was written, or null. */
  private show(path: string): Early | null {
    const frame = this.frame(path);
    if (frame === null) {
      this.waiting.add(path);
      return null;
    }
    this.waiting.delete(path);
    const truly = this.truth.get(path) ?? null;
    const onDisk = this.last.has(path) ? this.last.get(path)! : truly;
    // Nothing new to see: the same, or the same but for white space (the model has typed an indent).
    if (frame.text === onDisk || (!frame.exact && onDisk !== null && squash(frame.text) === squash(onDisk))) return null;
    // Someone else has changed the file: it is theirs, and nothing more is written early in this reply.
    if (this.files.read(path) !== onDisk) {
      this.off = true;
      this.record?.release(path);
      return null;
    }
    try {
      // What the file truly holds is on record before a part of the change is in it, or the part is not written.
      this.record?.hold(path, truly, frame.text);
      this.files.write(path, frame.text);
    } catch {
      this.off = true;
      // A part written before this one is still in the file, and stays on record. Otherwise nothing is held.
      if (!this.showing(path)) this.record?.release(path);
      return null;
    }
    this.last.set(path, frame.text);
    this.grown.set(path, frame.of);
    // What the file truly holds, written back because nothing of the change can be shown any more, is no
    // part of it. The page may still fail on the part it takes away, so the wait for that one stands.
    if (frame.text === truly) {
      const back = { path, truly, text: frame.text };
      this.wrote?.(back);
      return back;
    }
    this.pieces += 1;
    if (this.hold > 0) {
      // The wait is for the page, so it counts from when the part was put in the file: checking it first
      // took a while, most of all the first time. A page that has been slow to draw is waited for longer:
      // twice as long as it has lately taken.
      const written = this.now + (this.clock() - this.began);
      this.undrawn = { piece: this.pieces, until: written + Math.min(MOST_HOLD, Math.max(this.hold, 2 * Math.max(0, ...this.took))) };
      this.writtenAt.set(this.pieces, written);
      for (const old of this.writtenAt.keys()) if (old <= this.pieces - LATELY) this.writtenAt.delete(old);
    }
    const early = { path, truly, text: frame.text, piece: this.pieces };
    this.wrote?.(early);
    return early;
  }

  /** What `path` should hold now, going by every call of this reply that names it. Null: nothing safe to show. */
  private frame(path: string): Frame | null {
    if (!this.was.has(path)) {
      const text = this.files.read(path);
      this.was.set(path, text);
      this.truth.set(path, text);
      this.gate.remember(path, text);
    }
    /** The file was not there when the reply began. */
    const fresh = this.was.get(path) === null;
    let text = this.truth.get(path) ?? "";
    for (const [id, call] of this.calls) {
      const args = call.args;
      if (call.ran || typeof args.path !== "string" || this.resolve(args.path) !== path) continue;
      if (call.name === "write") {
        // Nothing of the file is typed yet: nothing to show, and a new file is not made empty.
        if (typeof args.content !== "string") return fresh ? null : this.settle(path, text, true);
        if (call.done) {
          text = args.content;
          continue;
        }
        const best = this.best(path, text, 0, text.length, args.content);
        // Nothing more of it can be shown yet. What is on disk stays: a part already drawn is not taken
        // away again, and a new file is not made empty.
        if (best === null) return this.grown.get(path) === id || fresh ? null : this.settle(path, text, true);
        // A new file that begins with an empty line: all that can be shown of it yet is nothing.
        if (fresh && !best.trim()) return null;
        return { text: best, exact: false, of: id };
      }
      // An edit of a file that is not there will fail: nothing of it is shown, and no file is made for it.
      if (fresh && this.truth.get(path) === null) return null;
      const edits: unknown[] = Array.isArray(args.edits) ? args.edits : [];
      if (edits.some(byLine)) {
        // Edits by line: the place is two numbers, known before any of the new text is typed.
        const made = this.byLine(path, id, call, edits as Partial<LineEdit>[], text);
        if ("frame" in made) return made.frame;
        text = made.text;
        continue;
      }
      // Every finished edit of the call is placed in the file as it was before the call, as pi's edit places them.
      const spans: { a: number; b: number; to: string }[] = [];
      let growing: { a: number; b: number; typed: string; k: number } | null = null;
      for (let k = 0; k < edits.length; k++) {
        const edit = edits[k] as { oldText: string; newText: string };
        const state = stateOf(edit, k === edits.length - 1, call.done);
        if (!state.done && !(state.old && typeof edit.newText === "string")) continue;
        const old = plain(edit.oldText);
        const at = locate(text, old);
        // Not there, or there more than once: the tool will refuse the call, or find it some other way.
        if (at < 0) return this.settle(path, text, true);
        if (state.done) spans.push({ a: at, b: at + old.length, to: plain(edit.newText) });
        else growing = { a: at, b: at + old.length, typed: plain(edit.newText), k };
      }
      spans.sort((x, y) => x.a - y.a);
      for (let k = 1; k < spans.length; k++) if (spans[k].a < spans[k - 1].b) return this.settle(path, text, true);
      // The finished ones are made, and the growing one moves with those above it.
      let out = "";
      let at = 0;
      let shift = 0;
      for (const span of spans) {
        if (growing && span.b <= growing.a) shift += span.to.length - (span.b - span.a);
        else if (growing && span.a < growing.b) return this.settle(path, text, true);
        out += text.slice(at, span.a) + span.to;
        at = span.b;
      }
      out += text.slice(at);
      if (!call.done) {
        if (!growing) return this.settle(path, out, false);
        const best = this.best(path, out, growing.a + shift, growing.b + shift, growing.typed);
        const of = `${id}/${growing.k}`;
        // Nothing more of this edit can be shown yet: what is drawn of it stays, and is not taken away again.
        if (best === null) return this.grown.get(path) === of ? null : this.settle(path, out, false);
        return { text: best, exact: false, of };
      }
      text = out;
    }
    return this.settle(path, text, true);
  }

  /**
   * One call of the edit by line, as far as it has arrived. Gives `frame` when that settles what the file
   * should hold now (null: nothing safe to show), or `text` when the call is whole: the file after it.
   */
  private byLine(path: string, id: string, call: Call, edits: Partial<LineEdit>[], text: string): { frame: Frame | null } | { text: string } {
    const whole: LineEdit[] = [];
    let growing: { from: number; to: number; typed: string; k: number } | null = null;
    for (let k = 0; k < edits.length; k++) {
      const edit = edits[k];
      if (typeof edit?.from !== "number" || typeof edit.to !== "number" || typeof edit.text !== "string") continue;
      // The last edit is the one still growing. Its numbers are whole only when its text is what is being
      // typed: a number still arriving reads as a smaller one (`1` on the way to `14`).
      if (k < edits.length - 1 || call.done) whole.push({ from: edit.from, to: edit.to, text: edit.text });
      else if (Object.keys(edit).at(-1) === "text") growing = { from: edit.from, to: edit.to, typed: edit.text, k };
    }
    let out = text;
    try {
      if (whole.length) out = apply(text, whole);
    } catch {
      // The tool will refuse the call: nothing of it is shown.
      return { frame: this.settle(path, text, true) };
    }
    if (call.done) return { text: out };
    if (!growing) return { frame: this.settle(path, out, false) };
    const last = growing;
    if (whole.some((edit) => clash(edit, last))) return { frame: this.settle(path, text, true) };
    // The finished edits above it have moved the lines it names.
    const moved = added(text, whole.filter((edit) => edit.from < last.from));
    const span = spanOfLines(out, last.from + moved, last.to + moved);
    if (span === undefined) return { frame: this.settle(path, text, true) };
    const of = `${id}/${last.k}`;
    const stays = () => (this.grown.get(path) === of ? null : this.settle(path, out, false));
    // Text put in at the very top has no line before it to stand after: it is shown when it is whole.
    if (span === null) return { frame: stays() };
    const best = this.best(path, out, span.a, span.b, span.lead + last.typed);
    // Nothing more of this edit can be shown yet: what is drawn of it stays, and is not taken away again.
    return { frame: best === null ? stays() : { text: best, exact: false, of } };
  }

  /** A file made only of finished edits: shown if it passes the check (it may be one half of a pair of edits). */
  private settle(path: string, text: string, exact: boolean): Frame | null {
    return this.gate.check(path, text).ok ? { text, exact, of: null } : null;
  }

  /** The first guess at the file, for an edit still being typed, that passes the check. */
  private best(path: string, file: string, a: number, b: number, typed: string): string | null {
    for (const guess of guesses(file, a, b, typed)) if (this.gate.check(path, guess).ok) return guess;
    return null;
  }

  /**
   * A tool is about to run on `path`: what it must take the file to hold. The disk may hold an early write,
   * and the tool is given the file as it truly is, so that it does exactly what it would have done. With
   * `text` null there is truly no such file. Null: read the disk, for nothing here says otherwise (nothing
   * was written early, or someone else has changed the file since).
   */
  held(path: string): { text: string | null } | null {
    if (!this.last.has(path) || this.files.read(path) !== this.last.get(path)) return null;
    return { text: this.truth.get(path) ?? null };
  }

  /** A tool has run, and `path` now holds `text`. */
  ran(id: string, path: string, text: string | null) {
    const call = this.calls.get(id);
    if (call) call.ran = true;
    // What the file holds is the tool's own: it is true, and off the record.
    this.record?.release(path);
    if (!this.was.has(path)) return;
    this.truth.set(path, text);
    this.last.set(path, text);
    this.grown.delete(path);
  }

  /** A tool has failed and changed nothing: what was drawn of its change is taken back. */
  failed(id: string, path: string) {
    const call = this.calls.get(id);
    if (call) call.ran = true;
    this.back(path);
  }

  /** Puts back what `path` truly holds, if what was written early is still there. Whether it was put back. */
  private back(path: string): boolean {
    if (!this.last.has(path)) return false;
    const last = this.last.get(path) ?? null;
    const truly = this.truth.get(path) ?? null;
    // Nothing to take back, or someone else has changed the file since: then it is theirs.
    if (last === truly || this.files.read(path) !== last) {
      this.record?.release(path);
      return false;
    }
    try {
      if (truly === null) this.files.remove(path);
      else this.files.write(path, truly);
    } catch {
      // The part is still in the file, and stays on record: the next pi to start puts the file back.
      return false;
    }
    this.last.set(path, truly);
    this.grown.delete(path);
    // The file is back before its record goes: killed in between, the record says what the file already holds.
    this.record?.release(path);
    this.wrote?.({ path, truly, text: truly });
    return true;
  }

  /**
   * The reply is over. Every early write that no tool made true is taken back: the reply was stopped, or
   * its tools did not run. Gives the files put back. What comes next is a new reply.
   */
  takeBack(): string[] {
    const back = [...this.last.keys()].filter((path) => this.back(path));
    this.calls = new Map();
    this.was = new Map();
    this.truth = new Map();
    this.last = new Map();
    this.grown = new Map();
    this.waiting = new Set();
    this.nextTry = 0;
    this.untried = null;
    this.undrawn = null;
    this.off = false;
    return back;
  }

  /** Takes back every early write now, and writes nothing more early until the reply is over. Gives the files put back. */
  standDown(): string[] {
    this.off = true;
    this.untried = null;
    this.undrawn = null;
    this.waiting = new Set();
    return [...this.last.keys()].filter((path) => this.back(path));
  }
}
