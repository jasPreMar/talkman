// The edit by line (../lines.ts), as far as writing early needs to know it: an edit that names its place
// by two line numbers, `{ from, to, text }`, and not by the old text.
import { apply, type LineEdit } from "../lines.ts";

/** The lines of a text, without the empty one after a last line break. */
function linesOf(text: string): string[] {
  const lines = text.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** Whether an edit, whole or still arriving, names its place by line numbers. */
export const byLine = (edit: unknown): boolean => !!edit && typeof edit === "object" && !("oldText" in edit) && !("newText" in edit) && ("from" in edit || "to" in edit || "text" in edit);

/** Whether two line edits cannot both be made: they overlap, or put text in at the same place. */
export function clash(x: { from: number; to: number }, y: { from: number; to: number }): boolean {
  const [lower, higher] = x.from < y.from || (x.from === y.from && x.to <= y.to) ? [x, y] : [y, x];
  return lower.to >= higher.from || lower.from === higher.from;
}

/** How many lines the edits add to the text (fewer than none when they take lines out). They must be ones that can be made. */
export function added(text: string, edits: LineEdit[]): number {
  if (!edits.length) return 0;
  // With a line break at its end, the lines of a text are counted the same before and after.
  const ended = text === "" || text.endsWith("\n") ? text : `${text}\n`;
  return linesOf(apply(ended, edits)).length - linesOf(ended).length;
}

/**
 * Where lines `from` to `to` of `text` are, as a span of characters that leaves the last line's break
 * outside, and what must stand before text put there (`lead`). With `to` one less than `from` the span is
 * the empty one at the end of the line before. Null: text goes in at the very top, which has no line before
 * it. Undefined: the lines are not in the text.
 */
export function spanOfLines(text: string, from: number, to: number): { a: number; b: number; lead: string } | null | undefined {
  const lines = linesOf(text);
  if (!Number.isInteger(from) || !Number.isInteger(to) || to < from - 1 || from < 1 || from > lines.length + 1 || to > lines.length) return undefined;
  const starts = [0];
  for (const line of lines) starts.push(starts.at(-1)! + line.length + 1);
  if (to >= from) return { a: starts[from - 1], b: starts[to - 1] + lines[to - 1].length, lead: "" };
  if (from === 1) return null;
  const at = starts[from - 2] + lines[from - 2].length;
  return { a: at, b: at, lead: "\n" };
}
