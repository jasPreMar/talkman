// The history of changes: everything one run wrote is one step, which can be taken back and put forward.
//
// It knows nothing of pi. A run "touches" each file before writing it, so what the file held is kept; when
// the run ends, the files that now differ are the step. Undo and redo move whole steps, and never write
// over a file that something else has changed since.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

/** One file of a step. `null` is "no such file". */
export type Change = { path: string; before: string | null; after: string | null };
export type Step = { changes: Change[] };
/** What is written down as it happens, so the history can be rebuilt. */
export type Entry = { kind: "step"; step: Step } | { kind: "undo" } | { kind: "redo" };
/**
 * What an undo or redo did: the files put back, and the ones left alone because they were changed since.
 * `moved` is whether any file was put back. The history moves past the step either way, so a step whose
 * files were all changed by hand does not stand in the way of the one before it.
 */
export type Moved = { moved: boolean; restored: string[]; left: string[] };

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
  private steps: Step[] = [];
  /** How many of the steps are in the files now. The ones past it were undone. */
  private at = 0;
  /** What each file touched in this run held before. */
  private kept = new Map<string, string | null>();

  constructor(files: Files, entries: Entry[] = [], record: (entry: Entry) => void = () => {}) {
    this.files = files;
    this.record = record;
    for (const entry of entries) {
      if (entry.kind === "step") this.add(entry.step);
      else if (entry.kind === "undo" && this.at > 0) this.at -= 1;
      else if (entry.kind === "redo" && this.at < this.steps.length) this.at += 1;
    }
  }

  private add(step: Step) {
    this.steps = [...this.steps.slice(0, this.at), step];
    this.at = this.steps.length;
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

  /** The run is over. The files that now differ are one step; `null` when none do. */
  end(): Step | null {
    const changes: Change[] = [];
    for (const [path, before] of this.kept) {
      const after = this.files.read(path);
      if (after !== before) changes.push({ path, before, after });
    }
    this.kept = new Map();
    if (!changes.length) return null;
    const step = { changes };
    this.add(step);
    this.record({ kind: "step", step });
    return step;
  }

  /** There is a step that was taken back and can be put forward. */
  get canRedo() {
    return this.at < this.steps.length;
  }

  /** Takes the last step back. `null` when there is none. A run still writing is ended first. */
  undo(): Moved | null {
    if (this.writing) this.end();
    if (this.at === 0) return null;
    const moved = this.move(this.steps[this.at - 1], "after", "before");
    this.at -= 1;
    this.record({ kind: "undo" });
    return moved;
  }

  /** Puts forward the step last taken back. `null` when there is none. */
  redo(): Moved | null {
    if (this.writing) this.end();
    if (this.at === this.steps.length) return null;
    const moved = this.move(this.steps[this.at], "before", "after");
    this.at += 1;
    this.record({ kind: "redo" });
    return moved;
  }

  /** Each file that is still as the step left it goes to the other side of the step. */
  private move(step: Step, from: "before" | "after", to: "before" | "after"): Moved {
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
