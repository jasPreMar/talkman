// What a file truly holds, written down on disk while a part of a change is in it.
//
// A change is drawn into its file before it is made (speculate.ts), and what the file truly holds is then
// only in pi's memory. A pi that is closed takes the part back. One that is killed outright cannot, and the
// file would be left holding code that is neither what was asked for nor what was there. So before a part is
// written, what the file truly holds is put here, beside the app's files, with the mark of every part
// written since. The next pi to start in the app finds the record of a pi that is gone and puts the file back.
//
// It never writes over what someone else has changed: a file is put back only when what is in it is one of
// the parts on record.
import { createHash, randomBytes } from "node:crypto";
import { appendFileSync, closeSync, constants, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { missing, swapIn } from "./swap.ts";

/** A pi, as a record knows it: its number, and when it was started, in ms. */
export type Who = { pid: number; started: number };
/** What was found of pis that are gone: the files put back, and the ones left as they are, changed since. */
export type Found = { back: string[]; left: string[] };

/** How far a clock may have been moved, in ms, before a record is taken to be from before the machine was started. */
const SLACK = 60_000;
const HELD = ".held";

const mark = (text: string) => createHash("sha256").update(text).digest("hex");
const me = (): Who => ({ pid: process.pid, started: Math.round(Date.now() - process.uptime() * 1000) });

/** Whether the pi that wrote a record is still running. Its record and its file are then its own. */
function running(who: Who): boolean {
  if (who.pid === process.pid) return true;
  // The machine has been started since: whatever has that number now is not the pi that wrote the record.
  if (who.started < Date.now() - uptime() * 1000 - SLACK) return false;
  try {
    process.kill(who.pid, 0);
    return true;
  } catch {
    // No such process, or one this user may not signal, which is not a pi this user started.
    return false;
  }
}

/** A record as it is on disk: one line of what is known, then the mark of each part, a line each. */
type Kept = { pid: number; started: number; path: string; truly: string | null; made: string[] };

function read(file: string): { kept: Kept; parts: Set<string> } | null {
  try {
    const [first, ...rest] = readFileSync(file, "utf8").split("\n");
    const kept = JSON.parse(first) as Kept;
    const whole =
      typeof kept.pid === "number" && typeof kept.started === "number" && typeof kept.path === "string" && (kept.truly === null || typeof kept.truly === "string") && Array.isArray(kept.made) && kept.made.every((folder) => typeof folder === "string");
    if (!whole) return null;
    const parts = new Set<string>();
    for (const line of rest) {
      try {
        const part: unknown = JSON.parse(line);
        if (typeof part === "string") parts.add(part);
      } catch {
        // A line cut short as it was written, or the empty one at the end.
      }
    }
    return { kept, parts };
  } catch {
    return null;
  }
}

export class Records {
  private readonly dir: string;
  private readonly appDir: string;
  private readonly who: Who;
  /** What tells this one's records from another's of the same pi. */
  private readonly id = randomBytes(4).toString("hex");
  private count = 0;
  /** The files on record now: where each record is, its first line, and the marks of the parts written. */
  private held = new Map<string, { file: string; first: string; parts: string[] }>();

  /**
   * `dir` is where records are kept: a folder beside the app's files that its dev server does not watch.
   * A file in `appDir` is named from there, so that a record goes with the app's folder when it is moved.
   * `who` is the pi that keeps them: this one, unless a test says otherwise.
   */
  constructor(dir: string, appDir: string, who: Who = me()) {
    this.dir = dir;
    this.appDir = appDir;
    this.who = who;
  }

  /** A path as a record names it, and back. */
  private name(path: string) {
    const inside = relative(this.appDir, path);
    return !inside || inside.startsWith("..") || isAbsolute(inside) ? path : inside;
  }
  private path(name: string) {
    return resolve(this.appDir, name);
  }

  /**
   * A part of a change, `text`, is about to be written to `path`, which truly holds `truly` (null: there is
   * no such file). The record is on disk when this returns, and it fails when it cannot be: then nothing is
   * to be written. A file already on record keeps what the record first said it truly holds.
   */
  hold(path: string, truly: string | null, text: string) {
    const part = mark(text);
    const known = this.held.get(path);
    if (known) {
      if (known.parts.includes(part)) return;
      try {
        // Added to the record that is there. It is not made anew by this: one that was taken away is written whole again.
        const open = openSync(known.file, constants.O_WRONLY | constants.O_APPEND);
        try {
          appendFileSync(open, `${JSON.stringify(part)}\n`);
        } finally {
          closeSync(open);
        }
      } catch {
        this.write(known.file, known.first, [...known.parts, part]);
      }
      known.parts.push(part);
      return;
    }
    const kept: Kept = { ...this.who, path: this.name(path), truly, made: truly === null ? missing(path).map((folder) => this.name(folder)) : [] };
    const fresh = { file: join(this.dir, `${this.who.pid}-${this.id}-${(this.count += 1)}${HELD}`), first: JSON.stringify(kept), parts: [part] };
    this.write(fresh.file, fresh.first, fresh.parts);
    this.held.set(path, fresh);
  }

  /** Puts a record on disk whole: written beside, then given its name, so that it is never found half written. */
  private write(file: string, first: string, parts: string[]) {
    mkdirSync(this.dir, { recursive: true });
    const beside = `${file}.tmp`;
    try {
      writeFileSync(beside, `${[first, ...parts.map((part) => JSON.stringify(part))].join("\n")}\n`);
      renameSync(beside, file);
    } catch (error) {
      rmSync(beside, { force: true });
      throw error;
    }
  }

  /** `path` holds no part of a change any more: it is true again, or someone else's. Its record goes. */
  release(path: string) {
    const known = this.held.get(path);
    if (!known) return;
    this.held.delete(path);
    try {
      rmSync(known.file, { force: true });
    } catch {
      // It stays, and is found by the next pi to start: the file is then as its record says, or someone's.
    }
  }

  /**
   * Looks for what pis that are gone have left: each file that still holds a part of a change one of them
   * was drawing is put back to what it truly held, and a file changed since is left as it is. The records
   * of a pi that is still running are not touched. Never fails, and makes nothing where there is nothing.
   */
  recover(): Found {
    const found: Found = { back: [], left: [] };
    let names: string[];
    try {
      names = readdirSync(this.dir);
    } catch {
      return found;
    }
    for (const name of names) {
      const file = join(this.dir, name);
      try {
        if (name.endsWith(".tmp")) {
          // A text written beside and never put in place: its pi was killed in between.
          const pid = Number(/^(\d+)-/.exec(name)?.[1]);
          if (pid && !running({ pid, started: Date.now() })) rmSync(file, { force: true });
          continue;
        }
        if (!name.endsWith(HELD)) continue;
        const record = read(file);
        if (!record) {
          rmSync(file, { force: true });
          continue;
        }
        const { kept, parts } = record;
        if (running(kept)) continue;
        const path = this.path(kept.path);
        const now = text(path);
        if (now !== kept.truly) {
          if (now === null || !parts.has(mark(now))) found.left.push(path);
          else {
            // The file is put back before its record goes: killed in between, this is done again.
            if (kept.truly === null) {
              rmSync(path, { force: true });
              for (const folder of kept.made) {
                try {
                  rmdirSync(this.path(folder));
                } catch {
                  // Something else is in it now: it stays, and so do the folders it is in.
                  break;
                }
              }
            } else swapIn(path, kept.truly, this.dir);
            found.back.push(path);
          }
        }
        rmSync(file, { force: true });
      } catch {
        // A file that cannot be put back keeps its record, for the next start to try again.
      }
    }
    return found;
  }
}

/** A file's text, or null when it is not there. */
function text(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}
