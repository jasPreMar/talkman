// The history of changes: everything one run wrote is one step, which can be taken back and put forward.
//
// It knows nothing of pi. A run "touches" each file before writing it, so what the file held is kept; when
// the run ends, the files that now differ are the step. Undo and redo move whole steps, and never write
// over a file that something else has changed since. A reset puts every file back as it was before the first
// step, and is itself one step, so that one undo takes it back.
//
// A step can also carry a dial layer: dial code added over its files after the run, the "dialled" text over
// the "plain" text the step left. The layer is put on and taken off, and at the end baked: the values last
// told are written into plain code, which becomes what the step left.
//
// The step's text is never written over a file that something else has changed beside the dials: the dials
// are taken out of the file as it is now, and the change is kept.
//
// A dial moved on a layer that is on is a step too: a move, kept on the layer, which writes no file. Undo and
// redo walk the moves of the current step's layer, while it is on, before they move a step. A new step of
// either kind drops what could be redone.
//
// A line may start with a base: a layer from another line, whose dials are up when nothing has been done in
// this one. Reset then goes back to the base: its files, and its dials as they started.
//
// On a site the dials are a file (site/dials.ts): a dial move there is an ordinary step that carries the move
// (`dial`), so its undo and redo are said by the values; and the dials added after a request are amended into
// that request's step, so one undo takes both back.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";

/** One file of a step. `null` is "no such file". */
export type Change = { path: string; before: string | null; after: string | null };
/** The values of each panel of dials, by panel and then by key. */
export type Values = Record<string, Record<string, unknown>>;
/**
 * Only the dials that were moved: each value of `latest` that is not as it was in `first`. A dial not moved is
 * left out, so a file changed beside its dials is baked with what its config says now.
 */
export function movedOf(first: Values, latest: Values): Values {
  const out: Values = {};
  for (const [id, values] of Object.entries(latest)) {
    for (const [path, value] of Object.entries(values ?? {})) {
      if (isDeepStrictEqual(first[id]?.[path], value)) continue;
      out[id] = { ...out[id], [path]: value };
    }
  }
  return out;
}

/** One file of a dial layer: what the step left, and the same with dials in it. */
export type LayerFile = { path: string; plain: string; dialled: string };
/**
 * `first` is where the dialled text's own config starts each dial, as the page told it when the panel came up:
 * it is never changed. `baked` is what the values were at the last bake, which the plain text now holds.
 * `latest` is what they are.
 */
export type Layer = { files: LayerFile[]; first: Values; baked?: Values; latest: Values; moves?: Move[]; done?: number };
/** A dial move: the values of a layer before it and after it. A layer's `moves` are in order, and `done` of them are in effect. */
export type Move = { from: Values; to: Values };
/** `asked` is what was asked for it; `reset` is a reset's step; `dial` the move a step of a site's dials is. */
export type Step = { changes: Change[]; layer?: Layer; asked?: string; reset?: true; dial?: Move };
/** What is written down as it happens, so the history can be rebuilt. */
export type Entry =
  | { kind: "step"; step: Step }
  | { kind: "undo"; move?: true }
  | { kind: "redo"; move?: true }
  | { kind: "move"; latest: Values }
  | { kind: "layer"; layer: Layer }
  | { kind: "values"; latest: Values }
  | { kind: "baked"; files: { path: string; plain: string }[] }
  | { kind: "amend"; changes: Change[] };
/**
 * What a bake did with each file: `kept` holds the values written in, and is what the step left now; `back`
 * is plain again with nothing moved; `beside` was changed by something else, and has had the dials taken out
 * of it as it is, with the change kept (it is not the step's); `lost` is a file whose moved values are not in
 * it; `stuck` still has dials that could not be taken out.
 */
export type Baked = { kept: string[]; back: string[]; lost: string[]; beside: string[]; stuck: string[] };
/**
 * Takes the dials out of `now`, a file of a layer whose step left `plain`, writing `values` in. Gives the
 * text, `now` itself when there are none in it, or null when they cannot be taken out.
 */
export type Baker = (plain: string, now: string, values: Values, path: string) => string | null;
/**
 * What an undo, a redo or a reset did: the files put back, and the ones left alone because they were changed since.
 * `moved` is whether any file was put back. The history moves past the step either way, so a step whose
 * files were all changed by hand does not stand in the way of the one before it.
 */
export type Moved = { moved: boolean; restored: string[]; left: string[]; dial?: Move };

/** Turns are counted across every line, so that no two lines are ever at the same turn. */
let turned = 0;

const movesOf = (layer: Layer) => layer.moves ?? [];
const doneOf = (layer: Layer) => Math.min(layer.done ?? movesOf(layer).length, movesOf(layer).length);

export interface Files {
  read(path: string): string | null;
  write(path: string, text: string): void;
  remove(path: string): void;
}

/** The real files. */
export const disk: Files = {
  read(path) {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return null;
    }
  },
  write(path, text) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  },
  remove(path) {
    rmSync(path, { force: true });
  },
};

export class History {
  private readonly files: Files;
  private readonly record: (entry: Entry) => void;
  /** Takes dials out of a file changed beside them, for takeOff and undo. Without it such a file is left. */
  private readonly takeOut: Baker | null;
  private steps: Step[] = [];
  /** How many of the steps are in the files now. The ones past it were undone. */
  private at = 0;
  /** What each file touched in this run held before. */
  private kept = new Map<string, string | null>();
  /** The current step's dialled files are in the files now. Never true after a rebuild. */
  private on = false;
  /** Which turn of all lines' the current step is: a new one each time it becomes another, made, taken back or put forward. */
  private turns = ++turned;
  /** What is current before the first step: the base, as it is now and as it was given. */
  private base: Step | null;
  private readonly origin: Step | null;

  constructor(files: Files, entries: Entry[] = [], record: (entry: Entry) => void = () => {}, takeOut: Baker | null = null, base: Layer | null = null) {
    this.files = files;
    this.record = record;
    this.takeOut = takeOut;
    // A base has no moves in this line.
    const { moves: _moves, done: _done, ...start } = base ?? ({} as Layer);
    this.base = this.origin = base ? { changes: [], layer: structuredClone(start) } : null;
    for (const entry of entries) this.replay(entry);
  }

  /** Does again what an entry recorded, writing nothing. */
  replay(entry: Entry): void {
    const layer = this.current?.layer;
    if (entry.kind === "step") this.add(entry.step);
    else if (entry.kind === "undo" && entry.move) {
      if (layer && doneOf(layer) > 0) this.walk(true);
    } else if (entry.kind === "redo" && entry.move) {
      if (layer && doneOf(layer) < movesOf(layer).length) this.walk(false);
    } else if (entry.kind === "undo" && this.at > 0) this.at -= 1;
    else if (entry.kind === "redo" && this.at < this.steps.length) this.at += 1;
    else if (entry.kind === "layer" && this.current) this.replace({ ...this.current, layer: entry.layer });
    else if (entry.kind === "values") this.changeLayer((layer) => ({ ...layer, latest: entry.latest }));
    else if (entry.kind === "move" && layer) this.addMove(entry.latest);
    else if (entry.kind === "baked") this.applyBake(entry.files);
    else if (entry.kind === "amend" && this.at > 0) this.replace({ ...this.current!, changes: entry.changes });
  }

  private add(step: Step) {
    // The moves taken back on the step that was current can no longer be put back.
    const layer = this.current?.layer;
    if (layer && doneOf(layer) < movesOf(layer).length) this.replace({ ...this.current!, layer: { ...layer, moves: movesOf(layer).slice(0, doneOf(layer)) } });
    this.steps = [...this.steps.slice(0, this.at), step];
    this.at = this.steps.length;
    this.on = false;
    this.turns = ++turned;
  }

  /** Steps and layers are replaced, never changed in place, so what was recorded stays as it was. */
  private replace(step: Step) {
    if (this.at === 0) this.base = step;
    else this.steps = this.steps.map((each, i) => (i === this.at - 1 ? step : each));
  }

  /** A move of the current layer's dials: the redo past it goes, steps and moves. */
  private addMove(latest: Values): Move {
    const step = this.current!;
    const layer = step.layer!;
    const made = { from: layer.latest, to: structuredClone(latest) };
    this.steps = this.steps.slice(0, this.at);
    const moves = [...movesOf(layer).slice(0, doneOf(layer)), made];
    this.replace({ ...step, layer: { ...layer, latest: made.to, moves, done: moves.length } });
    return made;
  }

  /** Takes the current layer's last move in effect back, or puts the next forward. Gives what the values went from and to. */
  private walk(back: boolean): Move {
    const step = this.current!;
    const layer = step.layer!;
    const done = doneOf(layer);
    const one = movesOf(layer)[back ? done - 1 : done];
    this.replace({ ...step, layer: { ...layer, done: back ? done - 1 : done + 1, latest: back ? one.from : one.to } });
    return back ? { from: one.to, to: one.from } : one;
  }

  private changeLayer(change: (layer: Layer) => Layer) {
    const step = this.current;
    if (step?.layer) this.replace({ ...step, layer: change(step.layer) });
  }

  /**
   * The baked text of each file becomes what the step left and the layer's plain, and the values last told are
   * what it holds. The dialled text still starts each dial at `first`, so a file changed beside its dials is
   * baked with every value that is not its start. Values kept are a new change, so, as after any change made
   * after an undo, nothing can be redone.
   */
  private applyBake(files: { path: string; plain: string }[]) {
    const step = this.current;
    if (!step?.layer) return;
    if (files.length) this.steps = this.steps.slice(0, this.at);
    const baked = new Map(files.map((file) => [file.path, file.plain]));
    const changes = step.changes.map((change) => (baked.has(change.path) ? { ...change, after: baked.get(change.path)! } : change));
    for (const file of step.layer.files) {
      if (baked.has(file.path) && !changes.some((change) => change.path === file.path)) {
        changes.push({ path: file.path, before: file.plain, after: baked.get(file.path)! });
      }
    }
    const layerFiles = step.layer.files.map((file) => (baked.has(file.path) ? { ...file, plain: baked.get(file.path)! } : file));
    this.replace({ ...step, changes, layer: { ...step.layer, files: layerFiles, baked: step.layer.latest } });
  }

  /** The step last made or put forward; the base, or `null`, at the start. */
  get current(): Step | null {
    return this.at > 0 ? this.steps[this.at - 1] : this.base;
  }

  /** The steps of the line, and how many of them are in the files. */
  get line(): { steps: readonly Step[]; at: number } {
    return { steps: this.steps, at: this.at };
  }

  /**
   * What the line has each file it knows of hold where it is: what its steps up to there left, or what the
   * first step past there found, or the base's plain text. Dials are not in it.
   */
  holds(): Map<string, string | null> {
    const out = new Map<string, string | null>();
    this.steps.forEach((step, i) => {
      for (const change of step.changes) {
        if (i < this.at) out.set(change.path, change.after);
        else if (!out.has(change.path)) out.set(change.path, change.before);
      }
    });
    for (const file of this.base?.layer?.files ?? []) if (!out.has(file.path)) out.set(file.path, file.plain);
    return out;
  }

  /** The files are another line's now: nothing of this one's is on. */
  leave(): void {
    this.on = false;
  }

  /**
   * A number that changes whenever the current step becomes another one, and that no other line has. A layer
   * given to the step, values told, a dial moved and a bake leave it as it is: the step is still the same change.
   */
  get turn() {
    return this.turns;
  }

  /** The current step's dialled files are in the files now. */
  get layerOn() {
    return this.on;
  }

  /** A value on the current layer was moved since it came up or was last baked. */
  get moved() {
    const layer = this.current?.layer;
    return layer ? !isDeepStrictEqual(layer.baked ?? layer.first, layer.latest) : false;
  }

  /** Gives the current step a layer. The files already hold its dialled text. */
  setLayer(layer: Layer) {
    if (!this.current) return;
    this.replace({ ...this.current, layer: structuredClone(layer) });
    this.on = true;
    this.record({ kind: "layer", layer: structuredClone(layer) });
  }

  /** What the values on the current layer are now. */
  tellValues(latest: Values) {
    if (!this.current?.layer) return;
    this.changeLayer((layer) => ({ ...layer, latest: structuredClone(latest) }));
    this.record({ kind: "values", latest: structuredClone(latest) });
  }

  /**
   * A dial moved on the current layer: `latest` is what its values are now. It is a step of the line, and what
   * could be redone goes. Gives what the values went from and to, or `null` when they are as they were.
   */
  move(latest: Values): Move | null {
    const layer = this.current?.layer;
    if (!layer || isDeepStrictEqual(layer.latest, latest)) return null;
    const made = this.addMove(latest);
    this.record({ kind: "move", latest: structuredClone(latest) });
    return made;
  }

  /** Writes the dialled text over each file that holds the plain. `null` with no layer. */
  putOn(): Moved | null {
    const layer = this.current?.layer;
    if (!layer) return null;
    const moved = this.swap(layer, "plain", "dialled");
    // Files that already hold the dialled text are on as well.
    if (moved.moved || layer.files.every((file) => this.files.read(file.path) === file.dialled)) this.on = true;
    return moved;
  }

  /**
   * Writes the plain text over each file that holds the dialled. A file changed beside its dials has them
   * taken out, with the dials moved and the rest as the file now starts them, and is left with its change. `null` with no layer.
   */
  takeOff(): Moved | null {
    const layer = this.current?.layer;
    if (!layer) return null;
    this.on = false;
    const moved = this.swap(layer, "dialled", "plain");
    if (this.takeOut) {
      for (const path of moved.left) {
        const file = layer.files.find((one) => one.path === path)!;
        const now = this.files.read(path);
        const text = now === null ? null : this.takeOut(file.plain, now, movedOf(layer.first, layer.latest), path);
        if (text !== null && text !== now) this.files.write(path, text);
      }
    }
    return moved;
  }

  /** Each layer file that holds one side is written with the other. One already there is passed over. */
  private swap(layer: Layer, from: "plain" | "dialled", to: "plain" | "dialled"): Moved {
    const restored: string[] = [];
    const left: string[] = [];
    for (const file of layer.files) {
      const now = this.files.read(file.path);
      if (now === file[to]) continue;
      if (now !== file[from]) {
        left.push(file.path);
        continue;
      }
      this.files.write(file.path, file[to]);
      restored.push(file.path);
    }
    return { moved: restored.length > 0, restored, left };
  }

  /**
   * Bakes the current layer: each dialled file gets the values last told written in by `baker`, which
   * becomes what the step left. With nothing moved, or when `baker` gives `null`, the file is put back as
   * plain. A file changed by something else is left alone. `null` with no layer.
   */
  bakeLayer(baker: (plain: string, dialled: string, values: Values) => string | null): Baked | null {
    const layer = this.current?.layer;
    if (!layer) return null;
    const moved = this.moved;
    const result: Baked = { kept: [], back: [], lost: [], beside: [], stuck: [] };
    const baked: { path: string; plain: string }[] = [];
    for (const file of layer.files) {
      const now = this.files.read(file.path);
      if (now === null || now === file.plain) {
        // The layer was off, or the file is gone: the values moved on it were not kept.
        (moved ? result.lost : result.back).push(file.path);
        continue;
      }
      if (now === file.dialled) {
        const text = moved ? baker(file.plain, now, layer.latest, file.path) : null;
        if (text === null) {
          // Nothing moved, or what was cannot be written in: the step's own text, byte for byte.
          this.files.write(file.path, file.plain);
          (moved ? result.lost : result.back).push(file.path);
          continue;
        }
        this.files.write(file.path, text);
        baked.push({ path: file.path, plain: text });
        result.kept.push(file.path);
        continue;
      }
      // Changed beside the dials: they are taken out of the file as it is, and the change stays its own.
      let text = baker(file.plain, now, movedOf(layer.first, layer.latest), file.path);
      let lost = false;
      if (text === null && moved) {
        text = baker(file.plain, now, {}, file.path);
        lost = true;
      }
      if (text === null) {
        result.stuck.push(file.path);
        if (moved) result.lost.push(file.path);
        continue;
      }
      if (text === now) {
        // No dials are in it any more: what was moved is not there.
        if (moved) result.lost.push(file.path);
        else result.back.push(file.path);
        continue;
      }
      this.files.write(file.path, text);
      (lost ? result.lost : result.beside).push(file.path);
    }
    this.applyBake(baked);
    this.on = false;
    this.record({ kind: "baked", files: baked });
    return result;
  }

  /**
   * Before a write: keep what the file holds. Only the first time in a run counts. `truly` is what it holds
   * when what is in it now is not that: a change drawn while it is typed is in the file before it is made.
   */
  touch(path: string, truly?: string | null) {
    if (!this.kept.has(path)) this.kept.set(path, truly === undefined ? this.files.read(path) : truly);
  }

  /** A run has touched something and has not ended. */
  get writing() {
    return this.kept.size > 0;
  }

  /** The files the run under way has touched. */
  get touching(): string[] {
    return [...this.kept.keys()];
  }

  /**
   * Writes files into the step that is current, as part of it: what each held before the step stays its
   * before. It is still the same change, so its turn is the same. `false` with no step.
   */
  amend(files: { path: string; text: string }[]): boolean {
    const step = this.at > 0 ? this.current : null;
    if (!step) return false;
    const changes = [...step.changes];
    for (const file of files) {
      const at = changes.findIndex((change) => change.path === file.path);
      const before = at >= 0 ? changes[at].before : this.files.read(file.path);
      this.files.write(file.path, file.text);
      if (at >= 0) changes[at] = { ...changes[at], after: file.text };
      else changes.push({ path: file.path, before, after: file.text });
    }
    this.replace({ ...step, changes });
    this.record({ kind: "amend", changes });
    return true;
  }

  /** The run is over. The files that now differ are one step, with what was asked for it, or the dial move it is; `null` when none do. */
  end(asked?: string, dial?: Move): Step | null {
    const changes: Change[] = [];
    for (const [path, before] of this.kept) {
      const after = this.files.read(path);
      if (after !== before) changes.push({ path, before, after });
    }
    this.kept = new Map();
    if (!changes.length) return null;
    const step: Step = { changes, ...(asked ? { asked } : {}), ...(dial ? { dial } : {}) };
    this.add(step);
    this.record({ kind: "step", step });
    return step;
  }

  /** There is a step that was taken back and can be put forward. */
  get canRedo() {
    const layer = this.current?.layer;
    return this.at < this.steps.length || Boolean(this.on && layer && doneOf(layer) < movesOf(layer).length);
  }

  /** Takes the last step back. `null` when there is none. A run still writing is ended first. */
  undo(): Moved | null {
    if (this.writing) this.end();
    const layer = this.current?.layer;
    if (this.on && layer && doneOf(layer) > 0) {
      const dial = this.walk(true);
      this.record({ kind: "undo", move: true });
      return { moved: true, restored: [], left: [], dial };
    }
    if (this.at === 0) return null;
    // Dial code is taken off even when not known to be on: a run or a rebuild may have left it there.
    const off = this.current?.layer ? this.takeOff() : null;
    const undone = this.steps[this.at - 1];
    const moved = withDial(joined(off, this.cross(undone, "after", "before")), undone.dial && { from: undone.dial.to, to: undone.dial.from });
    this.at -= 1;
    this.turns = ++turned;
    this.record({ kind: "undo" });
    return moved;
  }

  /** Puts forward the step last taken back. `null` when there is none. */
  redo(): Moved | null {
    if (this.writing) this.end();
    const layer = this.current?.layer;
    if (this.on && layer && doneOf(layer) < movesOf(layer).length) {
      const dial = this.walk(false);
      this.record({ kind: "redo", move: true });
      return { moved: true, restored: [], left: [], dial };
    }
    if (this.at === this.steps.length) return null;
    const off = this.current?.layer ? this.takeOff() : null;
    const redone = this.steps[this.at];
    const moved = withDial(joined(off, this.cross(redone, "before", "after")), redone.dial);
    this.at += 1;
    this.turns = ++turned;
    this.record({ kind: "redo" });
    return moved;
  }

  /** There is a change in the files, or to the base's dials, that a reset would take back. */
  get canReset() {
    return this.sinceStart().some((change) => change.before !== change.after) || this.dialsBack() !== null;
  }

  /**
   * Puts every file back as it was before the first change now in the files, in one go. The reset is itself
   * one new step, so one undo brings every change back. A file changed since Talkman last wrote it is left
   * alone, and is not part of the reset. `null` when there is nothing to reset. A run still writing is ended first.
   * Dials are taken off first, as undo takes them off, so the files hold what the steps left. The reset has no
   * dials of its own; its undo brings back the step before it with its layer, to be put on again.
   */
  reset(): Moved | null {
    if (this.writing) this.end();
    if (!this.sinceStart().some((change) => change.before !== change.after)) {
      // Only the base's dials were moved: one move puts them back as they started.
      const back = this.dialsBack();
      if (!back) return null;
      const dial = this.addMove(back);
      this.record({ kind: "move", latest: structuredClone(back) });
      return { moved: true, restored: [], left: [], dial };
    }
    const off = this.current?.layer ? this.takeOff() : null;
    const moved = this.back();
    return moved ? joined(off, moved) : off;
  }

  /**
   * The values the base's dials started at, when the base's layer is the one up and its values are not
   * those; else `null`.
   */
  private dialsBack(): Values | null {
    const start = this.origin?.layer;
    const layer = this.current?.layer;
    if (!start || !layer) return null;
    const same = layer.files.length === start.files.length && layer.files.every((file) => start.files.some((one) => one.path === file.path && one.dialled === file.dialled));
    return same && !isDeepStrictEqual(layer.latest, start.latest) ? start.latest : null;
  }

  /** Each file changed since the line started: what it held then, the base's own text for the base's, and what it holds now. */
  private sinceStart(): Change[] {
    const net = new Map(this.since(0).map((change) => [change.path, change]));
    for (const file of this.origin?.layer?.files ?? []) {
      const now = net.has(file.path) ? net.get(file.path)!.after : (this.base?.layer?.files.find((one) => one.path === file.path)?.plain ?? file.plain);
      net.set(file.path, { path: file.path, before: file.plain, after: now });
    }
    return [...net.values()];
  }

  /**
   * Each file the steps from `from` up to where the history is changed: what it held before the first of
   * them, and what the last of them left in it.
   */
  private since(from: number): Change[] {
    const net = new Map<string, Change>();
    for (const step of this.steps.slice(from, this.at)) {
      for (const change of step.changes) {
        const was = net.get(change.path);
        net.set(change.path, { path: change.path, before: was ? was.before : change.before, after: change.after });
      }
    }
    return [...net.values()];
  }

  /**
   * Puts the files back as they were when the line started, as one new step. With a base, the step has the
   * base's layer as it started, to be put on.
   */
  private back(): Moved | null {
    const restored: string[] = [];
    const left: string[] = [];
    const changes: Change[] = [];
    for (const change of this.sinceStart()) {
      if (change.before === change.after) continue;
      if (this.files.read(change.path) !== change.after) {
        left.push(change.path);
        continue;
      }
      if (change.before === null) this.files.remove(change.path);
      else this.files.write(change.path, change.before);
      changes.push({ path: change.path, before: change.after, after: change.before });
      restored.push(change.path);
    }
    if (!restored.length && !left.length) return null;
    if (changes.length) {
      const start = this.origin?.layer;
      const step: Step = { changes, reset: true, ...(start ? { layer: { files: start.files, first: start.first, baked: start.latest, latest: start.latest } } : {}) };
      this.add(step);
      this.record({ kind: "step", step });
    }
    return { moved: restored.length > 0, restored, left };
  }

  /** Each file that is still as the step left it goes to the other side of the step. */
  private cross(step: Step, from: "before" | "after", to: "before" | "after"): Moved {
    const restored: string[] = [];
    const left: string[] = [];
    for (const change of step.changes) {
      if (this.files.read(change.path) !== change[from]) {
        left.push(change.path);
        continue;
      }
      const text = change[to];
      if (text === null) this.files.remove(change.path);
      else this.files.write(change.path, text);
      restored.push(change.path);
    }
    return { moved: restored.length > 0, restored, left };
  }
}

/** A step of a site's dial move, moved: it is said by its values, when its file was moved. */
const withDial = (moved: Moved, dial: Move | undefined): Moved => (dial && moved.moved ? { ...moved, dial } : moved);

/** What a layer taken off and then a step moved did, as one: each path said once. */
function joined(off: Moved | null, step: Moved): Moved {
  if (!off) return step;
  const left = [...new Set([...off.left, ...step.left])].filter((path) => !step.restored.includes(path));
  const restored = [...new Set([...step.restored, ...off.restored.filter((path) => !left.includes(path))])];
  return { moved: restored.length > 0, restored, left };
}
