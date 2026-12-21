// Which pi is an app's own.
//
// More than one pi may be in the mode at once, each started in the folder of a different app. Each keeps a
// small record of itself in one folder in the person's home while its channel is open: its process, the
// folder it was started in, and the port its channel answers on. A page is matched to a pi by folder: the
// program listening on the page's port is the app's development server, and it was started in the app's
// folder, or in one inside it, or in one that holds it.
//
// This file knows nothing of pi, of the channel, or of a page.
import { execFile } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { talkmanHome } from "./home.ts";

/**
 * One pi with its channel open: its process, the folder it was started in, its channel's port, and when it
 * opened. `site` is there for a pi that is for websites in the browser (see site.ts), not for an app.
 */
export type Running = { pid: number; cwd: string; port: number; started: number; site?: true };

/** Where the records are kept: `TALKMAN_RUNNING` names another folder. */
export function runningDir(): string {
  return process.env.TALKMAN_RUNNING || join(talkmanHome(), "running");
}

const fileOf = (dir: string, pid: number) => join(dir, `${pid}.json`);

/** Whether a process is still there. */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Not allowed to ask is still there.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** A folder by its one true path, so that two names for the same folder are the same. */
function truly(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/** Keeps a pi's record. */
export function write(dir: string, one: Running): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(fileOf(dir, one.pid), JSON.stringify(one));
}

/** Takes a pi's record away. */
export function remove(dir: string, pid: number): void {
  rmSync(fileOf(dir, pid), { force: true });
}

/** Every pi with its channel open. The record of one that is gone is cleared away. */
export function all(dir: string): Running[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const found: Running[] = [];
  for (const name of names) {
    if (!/^\d+\.json$/.test(name)) continue;
    let one: Running;
    try {
      one = JSON.parse(readFileSync(join(dir, name), "utf8"));
    } catch {
      continue;
    }
    if (!one || typeof one.pid !== "number" || typeof one.cwd !== "string" || typeof one.port !== "number") continue;
    if (alive(one.pid)) found.push(one);
    else rmSync(join(dir, name), { force: true });
  }
  return found;
}

/** How many folders lie between two, one of which holds the other: 0 for the same folder. Null when neither holds the other. */
function between(a: string, b: string): number | null {
  if (a === b) return 0;
  const [outer, inner] = a.length < b.length ? [a, b] : [b, a];
  // The root of the disk holds everything, and is no app's folder.
  if (outer === sep || !inner.startsWith(outer.endsWith(sep) ? outer : outer + sep)) return null;
  return inner.slice(outer.length).split(sep).filter(Boolean).length;
}

/**
 * The pi for an app whose development server was started in `folder`: the one started in that folder, or in
 * one that holds it, or in one inside it. The nearest wins, and of two as near, the one started later.
 */
export function nearest(folder: string, pis: Running[]): Running | null {
  const here = truly(folder);
  let best: { pi: Running; far: number } | null = null;
  for (const pi of pis) {
    const far = between(here, truly(pi.cwd));
    if (far === null) continue;
    if (!best || far < best.far || (far === best.far && pi.started > best.pi.started)) best = { pi, far };
  }
  return best ? best.pi : null;
}

/** The pi for websites in the browser: of those that are, the one started last. */
export function forSites(pis: Running[]): Running | null {
  return pis.filter((pi) => pi.site === true).reduce<Running | null>((best, pi) => (!best || pi.started > best.started ? pi : best), null);
}

/** The port in a page's address, or null when it is no address. */
export function portOf(origin: string): number | null {
  try {
    const url = new URL(origin);
    return Number(url.port) || (url.protocol === "https:" ? 443 : 80);
  } catch {
    return null;
  }
}

const run = (program: string, args: string[]) => new Promise<string>((done) => execFile(program, args, { timeout: 3000 }, (_error, out) => done(String(out ?? ""))));

/**
 * The folder the program listening on a port of this machine was started in, or null when no one listens
 * there or it cannot be told. `lsof` is asked, which macOS and most Linux have. Where it has no answer and
 * there is `/proc`, as on Linux, that is read instead: some lsof cannot read a program whose name has a
 * bracket it does not close, and Linux cuts a development server's name short just so ("next-server (v1").
 */
export async function folderOf(port: number): Promise<string | null> {
  const listening = await run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fp"]);
  const pid = listening.match(/^p(\d+)$/m)?.[1];
  if (!pid) return procFolderOf(port);
  const where = await run("lsof", ["-a", "-p", pid, "-d", "cwd", "-Fn"]);
  const folder = where.match(/^n(.+)$/m)?.[1];
  return folder ? truly(folder) : procFolderOf(port);
}

/** The same, read from `/proc`: the listening socket's number, the program that holds it, and its folder. */
function procFolderOf(port: number): string | null {
  const hex = port.toString(16).toUpperCase().padStart(4, "0");
  const sockets = new Set<string>();
  for (const table of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let text = "";
    try {
      text = readFileSync(table, "utf8");
    } catch {
      continue;
    }
    for (const line of text.split("\n").slice(1)) {
      const fields = line.trim().split(/\s+/);
      // The local address, the state (0A is listening), and the socket's number.
      if (fields.length > 9 && fields[1].endsWith(`:${hex}`) && fields[3] === "0A") sockets.add(`socket:[${fields[9]}]`);
    }
  }
  if (!sockets.size) return null;
  let pids: string[];
  try {
    pids = readdirSync("/proc").filter((name) => /^\d+$/.test(name));
  } catch {
    return null;
  }
  for (const pid of pids) {
    let fds: string[];
    try {
      fds = readdirSync(`/proc/${pid}/fd`);
    } catch {
      continue;
    }
    for (const fd of fds) {
      try {
        if (sockets.has(readlinkSync(`/proc/${pid}/fd/${fd}`))) return truly(readlinkSync(`/proc/${pid}/cwd`));
      } catch {
        // Gone, or not ours to read.
      }
    }
  }
  return null;
}
