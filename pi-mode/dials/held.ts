// The record on disk of a panel of dials that is up, for a pi that is killed with one.
//
// While a panel is up, a step's files hold dial code that is in no step. A pi that closes puts that in order
// (tool.ts). One that is killed outright cannot, so each file is put on record here with the text the step
// left in it, as stream/record.ts does for a change being drawn, in a folder of its own. The next pi to start
// in the app takes the dials out of each file as it is then: what else was changed in it stays, and the
// step's text is never written over it. A panel being made needs no record: the side agent works on copies.
import { randomBytes } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { LayerFile, Values } from "../steps.ts";
import type { Who } from "../stream/record.ts";
import { swapIn } from "../stream/swap.ts";
import { bake, type Values as Dialled } from "./bake.ts";

/** What was found of pis that are gone: files put back, files left as they were, and whether moved values were lost. */
export type Recovered = { back: string[]; left: string[]; lost: boolean };

/** A record as it is on disk. `moved` is a panel with a dial moved. */
type Kept = { pid: number; started: number; moved: boolean; values?: Values; files: { path: string; plain: string; dialled: string | null }[] };

const ENDING = ".dials";
/** How far a clock may have been moved, in ms, before a record is taken to be from before the machine was started. */
const SLACK = 60_000;

const me = (): Who => ({ pid: process.pid, started: Math.round(Date.now() - process.uptime() * 1000) });

/** Whether the pi that wrote a record is still running, as stream/record.ts tells it. */
function running(who: Who): boolean {
  if (who.pid === process.pid) return true;
  if (who.started < Date.now() - uptime() * 1000 - SLACK) return false;
  try {
    process.kill(who.pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** What to do with a file that may hold dials: write this text, keep it as it is, or it is stuck with them. */
export type Out = { write: string } | { keep: true } | { stuck: true };

/**
 * The dials taken out of a file as it is now, `now`, whose step left `plain`. Exactly `own` (the panel's own
 * dialled text) goes back to `plain`. Anything else has Talkman's dials baked
 * out of it with `values`, or the starts in its own configs: what else was changed in it stays. A file with no
 * dials is kept as it is; one whose dials cannot be taken out is stuck.
 */
export function takeOut(plain: string, now: string | null, values: Values, own?: string | null): Out {
  if (now === null || now === plain) return { keep: true };
  if (own != null && now === own) return { write: plain };
  // No call of Talkman's is left (one written by hand may be): there are no dials to take out.
  if (!/["'`]talkman:/.test(now) || !now.includes("useDialKit")) return { keep: true };
  const text = bake(plain, now, values as Dialled) ?? bake(plain, now, {});
  return text === null ? { stuck: true } : { write: text };
}

/** takeOut as a history wants it, for undo and takeOff: the text to write, the file as it is, or null. */
export function outOf(plain: string, now: string, values: Values): string | null {
  const out = takeOut(plain, now, values);
  return "write" in out ? out.write : "keep" in out ? now : null;
}

function text(path: string): string | null {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
}

export class Held {
  private readonly dir: string;
  private readonly appDir: string;
  private readonly who: Who;
  /** This one's record: one file, written whole each time under the same name, so one is always there. */
  private readonly file: string;
  private kept = false;

  /** `dir` is where records are kept, `appDir` the app's folder. `who` is the pi keeping them: this one, unless a test says otherwise. */
  constructor(dir: string, appDir: string, who: Who = me()) {
    this.dir = dir;
    this.appDir = appDir;
    this.who = who;
    this.file = join(dir, `${who.pid}-${randomBytes(4).toString("hex")}${ENDING}`);
  }

  private name(path: string) {
    const inside = relative(this.appDir, path);
    return !inside || inside.startsWith("..") || isAbsolute(inside) ? path : inside;
  }

  /** Puts the record on disk whole: written beside, then given its name in place of the one before. Fails when it cannot be. */
  private write(kept: Kept) {
    mkdirSync(this.dir, { recursive: true });
    const beside = `${this.file}.tmp`;
    try {
      writeFileSync(beside, JSON.stringify(kept));
      renameSync(beside, this.file);
    } catch (error) {
      rmSync(beside, { force: true });
      throw error;
    }
    this.kept = true;
  }

  /** A panel is up over these files; `moved` is whether a dial on it was moved, `values` those of the dials moved. */
  on(files: LayerFile[], moved: boolean, values: Values): void {
    this.write({ ...this.who, moved, values, files: files.map((file) => ({ path: this.name(file.path), plain: file.plain, dialled: file.dialled })) });
  }

  /** No panel is up: the record goes. */
  off(): void {
    if (!this.kept) return;
    this.kept = false;
    rmSync(this.file, { force: true });
  }

  /** Puts back what pis that are gone left with dials in it. The records of a pi still running are not touched. Never fails. */
  recover(): Recovered {
    const found: Recovered = { back: [], left: [], lost: false };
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
          const pid = Number(/^(\d+)-/.exec(name)?.[1]);
          if (pid && !running({ pid, started: Date.now() })) rmSync(file, { force: true });
          continue;
        }
        if (!name.endsWith(ENDING)) continue;
        let kept: Kept;
        try {
          kept = JSON.parse(readFileSync(file, "utf8"));
        } catch {
          rmSync(file, { force: true });
          continue;
        }
        if (typeof kept.pid !== "number" || typeof kept.started !== "number" || !Array.isArray(kept.files)) {
          rmSync(file, { force: true });
          continue;
        }
        if (running(kept)) continue;
        let lost = false;
        for (const one of kept.files) {
          const path = resolve(this.appDir, one.path);
          const now = text(path);
          const out = takeOut(one.plain, now, kept.values ?? {}, one.dialled);
          // Moved values are kept only where they were baked in: not where the step's text went back.
          if (kept.moved && !("write" in out && now !== one.dialled)) lost = true;
          if ("write" in out) {
            swapIn(path, out.write, this.dir);
            found.back.push(path);
          } else if ("stuck" in out) found.left.push(path);
        }
        if (lost) found.lost = true;
        rmSync(file, { force: true });
      } catch {
        // A file that cannot be put back keeps its record, for the next start to try again.
      }
    }
    return found;
  }
}
