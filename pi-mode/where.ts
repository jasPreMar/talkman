// Where in a file an edit is, as lines, so the page can show which part of what it draws is being changed.
//
// While the model is still typing an edit, the text it means to replace says where: that is known seconds
// before the edit is made. Once the edit is made, the file as it was and as it is say what changed.
// Nothing here knows what the lines hold or what draws them. Lines count from 1, and a range has both ends in it.

export type Range = [from: number, to: number];

/** The line a place in a text is on. */
function lineAt(text: string, index: number): number {
  let line = 1;
  for (let at = text.indexOf("\n"); at >= 0 && at < index; at = text.indexOf("\n", at + 1)) line += 1;
  return line;
}

/**
 * The lines of `text` that each edit's `oldText` is on, in the order of the file. An `oldText` may be only
 * the start of what the model is typing: it counts once it can be in one place only, and not before.
 */
export function found(text: string, edits: readonly { oldText?: unknown }[]): Range[] {
  const ranges: Range[] = [];
  for (const edit of edits) {
    const old = typeof edit?.oldText === "string" ? edit.oldText : "";
    if (!old) continue;
    const at = text.indexOf(old);
    if (at < 0 || text.indexOf(old, at + 1) >= 0) continue;
    // A line break that ends the text belongs to its last line, not to the one after.
    const last = at + old.length - (old.length > 1 && old.endsWith("\n") ? 2 : 1);
    ranges.push([lineAt(text, at), lineAt(text, last)]);
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}

/** The lines of a text, without the empty one after a last line break. */
function linesOf(text: string): string[] {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** Past this many lines by lines to compare, the changed part of a file is given as one range. */
const MOST = 4_000_000;

/**
 * The lines of `after` that are not as they were in `before`, as one range for each place that changed.
 * Where lines were only taken out, it is the line now in their place. `before` is null for a file that was
 * not there.
 */
export function changed(before: string | null, after: string): Range[] {
  if (before === after) return [];
  const now = linesOf(after);
  if (before === null) return now.length ? [[1, now.length]] : [];
  const was = linesOf(before);
  // Only what lies between the lines the two share at the start and at the end is compared.
  let same = 0;
  while (same < was.length && same < now.length && was[same] === now[same]) same += 1;
  let tail = 0;
  while (tail < was.length - same && tail < now.length - same && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1;
  const a = was.slice(same, was.length - tail);
  const b = now.slice(same, now.length - tail);
  /** A place in `after` that changed: lines `from` to `to` counted from 0, or no lines when `to` is before `from`. */
  const places: Range[] = [];
  if (a.length * b.length > MOST || !a.length || !b.length) places.push([same, same + b.length - 1]);
  else {
    // The longest run of lines the two keep in order: whatever of `after` is not in it has changed.
    const kept = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
    for (let i = a.length - 1; i >= 0; i -= 1) for (let j = b.length - 1; j >= 0; j -= 1) kept[i][j] = a[i] === b[j] ? kept[i + 1][j + 1] + 1 : Math.max(kept[i + 1][j], kept[i][j + 1]);
    let i = 0;
    let j = 0;
    let open: Range | null = null;
    while (i < a.length || j < b.length) {
      if (i < a.length && j < b.length && a[i] === b[j]) {
        open = null;
        i += 1;
        j += 1;
        continue;
      }
      if (!open) places.push((open = [same + j, same + j - 1]));
      if (j < b.length && (i >= a.length || kept[i][j + 1] >= kept[i + 1][j])) {
        open[1] = same + j;
        j += 1;
      } else i += 1;
    }
  }
  const last = Math.max(1, now.length);
  return places.map(([from, to]): Range => [Math.min(from + 1, last), Math.min(Math.max(from, to) + 1, last)]);
}

/**
 * The path in a tool call's arguments, or "" while it may still be only part of one. Arguments arrive a
 * piece at a time, and part of a path can be the whole name of another file: so it counts once something
 * follows it, or the call is `whole`.
 */
export function pathOf(args: unknown, whole: boolean): string {
  if (!args || typeof args !== "object") return "";
  const path = (args as { path?: unknown }).path;
  if (typeof path !== "string" || !path) return "";
  const keys = Object.keys(args);
  return whole || keys.indexOf("path") < keys.length - 1 ? path : "";
}
