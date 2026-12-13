// Editing by line: the model is shown a file with each line's number in front of it, and says which lines
// to replace. It types none of the code that is already there.
//
// pi's own edit tool finds its place by exact text, so every edit begins with the old code typed back:
// a quarter to a third of what an edit types. Named by number, the place costs a few tokens.
//
// Nothing here reads or writes a file, or knows what the lines hold. Lines count from 1.
import type { Range } from "./where.ts";

/** What stands between a line's number and the line. It is not a character code is written with. */
export const MARK = "│";

/** One edit: put `text` in place of lines `from` to `to`. With `to` one less than `from`, nothing is taken out. */
export type LineEdit = { from: number; to: number; text: string };

/** The lines of a text, without the empty one after a last line break. */
function linesOf(text: string): string[] {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** A text with each line's number in front of it. `first` is the number of its first line. */
export function numbered(text: string, first = 1): string {
  return linesOf(text).map((line, i) => `${first + i}${MARK}${line}`).join("\n");
}

const NUMBER = new RegExp(`^\\d+${MARK}`);

/** The text of an edit as lines. Numbers copied in from what was shown are taken off, when every line has one. */
function textOf(text: string): string[] {
  const lines = linesOf(text);
  return lines.length && lines.every((line) => NUMBER.test(line)) ? lines.map((line) => line.replace(NUMBER, "")) : lines;
}

/**
 * The text with the edits made. Every edit counts lines as the text is before any of them, so they can be
 * given in any order. Throws, having changed nothing, when an edit names lines that are not there or two overlap.
 */
export function apply(text: string, edits: readonly LineEdit[]): string {
  if (!edits.length) throw new Error("No edits were given.");
  const lines = linesOf(text);
  const count = lines.length;
  for (const { from, to } of edits) {
    if (!Number.isInteger(from) || !Number.isInteger(to)) throw new Error("from and to must be whole numbers.");
    if (to < from - 1) throw new Error(`to (${to}) is before from (${from}). To put text in before line ${from} and take nothing out, give to as ${from - 1}.`);
    if (from < 1 || from > count + 1 || to > count) throw new Error(`The file has ${count} lines, so lines ${from} to ${to} are not in it.`);
  }
  // From the end of the file to its start, so that an edit never moves the lines of one still to be made.
  const order = [...edits].sort((a, b) => b.from - a.from || b.to - a.to);
  for (let i = 1; i < order.length; i++) {
    const later = order[i - 1];
    const earlier = order[i];
    // Two that put text in at the same place have no order between them, and one that puts text in where another replaces is inside it.
    if (earlier.to >= later.from || earlier.from === later.from) throw new Error(`The edits at lines ${earlier.from} to ${earlier.to} and ${later.from} to ${later.to} overlap. Make them one edit.`);
  }
  for (const edit of order) lines.splice(edit.from - 1, edit.to - edit.from + 1, ...textOf(edit.text));
  const ended = text === "" || text.endsWith("\n");
  return lines.length ? lines.join("\n") + (ended ? "\n" : "") : "";
}

/**
 * The lines the edits name, in the order of the file, from arguments that may still be arriving: an edit
 * counts once both its numbers are there. Where text only goes in, it is the line it goes in before.
 */
export function rangesOf(edits: readonly { from?: unknown; to?: unknown }[]): Range[] {
  const ranges: Range[] = [];
  for (const edit of edits) {
    if (!edit || typeof edit.from !== "number" || typeof edit.to !== "number") continue;
    ranges.push([edit.from, Math.max(edit.from, edit.to)]);
  }
  return ranges.sort((a, b) => a[0] - b[0]);
}
