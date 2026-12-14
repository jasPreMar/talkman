// Puts a file's new text in place in one step, so that nothing reading the file (the app's dev server) can
// find it empty or half written: the text is written beside, then swapped in under the file's name.
import { accessSync, constants, existsSync, mkdirSync, readFileSync, renameSync, rmdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Files } from "../steps.ts";

let count = 0;

/**
 * `beside` is a folder on the same disk that the app's dev server does not watch. If the swap cannot be
 * made, the file is written the plain way, and fails as that fails.
 */
export function swapIn(path: string, text: string, beside: string) {
  let written: string | null = null;
  try {
    mkdirSync(beside, { recursive: true });
    mkdirSync(dirname(path), { recursive: true });
    let mode: number | undefined;
    try {
      mode = statSync(path).mode;
    } catch {
      // A new file.
    }
    // Another file put under its name would replace even a file that may not be written. It is not to.
    if (mode !== undefined) accessSync(path, constants.W_OK);
    written = join(beside, `${process.pid}-${(count += 1)}.tmp`);
    writeFileSync(written, text, mode === undefined ? {} : { mode });
    renameSync(written, path);
  } catch {
    if (written) rmSync(written, { force: true });
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
}

/** The folders that would have to be made for a file to be written, the innermost first. */
export function missing(path: string): string[] {
  const folders: string[] = [];
  for (let folder = dirname(path); !existsSync(folder) && dirname(folder) !== folder; folder = dirname(folder)) folders.push(folder);
  return folders;
}

/** The files as early writes reach them, and the write a tool makes when it runs. */
export type Swapping = Files & {
  /**
   * A write that is to stay: a tool's own. The folders made for the file are no longer taken away with it.
   * Nothing is written when the file already holds the text, which it does when the last early write was the
   * whole change: written again, the app would draw the same thing a second time.
   */
  keep(path: string, text: string): void;
};

/** The real files, written by swapping in. A file that was made early is taken away again with the folders made for it. */
export function swapping(beside: string): Swapping {
  /** The folders that were made for a file, the innermost first. */
  const made = new Map<string, string[]>();
  const read = (path: string) => {
    try {
      return readFileSync(path, "utf8");
    } catch {
      return null;
    }
  };
  return {
    read,
    write(path, text) {
      const folders = missing(path);
      if (folders.length) made.set(path, folders);
      swapIn(path, text, beside);
    },
    remove(path) {
      rmSync(path, { force: true });
      for (const folder of made.get(path) ?? []) {
        try {
          rmdirSync(folder);
        } catch {
          // Something else is in it now: it stays, and so do the folders it is in.
          break;
        }
      }
      made.delete(path);
    },
    keep(path, text) {
      made.delete(path);
      if (read(path) !== text) swapIn(path, text, beside);
    },
  };
}
