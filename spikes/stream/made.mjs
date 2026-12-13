// What a recorded tool call leaves in its file, worked out again from the call: so that a recording need
// keep only the calls, and a short mark of each file as the tool left it.
//
// The three calls a recording can hold: pi's own write, pi's own edit (each place named by its old text),
// and the mode's edit by line (each place named by two line numbers, ../../pi-mode/lines.ts).
import { createHash } from "node:crypto";
import { apply } from "../../pi-mode/lines.ts";

/** Whether an edit names its place by line numbers. */
const byLine = (edit) => !!edit && typeof edit === "object" && !("oldText" in edit) && ("from" in edit || "to" in edit);

/**
 * The text the tool leaves, reading the file as `truth` (null: there is no such file). Throws when the call
 * cannot be made again: pi's edit also finds an old text that differs a little from the file, and that is
 * not done here, so such a call is left out of a recording.
 */
export function made(call, truth) {
  if (call.name === "write") return call.arguments.content;
  const edits = call.arguments.edits;
  const text = truth ?? "";
  if (edits.some(byLine)) return apply(text, edits);
  const places = edits.map(({ oldText, newText }) => {
    const at = oldText ? text.indexOf(oldText) : -1;
    if (at < 0) throw new Error("an old text is not in the file");
    if (text.indexOf(oldText, at + 1) >= 0) throw new Error("an old text is in the file more than once");
    return { from: at, to: at + oldText.length, newText };
  });
  // Every edit is placed in the file as it was before the call, as pi places them.
  places.sort((a, b) => a.from - b.from);
  let out = "";
  let from = 0;
  for (const place of places) {
    if (place.from < from) throw new Error("two edits overlap");
    out += text.slice(from, place.from) + place.newText;
    from = place.to;
  }
  return out + text.slice(from);
}

/** A short mark of a text: two texts with the same mark are the same text. Null for a file that is not there. */
export function mark(text) {
  return text === null ? null : createHash("sha256").update(text).digest("hex").slice(0, 16);
}
