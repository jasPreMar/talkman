// The address of a file's page, read from where the file is.
//
// Picking a page should show that page. Most frameworks give a page its
// address by where its file sits, so the address can be read from the path
// with no code run. There are two ways of doing that, and each framework uses
// one of them: a folder is a page when it holds a page file, or every file in
// the pages folder is a page. Which framework does which is the short list
// below. An address with a part that changes (`[id]`) cannot be opened without
// knowing a real value, so it is given as a pattern instead.
import fs from "node:fs";
import path from "node:path";

const SCRIPT = /\.(tsx|ts|jsx|js|mdx|md)$/;

/** How each framework, known by its package, turns files into addresses. */
const FRAMEWORKS = [
  {
    uses: "next",
    folders: { roots: ["app", "src/app"], page: /^page\.(tsx|ts|jsx|js|mdx|md)$/, whole: /^(page|layout|template)\.[a-z]+$/ },
    files: { roots: ["pages", "src/pages"], page: SCRIPT, skip: /^(_|api\/)/ },
    base: nextBasePath,
  },
  { uses: "@sveltejs/kit", folders: { roots: ["src/routes"], page: /^\+page\.svelte$/, whole: /^\+(page|layout)\.svelte$/ } },
  { uses: "astro", files: { roots: ["src/pages"], page: /\.(astro|md|mdx|html)$/ } },
  { uses: "nuxt", files: { roots: ["pages", "app/pages"], page: /\.vue$/ } },
];

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

const within = (file, folder) => file.startsWith(folder + path.sep);

/** A Next.js app can be served under a prefix, set in its config file. */
function nextBasePath(appDir) {
  for (const name of ["next.config.js", "next.config.mjs", "next.config.ts", "next.config.cjs"]) {
    try {
      const found = /\bbasePath\s*:\s*["'`](\/[^"'`]*)["'`]/.exec(fs.readFileSync(path.join(appDir, name), "utf8"));
      if (found) return found[1].replace(/\/$/, "");
    } catch {
      // No such config file.
    }
  }
  return "";
}

/** Folder or file names as an address. Null when one of them is not part of any address. */
function address(parts) {
  const kept = [];
  let changes = false;
  for (const part of parts) {
    // Folders that only group pages, or name a slot of the page above, add nothing.
    if (/^\([^.)][^)]*\)$/.test(part) || part.startsWith("@")) continue;
    // A private folder, or one that takes over another page's address, is not a page's own.
    if (part.startsWith("_") || part.startsWith("(")) return null;
    if (part.includes("[")) changes = true;
    kept.push(part);
  }
  const text = "/" + kept.join("/");
  return changes ? { pattern: text } : { path: text };
}

const hasPage = (folder, page) => {
  try {
    return fs.readdirSync(folder).some((name) => page.test(name));
  } catch {
    return false;
  }
};

/** The nearest page folder below `folder`, one that can be opened if there is one. */
function pageBelow(folder, root, page, depth = 3) {
  let level = [folder];
  let pattern = null;
  for (let step = 0; step < depth && level.length; step++) {
    const next = [];
    for (const parent of level) {
      let entries = [];
      try {
        entries = fs.readdirSync(parent, { withFileTypes: true }).filter((entry) => entry.isDirectory());
      } catch {
        continue;
      }
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const child = path.join(parent, entry.name);
        next.push(child);
        if (!hasPage(child, page)) continue;
        const found = address(path.relative(root, child).split(path.sep));
        if (found?.path) return found;
        pattern ??= found;
      }
    }
    level = next;
  }
  return pattern;
}

/** A folder is a page when it holds a page file. Any other file in or under it belongs to that page. */
function folderRoute(root, file, page) {
  const own = path.dirname(file);
  const isPage = page.test(path.basename(file));
  // A file that is not a page itself may wrap pages below it, as a layout does.
  if (!isPage && !hasPage(own, page)) {
    const below = pageBelow(own, root, page);
    if (below) return below;
  }
  for (let folder = own; folder === root || within(folder, root); folder = path.dirname(folder)) {
    if (hasPage(folder, page)) {
      const found = address(folder === root ? [] : path.relative(root, folder).split(path.sep));
      if (found) return found;
    }
    if (folder === root) break;
  }
  return null;
}

/** Every file in the pages folder is a page, named by its path. */
function fileRoute(root, file, { page, skip }) {
  const relative = path.relative(root, file).split(path.sep).join("/");
  if (!page.test(relative) || skip?.test(relative)) return null;
  const parts = relative.replace(/\.[^./]+$/, "").split("/");
  if (parts.at(-1) === "index") parts.pop();
  return address(parts);
}

/**
 * Where the app serves the page a file belongs to: `{ path }` when it can be
 * opened, `{ pattern }` when part of the address changes, or null when the
 * file's place says nothing. `whole` is true when the file is itself a page,
 * or what wraps one, and not a part of a page. `app` is what apps.mjs chose,
 * and `file` a full path.
 */
export function routeFor(app, file) {
  if (/\.html?$/.test(file) && (file === path.join(app.dir, path.basename(file)) || within(file, app.dir))) {
    // Plain files are served by their own path, and a public folder from the top.
    const relative = path.relative(app.dir, file).split(path.sep).join("/").replace(/^public\//, "");
    return { path: "/" + relative.replace(/(^|\/)index\.html?$/, "$1"), whole: true };
  }
  if (app.kind !== "dev") return null;
  const manifest = readJson(path.join(app.dir, "package.json"));
  const uses = { ...manifest?.dependencies, ...manifest?.devDependencies };
  for (const framework of FRAMEWORKS) {
    if (!uses[framework.uses]) continue;
    const prefixed = (found) => {
      const base = found && framework.base ? framework.base(app.dir) : "";
      if (!found || !base) return found;
      const [key, value] = Object.entries(found)[0];
      return { [key]: base + (value === "/" ? "" : value) };
    };
    for (const kind of ["folders", "files"]) {
      const rule = framework[kind];
      for (const name of rule?.roots ?? []) {
        const root = path.join(app.dir, name);
        if (!within(file, root)) continue;
        const found = prefixed(kind === "folders" ? folderRoute(root, file, rule.page) : fileRoute(root, file, rule));
        const whole = kind === "files" || rule.whole.test(path.basename(file));
        return found && { ...found, whole };
      }
    }
  }
  return null;
}

/** Whether the framework treats this file as a page itself: not a layout, and not a part of a page. */
function isPageFile(app, file) {
  // Plain HTML is a page only in a folder of plain files. Under a dev server it is the shell the app is mounted in.
  if (/\.html?$/.test(file)) return app.kind === "static" && (file === path.join(app.dir, path.basename(file)) || within(file, app.dir));
  if (app.kind !== "dev") return false;
  const manifest = readJson(path.join(app.dir, "package.json"));
  const uses = { ...manifest?.dependencies, ...manifest?.devDependencies };
  for (const framework of FRAMEWORKS) {
    if (!uses[framework.uses]) continue;
    for (const root of framework.folders?.roots ?? []) {
      if (within(file, path.join(app.dir, root))) return framework.folders.page.test(path.basename(file));
    }
    for (const root of framework.files?.roots ?? []) {
      if (within(file, path.join(app.dir, root))) return framework.files.page.test(path.basename(file));
    }
  }
  return false;
}

/** Whether an address fits a pattern such as `/projects/[id]/logs` or `/docs/[[...slug]]`. */
function fitsPattern(pattern, pathname) {
  let source = "";
  for (const part of pattern.split("/").filter(Boolean)) {
    if (/^\[\[\.\.\.[^\]]+\]\]$/.test(part)) source += "(?:/.*)?";
    else if (/^\[\.\.\.[^\]]+\]$/.test(part)) source += "/.+";
    else if (/^\[[^\]]+\]$/.test(part)) source += "/[^/]+";
    else source += "/" + part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${source || "/"}$`).test(pathname);
}

/**
 * The file that is the page at an address: the reverse of `routeFor`. `files`
 * are full paths. A page whose address is exactly this one is preferred to one
 * whose address has a part that changes. Null when no page file draws it, as in
 * an app that routes in its own code.
 */
export function fileForAddress(app, files, pathname) {
  const wanted = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  let fitting = null;
  for (const file of [...files].sort()) {
    if (!isPageFile(app, file)) continue;
    const route = routeFor(app, file);
    if (route?.path === wanted) return file;
    if (!fitting && route?.pattern && fitsPattern(route.pattern, wanted)) fitting = file;
  }
  return fitting;
}
