// A project's Storybook, as Pablo needs to know it.
//
// A story is one component drawn on its own, with the data and the wrapping it
// needs, by the project's own Storybook. Pablo shows a story where it used to
// show a page of the app, so it has to find the project's Storybook, read the
// list of its stories, and know which files are the design and which are only
// the data a story is shown with.
import fs from "node:fs";
import path from "node:path";

const SKIP = new Set(["node_modules", ".git", "dist", "build", "out", ".next", "storybook-static", "coverage"]);
const MAX_DEPTH = 3;

/**
 * Every Storybook that `dir` could mean, nearest first: `{ dir, depth }`.
 *
 * Looking up from `dir` to `root`, the first folder with a `.storybook` is the
 * only answer: it is the one this part of the project is drawn by. With none
 * above, the ones below are given, by how far down they are and then by path.
 * Two at the same depth are equally near, and which is meant is not ours to guess.
 */
export function findStorybooks(dir, root) {
  for (let folder = dir; ; folder = path.dirname(folder)) {
    if (fs.existsSync(path.join(folder, ".storybook"))) return [{ dir: folder, depth: 0 }];
    if (folder === root || folder === path.dirname(folder)) break;
  }
  const found = [];
  const look = (folder, depth) => {
    if (depth > MAX_DEPTH) return;
    let names = [];
    try {
      names = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of names) {
      if (!entry.isDirectory() || SKIP.has(entry.name) || entry.name === ".storybook") continue;
      const inner = path.join(folder, entry.name);
      if (fs.existsSync(path.join(inner, ".storybook"))) found.push({ dir: inner, depth: depth + 1 });
      else look(inner, depth + 1);
    }
  };
  look(dir, 0);
  return found.sort((a, b) => a.depth - b.depth || a.dir.localeCompare(b.dir));
}

const plain = (file) => (typeof file === "string" && file ? file.replace(/^\.\//, "") : null);

/**
 * The stories in Storybook's own list (`/index.json`), in its order: `{ id, title, name,
 * file, component }`, with paths from the Storybook's folder. Pages of documentation
 * are not stories and are left out. Anything that is not such a list gives none.
 */
export function storyList(index) {
  const entries = index && typeof index === "object" && index.entries && typeof index.entries === "object" ? index.entries : {};
  const stories = [];
  for (const entry of Object.values(entries)) {
    if (!entry || entry.type !== "story" || typeof entry.id !== "string" || !plain(entry.importPath)) continue;
    stories.push({
      id: entry.id,
      title: String(entry.title ?? ""),
      name: String(entry.name ?? ""),
      file: plain(entry.importPath),
      component: plain(entry.componentPath),
    });
  }
  return stories;
}

/** A story's own page, with none of Storybook's interface around it. */
export const storyPath = (id) => `/iframe.html?id=${encodeURIComponent(id)}&viewMode=story`;

/**
 * The file of the component a story is about, read from the story's own text, for a
 * Storybook whose list does not say. Only an import from beside the story can be
 * followed here; one that goes by another name for a folder gives null.
 */
export function componentOf(storyText, storyFile) {
  const named = /\bcomponent\s*:\s*([A-Za-z_$][\w$]*)/.exec(storyText);
  if (!named) return null;
  const name = named[1];
  for (const [, clause, source] of storyText.matchAll(/import\s+(?:type\s+)?([^;]*?)\s+from\s+["']([^"']+)["']/g)) {
    const names = clause
      .replace(/[{}]/g, ",")
      .split(",")
      .map((part) => part.trim().split(/\s+as\s+/).pop())
      .filter(Boolean);
    if (!names.includes(name)) continue;
    if (!source.startsWith(".")) return null;
    return path.posix.normalize(path.posix.join(path.posix.dirname(storyFile), source));
  }
  return null;
}

const MOCK_WORDS = new Set(["mocks", "__mocks__", "fixtures", "__fixtures__"]);

/**
 * Is this file the data a story is shown with, and not the design itself? A story's own
 * file is, and so is a file named or foldered as mocks or fixtures. It goes by the name
 * alone: a project that keeps such data somewhere else will have it taken for code.
 */
export function isMockData(file) {
  const parts = file.split("/");
  const name = parts.pop() ?? "";
  if (/\.stories\.[a-z]+$/i.test(name)) return true;
  if (/\.(mock|mocks|fixture|fixtures)\.[a-z]+$/i.test(name)) return true;
  if (MOCK_WORDS.has(name.replace(/\.[a-z]+$/i, ""))) return true;
  return parts.some((part) => MOCK_WORDS.has(part));
}
