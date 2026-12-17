// Which app of a project to run.
//
// A project may be one app, or a workspace holding several apps and the
// packages they share. Talkman runs one app at a time: the one that owns the file
// the designer picked. That is the nearest folder above the file with a dev
// server of its own. A file in a shared package belongs to an app that uses the
// package. A script at the top of a workspace that starts every app at once is
// never the answer, because then nothing says which app the canvas shows.
//
// Nothing here knows any one workspace tool beyond a few short lists: the
// commands that start many things, the commands that only build, where Nx
// keeps a project's targets when it has no package.json, and that a workspace
// run by Turborepo starts one of its apps through it (see commandFor in runner.mjs).
import fs from "node:fs";
import path from "node:path";

const SKIP = new Set(["node_modules", ".git", ".next", "dist", "build", "out", ".turbo", ".cache", "coverage"]);
/** How far below the project's folder packages are looked for. */
const DEPTH = 4;

/** Commands and flags that run a script in many packages, not one dev server. */
const RUNS_MANY = [
  /(^|[\s"'&;|])(turbo|nx|lerna|rush|wsrun|ultra|concurrently|npm-run-all|run-p|run-s)(?=\s|$)/,
  /\s(-r|--recursive|--parallel|--filter|-F|--workspaces|-ws|--workspace|-w)(?=[\s=]|$)/,
  /\bworkspaces?\s+(foreach|run)\b/,
];
/** Commands that compile and watch, and never serve a page. */
const ONLY_BUILDS = /^(tsc|tsup|tsdown|rollup|unbuild|swc|babel|esbuild|bunchee|microbundle|pkgroll|sass|postcss|tailwindcss)$/;
/** The Nx targets that start a dev server, in the order they are looked for. */
const NX_TARGETS = ["dev", "serve"];

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

const within = (folder, parent) => folder === parent || folder.startsWith(parent + path.sep);

/** Whether a dev script serves pages. One made only of compilers does not. */
export function servesPages(script) {
  const commands = script
    .split(/&&|\|\||[;&]/)
    .map((part) => {
      let text = part.trim();
      // Settings and wrappers in front of the command itself.
      for (let before = ""; before !== text; ) {
        before = text;
        text = text.replace(/^[A-Za-z_][A-Za-z0-9_]*=\S*\s+/, "").replace(/^(npx|bunx|pnpm exec|pnpm dlx|yarn|cross-env)\s+/, "");
      }
      return text.split(/\s+/)[0];
    })
    .filter(Boolean);
  return commands.length > 0 && !commands.every((command) => ONLY_BUILDS.test(command));
}

/** One folder as a package: its name, how its dev server is started, and the packages it uses. */
function describe(folder, nxRoot) {
  const manifest = readJson(path.join(folder, "package.json"));
  const project = nxRoot ? readJson(path.join(folder, "project.json")) : null;
  if (!manifest && !project) return null;
  const needs = new Set(
    ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap((key) =>
      Object.keys(manifest?.[key] ?? {}),
    ),
  );
  const found = { dir: folder, name: manifest?.name ?? project?.name ?? null, script: null, nx: null, needs };
  if (typeof manifest?.scripts?.dev === "string") found.script = manifest.scripts.dev;
  else {
    const target = NX_TARGETS.find((name) => project?.targets?.[name]);
    if (target) {
      const name = project.name ?? path.basename(folder);
      found.nx = { root: nxRoot, project: name, target };
      found.script = `nx run ${name}:${target}`;
    }
  }
  return found;
}

/** Every package in a project, the shallowest first and then by name. */
export function packagesIn(root) {
  const nxRoot = fs.existsSync(path.join(root, "nx.json")) ? root : null;
  const found = [];
  const walk = (folder, depth) => {
    const here = describe(folder, nxRoot);
    if (here) found.push(here);
    if (depth === DEPTH) return;
    let entries = [];
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !SKIP.has(entry.name) && !entry.name.startsWith(".")) {
        walk(path.join(folder, entry.name), depth + 1);
      }
    }
  };
  walk(root, 0);
  const depth = (item) => (item.dir === root ? 0 : path.relative(root, item.dir).split(path.sep).length);
  return found.sort((a, b) => depth(a) - depth(b) || a.dir.localeCompare(b.dir));
}

const serves = (item) => !!item.script && (!!item.nx || servesPages(item.script));

/** A package whose dev script starts the apps below it, not a server of its own. */
const startsMany = (item, all) =>
  !!item.script &&
  !item.nx &&
  RUNS_MANY.some((pattern) => pattern.test(item.script)) &&
  all.some((other) => other !== item && serves(other) && within(other.dir, item.dir));

const isApp = (item, all) => serves(item) && !startsMany(item, all);

/**
 * The folder Turborepo runs a package from: the highest one above the package
 * with a `turbo.json`, when the project has turbo among its packages. A
 * workspace's tasks can depend on other packages' tasks (generating code, say),
 * which only its own runner knows to do first.
 */
function turboRoot(dir, root) {
  let top = null;
  for (let folder = path.dirname(dir); within(folder, root); folder = path.dirname(folder)) {
    if (fs.existsSync(path.join(folder, "turbo.json"))) top = folder;
    if (folder === root) break;
  }
  if (!top) return null;
  const manifest = readJson(path.join(top, "package.json"));
  return manifest?.devDependencies?.turbo || manifest?.dependencies?.turbo ? top : null;
}

const asApp = (item, root) => {
  const app = { kind: "dev", dir: item.dir, script: item.script };
  if (item.nx) app.nx = item.nx;
  else {
    const turbo = turboRoot(item.dir, root);
    if (turbo) app.turbo = turbo;
  }
  return app;
};

/** The apps of a project: every package with a dev server of its own. */
export function appsIn(root) {
  const all = packagesIn(root);
  return all.filter((item) => isApp(item, all)).map((item) => asApp(item, root));
}

/** The apps that use a package, directly or through other packages, the nearest first. */
function usersOf(item, all) {
  if (!item.name) return [];
  const users = [];
  const seen = new Set([item]);
  let names = [item.name];
  while (names.length) {
    const next = [];
    for (const other of all) {
      if (seen.has(other) || !names.some((name) => other.needs.has(name))) continue;
      seen.add(other);
      if (isApp(other, all)) users.push(other);
      if (other.name) next.push(other.name);
    }
    names = next;
  }
  return users;
}

/** Of several apps that would do: the one the designer opened, then the one already running, then the first. */
function prefer(apps, root, hint, running) {
  const opened = path.join(root, hint ?? "");
  return (
    apps.find((app) => app.dir === opened) ??
    (hint ? apps.find((app) => within(app.dir, opened)) : null) ??
    apps.find((app) => app.dir === running) ??
    apps[0] ??
    null
  );
}

/** The app that owns a file, or null when nothing in the project says. */
function ownerOf(root, file, all, hint, running) {
  const known = new Map(all.map((item) => [item.dir, item]));
  const nxRoot = fs.existsSync(path.join(root, "nx.json")) ? root : null;
  for (let folder = path.dirname(path.join(root, file)); within(folder, root); folder = path.dirname(folder)) {
    // A package deeper than the search went is still read when the file is in it.
    const item = known.get(folder) ?? describe(folder, nxRoot);
    if (item) {
      if (isApp(item, all)) return item;
      const user = prefer(usersOf(item, all), root, hint, running);
      if (user) return user;
    }
    if (folder === root) break;
  }
  return null;
}

/** A folder of plain files to serve as they are, holding `file` when one is given. */
function staticApp(root, hint, file) {
  const opened = path.join(root, hint ?? "");
  const holds = (folder) => !file || within(path.join(root, file), folder);
  for (const folder of [opened, root, path.join(root, "public")]) {
    if (fs.existsSync(path.join(folder, "index.html")) && holds(folder)) return { kind: "static", dir: folder };
  }
  if (file) return /\.html?$/.test(file) ? { kind: "static", dir: root } : null;
  const hasHtml = (folder) => {
    try {
      return fs.readdirSync(folder).some((name) => name.endsWith(".html"));
    } catch {
      return false;
    }
  };
  const folders = [];
  const walk = (folder, depth) => {
    folders.push(folder);
    if (depth === 2) return;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.isDirectory() && !SKIP.has(entry.name) && !entry.name.startsWith(".")) walk(path.join(folder, entry.name), depth + 1);
    }
  };
  walk(root, 0);
  const html = folders.find(hasHtml);
  return html ? { kind: "static", dir: html } : null;
}

/**
 * What to run before any file is picked. Null when the project has several
 * apps and nothing says which: the choice then waits for a file.
 * `hint` is the folder the designer opened, as a path inside `root`.
 */
export function startingApp(root, hint = "") {
  const all = packagesIn(root);
  const apps = all.filter((item) => isApp(item, all));
  const opened = path.join(root, hint);
  const exact = apps.find((app) => app.dir === opened);
  if (exact) return asApp(exact, root);
  const inside = apps.filter((app) => within(app.dir, opened));
  const choices = inside.length ? inside : apps;
  if (choices.length === 1) return asApp(choices[0], root);
  if (choices.length > 1) return null;
  // No dev server that Talkman recognises. A dev script of any kind is still the project's own way to run.
  const scripted = all.find((item) => item.script);
  return scripted ? asApp(scripted, root) : staticApp(root, hint, null);
}

/**
 * The app to run for a file: `{ kind: "dev", dir, script }` (with `turbo` or
 * `nx` when the workspace's own runner starts it), or
 * `{ kind: "static", dir }` for plain files, or null when there is nothing to run.
 * With no file, or a file nothing owns, it is the app already `running`, the
 * one the designer opened (`hint`), or the first.
 */
export function appFor(root, { file = null, hint = "", running = null } = {}) {
  const all = packagesIn(root);
  const apps = all.filter((item) => isApp(item, all));
  if (file) {
    const owner = ownerOf(root, file, all, hint, running);
    if (owner) return asApp(owner, root);
    // A page of plain HTML that no app serves is its own page.
    if (/\.html?$/.test(file)) return staticApp(root, hint, file);
  }
  const fallback = prefer(apps, root, hint, running) ?? all.find((item) => item.script);
  return fallback ? asApp(fallback, root) : staticApp(root, hint, null);
}
