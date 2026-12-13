// What the model is shown of a file after an edit to it.
//
// pi's edit tool answers only that a block was replaced. The model then never sees the file after its own
// changes, and to make the next one it must type the exact text now there. Unsure of it after a few edits, it
// reads the file again first: a whole reply spent looking before the one that edits. Shown the file each time,
// it has nothing to look for.

/** A file of more lines than this is not shown whole. */
export const LONG = 300;
/** Of a long file, how many lines either side of the change are shown. */
export const AROUND = 40;
/** More text than this is not shown at all: a file of few lines can still be very large. */
const MOST = 60_000;

/** The lines of a text, without the empty one after a last line break. */
function linesOf(text: string): string[] {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/**
 * What to add to what pi says of an edit, or "" for nothing. `after` is the file as it is now. `before` is
 * the file as it was, when the edit was made: it says where the change is. Without it the edit was not made,
 * and only a file short enough to show whole is shown. `show` is how the text is set out: when edits are
 * made by line it puts each line's number in front, counting from `first`.
 */
export function shown(before: string | null, after: string, show: (text: string, first: number) => string = (text) => text): string {
  const now = linesOf(after);
  if (now.length <= LONG) {
    if (after.length > MOST) return "";
    return `${before === null ? "The file, which was not changed, is:" : "The file is now:"}\n\n${show(after, 1)}`;
  }
  if (before === null) return "";
  const was = linesOf(before);
  // The change lies between the lines the two share at the start and the lines they share at the end.
  let same = 0;
  while (same < was.length && same < now.length && was[same] === now[same]) same += 1;
  let tail = 0;
  while (tail < was.length - same && tail < now.length - same && was[was.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1;
  const first = same + 1;
  const last = Math.max(first, now.length - tail);
  const from = Math.max(1, first - AROUND);
  // Changes far apart would bring nearly the whole file back, so the part shown is never more than a long file's worth.
  const to = Math.min(now.length, last + AROUND, from + LONG - 1);
  const part = now.slice(from - 1, to).join("\n");
  if (part.length > MOST) return "";
  return `Lines ${from} to ${to} of ${now.length} are now:\n\n${show(part, from)}`;
}
