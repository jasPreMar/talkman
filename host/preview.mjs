// A preview of one component: a page of its own in the project.
//
// Talkman can pull a component out of the running app only while the app is
// drawing it. For every other component it adds a small page to the session's
// copy of the project that draws just that component. The project's own dev
// server serves the page, so the component has the project's real styles,
// fonts and settings. What the page draws (the component, with example content)
// is written by the agent. Where the page goes is the one thing here that
// depends on the framework: each one adds a page in its own way, so each has a
// small recipe. With no recipe that fits, the project gets no previews.
//
// Previews live in folders named `talkman-preview` and are kept out of git, so
// they are never committed or merged into the designer's project.
import fs from "node:fs";
import path from "node:path";
import { git } from "./git.mjs";

export const PREVIEW_DIR = "talkman-preview";

/** Lines kept on each side of a use, so the agent sees what the app passes the component. */
const AROUND = 8;
const MAX_USES = 3;
const MAX_FILE_BYTES = 400_000;

const posix = (file) => file.split(path.sep).join("/");

const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
};

const firstFolder = (root, names) =>
  names.map((name) => path.join(root, name)).find((folder) => fs.existsSync(folder) && fs.statSync(folder).isDirectory());

/** A name for a file's preview. Two files with the same name in different folders get different ones. */
export function slugFor(file) {
  const slug = file
    .replace(/\.[^./]+$/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "component";
}

// -- recipes: how each kind of project adds a page ---------------------------------------------

const REACT_RULES = [
  "This project is built with React.",
  "- The first line of the file is `// @ts-nocheck`.",
  "- Default-export a React component that takes no props and returns the preview.",
].join("\n");

/**
 * The page around a React preview. Talkman writes this part, so that what the
 * framework needs of a page is right by construction and the agent only has to
 * write what is drawn.
 */
const reactPage = (from, client) => `${client ? '"use client";\n' : ""}// Written by Talkman: a page that draws one component by itself. It is not part of the project.
import Preview from "${from}";

export default function TalkmanPreview() {
  // Alone on a page, a component's outer box would stretch across it. This holds it to its own width.
  return (
    <div style={{ width: "fit-content" }}>
      <Preview />
    </div>
  );
}
`;

/**
 * How the project in `appDir` adds a page, or null when Talkman does not know.
 * `place` says where the agent's file goes (`file`), the address the preview
 * is then served at (`url`), and the files around it that Talkman writes itself
 * (`scaffold`). `rules` is what the agent's file must be, in words.
 */
export function recipeFor(appDir) {
  const manifest = readJson(path.join(appDir, "package.json"));
  const uses = { ...manifest?.dependencies, ...manifest?.devDependencies };
  const extension = fs.existsSync(path.join(appDir, "tsconfig.json")) ? "tsx" : "jsx";

  if (uses.next) {
    // The app router: a folder with a page file in it is a page, and other files in it are not.
    const router = firstFolder(appDir, ["app", "src/app"]);
    if (router) {
      return {
        kind: "next-app",
        rules: REACT_RULES,
        place: (slug) => {
          const folder = path.join(router, PREVIEW_DIR, slug);
          return {
            file: path.join(folder, `preview.${extension}`),
            url: `/${PREVIEW_DIR}/${slug}`,
            scaffold: [{ file: path.join(folder, `page.${extension}`), content: reactPage("./preview", true) }],
          };
        },
      };
    }
    // The pages router: every file in the pages folder is a page, so the agent's file is kept beside it.
    const pages = firstFolder(appDir, ["pages", "src/pages"]);
    if (pages) {
      return {
        kind: "next-pages",
        rules: REACT_RULES,
        place: (slug) => {
          const file = path.join(appDir, PREVIEW_DIR, `${slug}.${extension}`);
          const page = path.join(pages, PREVIEW_DIR, `${slug}.${extension}`);
          return {
            file,
            url: `/${PREVIEW_DIR}/${slug}`,
            scaffold: [{ file: page, content: reactPage(importPath(page, file), false) }],
          };
        },
      };
    }
  }
  return null;
}

/** How the file at `from` imports the file at `to`: by a relative path, which needs no alias. */
export function importPath(from, to) {
  const relative = posix(path.relative(path.dirname(from), to));
  // Script files are imported without their extension. A .vue or .svelte file keeps its own.
  return (relative.startsWith(".") ? relative : `./${relative}`).replace(/\.(tsx|ts|jsx|js|mjs)$/, "");
}

// -- what the agent is told ---------------------------------------------------------------------

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Where the project uses a component, with the lines around each use. This is
 * how the agent learns what the app really passes it, which is what example
 * content should look like.
 */
export function findUses(root, files, names, skip) {
  // `<Name` followed by anything that could not be more of a longer name.
  const patterns = names.slice(0, 3).map((name) => new RegExp(`<${escaped(name)}(?![A-Za-z0-9_.])`));
  const uses = [];
  for (const file of files) {
    if (uses.length >= MAX_USES || !patterns.length) break;
    if (file === skip || file.split("/").includes(PREVIEW_DIR)) continue;
    let lines;
    try {
      const full = path.join(root, file);
      if (fs.statSync(full).size > MAX_FILE_BYTES) continue;
      lines = fs.readFileSync(full, "utf8").split("\n");
    } catch {
      continue;
    }
    const at = lines.findIndex((line) => patterns.some((pattern) => pattern.test(line)));
    if (at >= 0) uses.push({ file, text: lines.slice(Math.max(0, at - AROUND), at + AROUND + 1).join("\n") });
  }
  return uses;
}

/**
 * Everything about one file's preview: whether this project can have one,
 * where it goes, whether it has been written, and what the agent needs in
 * order to write it. `file` and `files` are paths inside `root`.
 */
export function describePreview({ root, appDir, file, names, files }) {
  const recipe = appDir ? recipeFor(appDir) : null;
  if (!recipe) {
    return { supported: false, reason: "Talkman does not know how to add a preview page to this kind of project yet." };
  }
  const placed = recipe.place(slugFor(file));
  return {
    supported: true,
    kind: recipe.kind,
    file: posix(path.relative(root, placed.file)),
    url: placed.url,
    exists: fs.existsSync(placed.file),
    rules: recipe.rules,
    importPath: importPath(placed.file, path.join(root, file)),
    uses: findUses(root, files, names, file),
  };
}

// -- writing one --------------------------------------------------------------------------------

/** Tell git to ignore previews in this repository, without touching any file the project tracks. */
export async function keepOutOfGit(root) {
  let rules;
  try {
    // The repository's own list of ignored files. Worktrees of one repository share it.
    rules = path.resolve(root, await git(root, "rev-parse", "--git-path", "info/exclude"));
  } catch {
    return; // not a git repository: there is nothing to keep it out of
  }
  const rule = `${PREVIEW_DIR}/`;
  const current = fs.existsSync(rules) ? fs.readFileSync(rules, "utf8") : "";
  if (current.split("\n").includes(rule)) return;
  fs.mkdirSync(path.dirname(rules), { recursive: true });
  const gap = current && !current.endsWith("\n") ? "\n" : "";
  fs.appendFileSync(rules, `${gap}# Talkman's previews of single components\n${rule}\n`);
}

/** Put a preview's file where the project will serve it. Resolves with its address. */
export async function writePreview({ root, appDir, file, code }) {
  const recipe = appDir ? recipeFor(appDir) : null;
  if (!recipe) throw new Error("Talkman does not know how to add a preview page to this kind of project yet.");
  const placed = recipe.place(slugFor(file));
  // Before the files exist, so they are never seen as changes.
  await keepOutOfGit(root);
  for (const part of [...placed.scaffold, { file: placed.file, content: code }]) {
    fs.mkdirSync(path.dirname(part.file), { recursive: true });
    fs.writeFileSync(part.file, part.content);
  }
  return { url: placed.url, file: posix(path.relative(root, placed.file)) };
}

const status = async (url) => (await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000) })).status;

/**
 * Wait until the project serves a page that was just added. A dev server takes
 * a moment to notice a new page and answers "not found" until it has, and the
 * first answer after that includes building it. Resolves false when the page
 * never appears. A page that fails to build still counts: it is there, showing its error.
 */
export async function untilServed(url, { tries = 40, pause = 300, get = status } = {}) {
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      if ((await get(url)) !== 404) return true;
    } catch {
      // Not answering yet.
    }
    await new Promise((resolve) => setTimeout(resolve, pause));
  }
  return false;
}
