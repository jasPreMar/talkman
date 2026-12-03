// Where a piece of text on screen is written.
//
// The designer points at a title and says "change this". The title may be
// written in the component, or handed to it by the story as data. Knowing which
// file holds it is a hint for whoever makes the change, and nothing more: a
// text that is worked out, or comes from a mocked request, is found nowhere.
import path from "node:path";

const MAX_FOUND = 5;
const MIN_LENGTH = 2;

/**
 * The places `needle` is written in `files` (`{ path, text }`), as `{ path, line }`, the
 * shorter file first: a story's file is short, and data is the likelier home of a text.
 */
export function findText(files, needle) {
  const wanted = String(needle ?? "").trim();
  if (wanted.length < MIN_LENGTH) return [];
  const found = [];
  for (const file of [...files].sort((a, b) => a.text.length - b.text.length)) {
    const lines = file.text.split("\n");
    for (let i = 0; i < lines.length && found.length < MAX_FOUND; i++) {
      if (lines[i].includes(wanted)) found.push({ path: file.path, line: i + 1 });
    }
  }
  return found;
}

/** The files a file brings in from beside it, by their path in the project, as written (an extension may be missing). */
export function importsOf(text, file) {
  const out = [];
  for (const [, source] of text.matchAll(/\bfrom\s+["'](\.[^"']+)["']/g)) {
    const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), source));
    if (!out.includes(resolved)) out.push(resolved);
  }
  return out;
}
