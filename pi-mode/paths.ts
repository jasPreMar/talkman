// The file a tool's path means, read exactly as pi's own edit and write tools read it, so that the file
// kept before a write is the file pi then writes.
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The kinds of space pi turns into a plain one. */
const OTHER_SPACES = /[  -   　]/g;

export function fileOf(path: string, cwd: string): string {
  let plain = path.replace(OTHER_SPACES, " ");
  if (plain.startsWith("@")) plain = plain.slice(1);
  if (plain === "~") return homedir();
  if (plain.startsWith("~/")) plain = join(homedir(), plain.slice(2));
  else if (/^file:\/\//.test(plain)) plain = fileURLToPath(plain);
  return isAbsolute(plain) ? resolve(plain) : resolve(cwd, plain);
}

/**
 * The one true path of a file, with links followed and, on a disk that ignores case, the case as stored, so
 * two ways of naming one file compare equal. A file not there yet is its folder's true path and its name.
 */
export function truePath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    const up = dirname(path);
    return up === path ? path : join(truePath(up), basename(path));
  }
}
