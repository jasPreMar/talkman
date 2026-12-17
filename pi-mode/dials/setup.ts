// Reading an app and setting it up for DialKit.
//
// The tool needs the app to have DialKit 3 or later, and one small file of Talkman's, the mount, that hands
// DialKit's store to the page. This file says what an app has, what is missing, or why the tool cannot be
// used there, and runs the install with the app's own package manager.
//
// This file knows nothing of pi, of the page, or of the side agent.
import { spawn } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";

export type Manager = "pnpm" | "yarn" | "bun" | "npm";
export type App =
  | { ok: true; dir: string; manager: Manager; missing: string[]; mount: string | null; rooted: boolean }
  | { ok: false; why: string };

const NEEDS = "DialKit needs React, Solid, Svelte or Vue.";
const NOT_YET = "DialKit in Solid, Svelte and Vue apps is not built yet.";
const OLD = "This app's DialKit is older than 3.0.0.";

/** The mount's name, without its ending. */
const NAME = "talkman-dials";

/** Each folder from `dir` up to the top. */
function* upward(dir: string): Generator<string> {
  for (;;) {
    yield dir;
    const up = dirname(dir);
    if (up === dir) return;
    dir = up;
  }
}

/** Each folder from `dir` up to the top of its repository (the folder holding `.git`), or of the disk. */
function* toTop(dir: string): Generator<string> {
  for (const at of upward(dir)) {
    yield at;
    if (existsSync(join(at, ".git"))) return;
  }
}

/** A JSON file read, or null when it is not there or not JSON. */
function json(path: string): any {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

/** The packages a package.json asks for. */
const asks = (pkg: any): Record<string, unknown> => ({ ...pkg?.dependencies, ...pkg?.devDependencies });

/** A version as three numbers. */
function numbers(version: string): number[] {
  const [major = 0, minor = 0, patch = 0] = String(version)
    .split(/[.-]/)
    .slice(0, 3)
    .map((part) => parseInt(part, 10) || 0);
  return [major, minor, patch];
}

/** Whether a version is older than 3.0.0. A pre-release of 3.0.0 is. */
function older(version: string): boolean {
  const [major, minor, patch] = numbers(version);
  if (major !== 3) return major < 3;
  return minor === 0 && patch === 0 && /^\d+\.\d+\.\d+-/.test(String(version));
}

/** The DialKit installed for an app, at its folder or one above: its version, or null. */
function installed(dir: string): string | null {
  for (const at of toTop(dir)) {
    const pkg = json(join(at, "node_modules", "dialkit", "package.json"));
    if (pkg) return String(pkg.version ?? "0.0.0");
  }
  return null;
}

/** The app's package manager, from the lock file nearest the app. */
function managerOf(dir: string): Manager {
  for (const at of toTop(dir)) {
    if (existsSync(join(at, "pnpm-lock.yaml"))) return "pnpm";
    if (existsSync(join(at, "yarn.lock"))) return "yarn";
    if (existsSync(join(at, "bun.lock")) || existsSync(join(at, "bun.lockb"))) return "bun";
    if (existsSync(join(at, "package-lock.json"))) return "npm";
  }
  return "npm";
}

const SOURCE = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".mts", ".cts"]);

/** Folders that hold what was installed or built, not the app's own code. Dot folders are passed over too. */
const BUILT = new Set(["node_modules", "dist", "build", "out", "coverage", "storybook-static"]);

/** How many folders down the walk goes. */
const DEEPEST = 12;

/** The app's own source files. Links are not followed, so the walk cannot go round in a circle. */
export function* sources(dir: string, depth = 0): Generator<string> {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (name.startsWith(".") || BUILT.has(name)) continue;
    const path = join(dir, name);
    let stat;
    try {
      stat = lstatSync(path);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      if (depth < DEEPEST) yield* sources(path, depth + 1);
    } else if (stat.isFile() && SOURCE.has(extname(name)) && stat.size < 1_000_000) yield path;
  }
}

/** Whether a file other than `skip` matches. It stops at the first that does. */
function anyFile(dir: string, skip: string, test: (text: string) => boolean): boolean {
  for (const path of sources(dir)) {
    if (path === skip) continue;
    try {
      if (test(readFileSync(path, "utf8"))) return true;
    } catch {}
  }
  return false;
}

const IMPORTED = /(?:from\s*|import\s*\(?\s*)["']([^"']+)["']/g;

/** Whether the text imports the mount, by any path whose last part is its name. */
function importsMount(text: string): boolean {
  for (const [, path] of text.matchAll(IMPORTED)) {
    const last = basename(path);
    if (last === NAME || last.replace(/\.[^.]+$/, "") === NAME) return true;
  }
  return false;
}

/** Whether the text imports `DialRoot` from `dialkit`. */
const importsDialRoot = (text: string) => /import\s*\{[^}]*\bDialRoot\b[^}]*\}\s*from\s*["']dialkit["']/.test(text);

/** What an app has for DialKit, read from the nearest package.json at or above `cwd` that has `react`. */
export function look(cwd: string): App {
  let dir: string | null = null;
  let other = false;
  for (const at of upward(cwd)) {
    const pkg = json(join(at, "package.json"));
    if (!pkg) continue;
    const wants = asks(pkg);
    if ("react" in wants) {
      dir = at;
      break;
    }
    if ("vue" in wants || "svelte" in wants || "solid-js" in wants) other = true;
  }
  if (!dir) return { ok: false, why: other ? NOT_YET : NEEDS };

  const version = installed(dir);
  if (version && older(version)) return { ok: false, why: OLD };

  const app = { ok: true as const, dir, manager: managerOf(dir), missing: version ? [] : ["dialkit"], mount: null as string | null, rooted: false };
  const path = mountPath(app);
  if (existsSync(path)) {
    app.mount = path;
    app.rooted = anyFile(dir, path, importsMount);
  }
  return app;
}

/** Where the mount file goes: `src/` when the app has one, else `dir`. `.tsx` when the app has a tsconfig, else `.jsx`. */
export function mountPath(app: App & { ok: true }): string {
  const folder = existsSync(join(app.dir, "src")) ? join(app.dir, "src") : app.dir;
  const ending = existsSync(join(app.dir, "tsconfig.json")) ? ".tsx" : ".jsx";
  return join(folder, NAME + ending);
}

/** The mount: renders DialKit's panel and hands its store to the page. It reads as TypeScript and as JavaScript. */
export const MOUNT = `"use client";
// Talkman's: draws DialKit's panel and hands its store to the page.
import { useEffect } from "react";
import { DialRoot } from "dialkit";
import { DialStore } from "dialkit/store";
import "dialkit/styles.css";

export default function TalkmanDials() {
  useEffect(() => {
    Reflect.set(window, "__talkmanDials", DialStore);
  }, []);
  return <DialRoot />;
}
`;

/** The mount for an app that draws its own DialRoot: it only hands the store to the page. */
export const MOUNT_STORE_ONLY = `"use client";
// Talkman's: hands DialKit's store to the page. The app draws its own panel.
import { useEffect } from "react";
import { DialStore } from "dialkit/store";

export default function TalkmanDials() {
  useEffect(() => {
    Reflect.set(window, "__talkmanDials", DialStore);
  }, []);
  return null;
}
`;

/** The mount to write: the store only when a file of the app's own already imports DialRoot. */
export function mountText(app: App & { ok: true }): string {
  return anyFile(app.dir, mountPath(app), importsDialRoot) ? MOUNT_STORE_ONLY : MOUNT;
}

const ADD: Record<Manager, string[]> = {
  pnpm: ["add"],
  yarn: ["add"],
  bun: ["add"],
  npm: ["install"],
};

/** The program and arguments that add DialKit with the app's manager. */
export function command(app: App & { ok: true }): string[] {
  return [app.manager, ...ADD[app.manager], "dialkit@3"];
}

/** Runs the manager's add in `dir`. Rejects with the first line of what it printed. `TALKMAN_DIALS_INSTALL` names a program to run in its place. */
export function install(app: App & { ok: true }, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("The install was stopped."));
    const pretend = process.env.TALKMAN_DIALS_INSTALL;
    const [program, ...args] = pretend ? [pretend, "dialkit@3"] : command(app);
    // Its own group, so that stopping it stops what it starts too.
    const child = spawn(program, args, { cwd: app.dir, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let printed = "";
    let stopped = false;
    child.stdout.on("data", (chunk) => (printed += chunk));
    child.stderr.on("data", (chunk) => (printed += chunk));
    const stop = () => {
      stopped = true;
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    };
    signal?.addEventListener("abort", stop, { once: true });
    child.on("error", (error) => {
      signal?.removeEventListener("abort", stop);
      reject(error);
    });
    child.on("close", (code) => {
      signal?.removeEventListener("abort", stop);
      if (stopped) return reject(new Error("The install was stopped."));
      if (code === 0) return resolve();
      const first = printed.split("\n").map((line) => line.trim()).find(Boolean);
      reject(new Error(first || `${program} ended with ${code}.`));
    });
  });
}
