// Which pi hears, when more than one is listening.
//
// Every pi opens the same microphone, so words said once are heard by all of them. One takes them: the one
// whose turn it is. The turn is kept in a folder that every pi of one person shares: each pi that is listening
// keeps a small file of its own there, and one more file names the pi that hears. A pi takes the turn when it
// is turned to; this file does not know when that is. One that stops listening for a while, muted, keeps the
// turn: no other pi starts to hear because of it. When the one named is gone, or has given the turn up, the
// one that began listening last of those left hears.
//
// Nothing here knows of pi, of a page, or of what is heard.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { talkmanHome } from "./home.mjs";

/** Where the turn is kept: `TALKMAN_RUNNING` names another folder. The mode keeps its own records in the same one. */
export function turnDir() {
  return process.env.TALKMAN_RUNNING || join(talkmanHome(), "running");
}

/** The file that names the one that hears. */
const HEARS = "hears";
/** @type {(dir: string, pid: number) => string} */
const fileOf = (dir, pid) => join(dir, `voice-${pid}.json`);

/**
 * Whether a process is still there.
 * @param {number} pid
 */
export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return /** @type {NodeJS.ErrnoException} */ (error).code === "EPERM";
  }
}

/** @typedef {{ pid: number, since: number }} Listening */

export class Turn {
  /** `pid` is the pi this is the turn of, and `now` the clock that says when it began listening. */
  constructor(dir = turnDir(), pid = process.pid, now = Date.now) {
    this.dir = dir;
    this.pid = pid;
    this.now = now;
  }

  /** This pi is listening. It does not take the turn by that. */
  join() {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(fileOf(this.dir, this.pid), JSON.stringify({ pid: this.pid, since: this.now() }));
  }

  /** This pi no longer listens. The turn stays its own if it had it: see `release`. */
  leave() {
    rmSync(fileOf(this.dir, this.pid), { force: true });
  }

  /** Gives the turn up, if this pi has it: another that is listening then hears. */
  release() {
    if (this.named() === this.pid) rmSync(join(this.dir, HEARS), { force: true });
  }

  /** The pi named as the one that hears, or NaN when none is. */
  named() {
    try {
      return Number(readFileSync(join(this.dir, HEARS), "utf8"));
    } catch {
      return NaN;
    }
  }

  /** This pi is the one that hears from now on. */
  take() {
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(join(this.dir, HEARS), String(this.pid));
  }

  /**
   * Every pi that is listening, the one that began last first. The file of one that is gone is cleared away.
   * @returns {Listening[]}
   */
  listening() {
    let names;
    try {
      names = readdirSync(this.dir);
    } catch {
      return [];
    }
    /** @type {Listening[]} */
    const found = [];
    for (const name of names) {
      if (!/^voice-\d+\.json$/.test(name)) continue;
      let one;
      try {
        one = JSON.parse(readFileSync(join(this.dir, name), "utf8"));
      } catch {
        continue;
      }
      if (!one || typeof one.pid !== "number") continue;
      if (alive(one.pid)) found.push(one);
      else rmSync(join(this.dir, name), { force: true });
    }
    return found.sort((a, b) => b.since - a.since || b.pid - a.pid);
  }

  /** Whether this pi is the one that hears. */
  mine() {
    const listening = this.listening();
    if (!listening.some((one) => one.pid === this.pid)) return false;
    const named = this.named();
    // The one named has the turn while its pi is there, listening or muted.
    if (Number.isInteger(named) && named > 0 && alive(named)) return named === this.pid;
    // No one is named, or the one named is gone. The one that began last hears, and is the one named from now on.
    if (listening[0].pid !== this.pid) return false;
    this.take();
    return true;
  }
}
