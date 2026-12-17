// A TypeScript for the tests. What is written early is checked with the app's own TypeScript, and this folder
// brings none. So the tests borrow one: the empty app's in spikes/blank-app when its packages are installed,
// or one that Node finds by itself. Where there is neither, the tests that need one are skipped.
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

function find() {
  for (const from of [join(here, "..", "..", "spikes", "blank-app", "package.json"), import.meta.url]) {
    try {
      return dirname(createRequire(from).resolve("typescript/package.json"));
    } catch {
      // Not there.
    }
  }
  return null;
}

/** The folder of a TypeScript, or null when none was found. */
export const TYPESCRIPT = find();
/** Why the tests that need a TypeScript are skipped, or false when they are not. */
export const noTypescript = TYPESCRIPT ? false : "no TypeScript was found: install the packages of spikes/blank-app";

/**
 * A new folder that is an app: a package with `files` in it (path from the folder -> text), and TypeScript
 * installed. With `typescript` false it has one that cannot be loaded, so that none found outside the app
 * (by NODE_PATH, say) stands in for it. Gives the folder's whole path.
 */
export function app(files = {}, { typescript = true } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "talkman-app-")));
  writeFileSync(join(dir, "package.json"), "{}");
  mkdirSync(join(dir, "node_modules"));
  if (typescript && TYPESCRIPT) symlinkSync(TYPESCRIPT, join(dir, "node_modules", "typescript"));
  if (!typescript) files = { "node_modules/typescript/package.json": '{ "main": "index.js" }', "node_modules/typescript/index.js": 'throw new Error("not installed");\n', ...files };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}
