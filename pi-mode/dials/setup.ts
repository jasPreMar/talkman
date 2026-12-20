// Reading an app and setting it up for DialKit.
//
// The tool needs the app to have DialKit 3 or later, and one small file of Talkman's, the mount, that hands
// DialKit's store to the page. This file says what an app has, what is missing, or why the tool cannot be
// used there, and runs the install with the app's own package manager.
//
// This file knows nothing of pi, of the page, or of the side agent.
import { spawn } from "node:child_process";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, extname, join, relative, sep } from "node:path";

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

/** What a file takes as a default (`import Name from "…"`, with names beside it or not), or loads with `import("…")`. */
const IMPORTED = /(?:import\s+[A-Za-z_$][\w$]*\s*(?:,\s*\{[^}]*\}\s*)?from\s*|import\s*\(\s*)["']([^"']+)["']/g;

/**
 * Whether the text renders the mount: imports its default, by any path whose last part is its name. A file
 * that takes only the hook from it, as dialled code does, is not the root.
 */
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

/**
 * The mount. It draws DialKit's panel (unless the app draws its own, `draws`), hands DialKit's store to the
 * page, and gives the app Talkman's own `useDialKit`: the same name and arguments as DialKit's, but each call
 * is a folder, titled by its title, in one DialKit panel named "Talkman", which the page shows while the dials
 * are on. With `typed` it is TypeScript, else plain JavaScript.
 *
 * Built on DialKit's public store (`dialkit/store`): one panel registered and updated with the whole config
 * (`registerPanel`, `updatePanel`, `unregisterPanel`), read with `getValues` and `subscribe`, and each call's
 * values given in DialKit's own shape by `resolveDialValues`. A folder goes a microtask after its call
 * unmounts, so React's StrictMode and Fast Refresh, which take effects down and run them again at once, keep
 * its values. Its title is made from its key, as DialKit makes every title, so the key is the title with what
 * DialKit would add taken out: the spaces before capitals, and dots, which divide a path.
 */
export function mountOf(draws: boolean, typed: boolean): string {
  const t = (type: string) => (typed ? type : "");
  return `"use client";
// Talkman's: ${draws ? "draws DialKit's panel, " : ""}hands DialKit's store to the page, and gives the dials Talkman adds their
// useDialKit. Each call is a folder in one DialKit panel, "Talkman", which the page shows while the dials are
// on. Talkman writes this file, and writes it again when it changes.
import { useEffect, useMemo, useSyncExternalStore } from "react";
${draws ? `import { DialRoot } from "dialkit";\n` : ""}${typed ? `import type { DialConfig, ResolvedValues } from "dialkit";\n` : ""}import { DialStore, resolveDialValues } from "dialkit/store";
${draws ? `import "dialkit/styles.css";\n` : ""}
const PANEL = "talkman";
const NAME = "Talkman";
/** A row the page keeps at 1 while a reset could take something back, so DialKit's reset arrow is live. Never shown. */
const HIDDEN = "talkmanChanges";
/** Hides that row: the class and the label are DialKit's own. */
const RULE = '.dialkit-lock-row:has([role="slider"][aria-label="Talkman Changes"]) { display: none; }';

/** Each call there is, by its id: its folder's key, its title, its config, and how many are mounted. */
const calls = new Map${t("<string, { key: string; title: string; config: DialConfig; mounted: number }>")}();
let shown = false;
/** The page asked for the panel to go while folders were left: it goes with the last of them. */
let leaving = false;

function configOf()${t(": DialConfig")} {
  const config${t(": DialConfig")} = { [HIDDEN]: [0, 0, 1, 1] };
  for (const call of calls.values()) config[call.key] = call.config;
  return config;
}

function push() {
  if (shown) DialStore.updatePanel(PANEL, NAME, configOf());
}

/** A folder's key: DialKit's title for it is the title asked. Another call's key is not taken. */
function keyFor(id${t(": string")}, title${t(": string")})${t(": string")} {
  const base = title.replace(/\\./g, "").replace(/\\s+(?=[A-Z])/g, "").trim() || "Dials";
  const taken = (key${t(": string")}) => key === HIDDEN || [...calls].some(([other, call]) => other !== id && call.key === key);
  let key = base;
  for (let n = 2; taken(key); n += 1) key = \`\${base} \${n}\`;
  return key;
}

function place(id${t(": string")}, title${t(": string")}, config${t(": DialConfig")}) {
  const call = calls.get(id);
  if (call && call.title === title && JSON.stringify(call.config) === JSON.stringify(config)) return;
  const key = call && call.title === title ? call.key : keyFor(id, title);
  calls.set(id, { key, title, config, mounted: call ? call.mounted : 0 });
  push();
}

function release(id${t(": string")}) {
  const call = calls.get(id);
  if (!call) return;
  call.mounted -= 1;
  queueMicrotask(() => {
    if (calls.get(id) !== call || call.mounted > 0) return;
    calls.delete(id);
    if (leaving && !calls.size) talkmanPanel.show(false);
    else push();
  });
}

/** What the page is given: the panel, shown or not, and the folders in it by their calls' ids. */
const talkmanPanel = {
  id: PANEL,
  hidden: HIDDEN,
  /** The panel goes once no folder is left, so the dials do not fall back to their first values before the code is baked. */
  show(on${t(": boolean")}) {
    leaving = !on && calls.size > 0;
    if (on === shown || leaving) return;
    shown = on;
    if (on) DialStore.registerPanel(PANEL, NAME, configOf());
    else DialStore.unregisterPanel(PANEL);
  },
  shown: () => shown,
  folders: () => [...calls].map(([id, call]) => ({ id, key: call.key, title: call.title })),
};

const follow = (listener${t(": () => void")}) => DialStore.subscribe(PANEL, listener);
const read = () => DialStore.getValues(PANEL);

/** DialKit's useDialKit, for the dials Talkman adds: the call is a folder of the Talkman panel. */
export function useDialKit${t("<T extends DialConfig>")}(title${t(": string")}, config${t(": T")}, options${t(": { id: string }")})${t(": ResolvedValues<T>")} {
  const id = options.id;
  const call = calls.get(id);
  const key = call && call.title === title ? call.key : keyFor(id, title);
  const flat = useSyncExternalStore(follow, read, read);
  const text = JSON.stringify(config);
  useEffect(() => {
    place(id, title, config);
    calls.get(id)${typed ? "!" : ""}.mounted += 1;
    return () => release(id);
    // Once for each id: what changes is placed below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => place(id, title, config));
  return useMemo(() => {
    const own${t(": Record<string, any>")} = {};
    for (const [path, value] of Object.entries(flat)) if (path.startsWith(\`\${key}.\`)) own[path.slice(key.length + 1)] = value;
    return resolveDialValues(config, own);
    // The config is read by its text: a new object each render is the same config.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flat, key, text]);
}

export default function TalkmanDials() {
  useEffect(() => {
    Reflect.set(window, "__talkmanDials", DialStore);
    Reflect.set(window, "__talkmanPanel", talkmanPanel);
  }, []);
  return ${draws ? "(\n    <>\n      <style>{RULE}</style>\n      <DialRoot />\n    </>\n  )" : "<style>{RULE}</style>"};
}
`;
}

/** The mount, for a TypeScript app that has no DialRoot of its own. */
export const MOUNT = mountOf(true, true);
/** The mount for a TypeScript app that draws its own DialRoot: it does not draw another. */
export const MOUNT_STORE_ONLY = mountOf(false, true);

/** The mount to write: typed for a TypeScript app, and with no DialRoot when a file of the app's own already imports one. */
export function mountText(app: App & { ok: true }): string {
  const path = mountPath(app);
  return mountOf(!anyFile(app.dir, path, importsDialRoot), path.endsWith(".tsx"));
}

/** Whether the mount at `path` is one this Talkman writes, of either kind. One written by an older Talkman is written again. */
export function current(path: string, text: string | null): boolean {
  const typed = path.endsWith(".tsx");
  return text === mountOf(true, typed) || text === mountOf(false, typed);
}

/**
 * The import of Talkman's useDialKit for a file of the app: by a relative path from the file to the mount,
 * without its ending, as a module bundler and TypeScript both read it.
 */
export function importOf(file: string, mount: string): string {
  const path = relative(dirname(file), mount).split(sep).join("/").replace(/\.[jt]sx$/, "");
  return path.startsWith(".") ? path : `./${path}`;
}

/** The line the side agent is given for a file: the import, written out. */
export const importLine = (from: string) => `import { useDialKit } from "${from}";`;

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
