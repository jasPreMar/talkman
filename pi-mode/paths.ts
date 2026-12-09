// The file a tool's path means, read exactly as pi's own edit and write tools read it, so that the file
// kept before a write is the file pi then writes.
import { homedir } from "node:os";
import { isAbsolute, join, resolve } from "node:path";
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
