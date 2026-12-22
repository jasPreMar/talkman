// The words: what is said when a run ends, when a change is taken back or put forward, and what the model
// is told about that. All of it is worked out from files, never from what the model said.
import { isAbsolute, relative } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Move, Moved, Step } from "./steps.ts";

/** A file as it is said: from the project's folder when it is inside it. */
function named(path: string, cwd: string) {
  const inside = relative(cwd, path);
  return !inside || inside.startsWith("..") || isAbsolute(inside) ? path : inside;
}

/** "a", "a and b", "a, b and c", "a, b, c and 2 more". */
function listed(paths: string[], cwd: string) {
  const names = paths.map((path) => named(path, cwd));
  const shown = names.slice(0, 3);
  const more = names.length - shown.length;
  if (more > 0) return `${shown.join(", ")} and ${more} more`;
  if (shown.length < 2) return shown.join("");
  return `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
}

/**
 * The line when a run ends: which files changed, or that nothing did, and any edit that could not be made.
 * `failed` holds the file of each edit whose last try failed, and "" for one that never had a file.
 */
export function ended(run: { step: Step | null; failed: string[]; aborted: boolean; cwd: string }): string {
  const changes = run.step?.changes ?? [];
  const made = changes.filter((change) => change.before === null).map((change) => change.path);
  const removed = changes.filter((change) => change.after === null).map((change) => change.path);
  const changed = changes.filter((change) => change.before !== null && change.after !== null).map((change) => change.path);
  const said: string[] = [];
  if (run.aborted) said.push("Stopped.");
  if (changed.length) said.push(`Changed ${listed(changed, run.cwd)}.`);
  if (made.length) said.push(`Made ${listed(made, run.cwd)}.`);
  if (removed.length) said.push(`Removed ${listed(removed, run.cwd)}.`);
  if (!changes.length) said.push("Nothing changed.");
  // A failed edit with no file to its name (it was refused before it ran) is still said.
  const failed = [...new Set(run.failed)].filter(Boolean);
  if (failed.length === 1) said.push(`An edit to ${listed(failed, run.cwd)} could not be made.`);
  else if (failed.length > 1) said.push(`Edits to ${listed(failed, run.cwd)} could not be made.`);
  else if (run.failed.length) said.push("An edit could not be made.");
  return said.join(" ");
}

/** A dial's name as DialKit shows it: its key, a space before each capital, the first letter capital. */
const label = (path: string) => (path.split(".").at(-1) ?? path).replace(/([A-Z])/g, " $1").replace(/^./, (first) => first.toUpperCase()).trim();
const shownValue = (value: unknown) => (typeof value === "boolean" ? (value ? "on" : "off") : typeof value === "object" && value !== null ? JSON.stringify(value) : String(value));

/** The line for a dial move, from its values only: each dial that changed, from and to. */
export function dialled(move: Move): string {
  const said: string[] = [];
  for (const [id, values] of Object.entries(move.to)) {
    for (const [path, value] of Object.entries(values ?? {})) {
      const was = move.from[id]?.[path];
      if (!isDeepStrictEqual(was, value)) said.push(`${label(path)} ${shownValue(was)} → ${shownValue(value)}`);
    }
  }
  return said.join(", ");
}

/** The line for an undo, a redo or a reset. */
export function went(kind: "undo" | "redo" | "reset", moved: Moved | null, cwd: string): string {
  if (!moved) return `Nothing to ${kind}.`;
  if (moved.dial) return `${kind === "undo" ? "Took back" : kind === "redo" ? "Put back" : "Put the dials back as they were at the start"}: ${dialled(moved.dial)}`;
  const left = moved.left.length ? `Left ${listed(moved.left, cwd)} alone: ${moved.left.length > 1 ? "they were" : "it was"} changed since.` : "";
  if (!moved.moved) return `Nothing was ${kind === "undo" ? "taken back" : kind === "redo" ? "put back" : "reset"}. ${left}`;
  const did = kind === "undo" ? "Took back the last change" : kind === "redo" ? "Put the change back" : "Put everything back as it was at the start";
  return `${did}: ${listed(moved.restored, cwd)}.${left ? ` ${left}` : ""}`;
}

/** The line when another version is selected: the files it moved, and any left alone. */
export function selected(name: string, moved: Moved, cwd: string): string {
  const left = moved.left.length ? ` Left ${listed(moved.left, cwd)} alone: ${moved.left.length > 1 ? "they were" : "it was"} changed since.` : "";
  return `Went to ${name}${moved.restored.length ? `: ${listed(moved.restored, cwd)}` : ""}.${left}`;
}

/**
 * The line when a pi starts and finds a change that one before it was drawing when it was stopped: the files
 * put back to what they held before it, and the ones left alone because they were changed since. "" when
 * there was none.
 */
export function recovered(found: { back: string[]; left: string[] }, cwd: string): string {
  if (!found.back.length && !found.left.length) return "";
  const what = "a change pi was stopped in the middle of";
  const left = found.left.length ? `Left ${listed(found.left, cwd)} alone: ${found.left.length > 1 ? "they were" : "it was"} changed since.` : "";
  if (!found.back.length) return `Nothing was taken back of ${what}. ${left}`;
  return `Took back ${what}: ${listed(found.back, cwd)}.${left ? ` ${left}` : ""}`;
}

/** What the model is told at its next turn, so it is at the same point as the designer. */
export function note(kind: "undo" | "redo" | "reset" | "select", moved: Moved, cwd: string): string {
  const files = moved.restored.map((path) => named(path, cwd)).join(", ");
  const left = moved.left.length ? ` ${moved.left.map((path) => named(path, cwd)).join(", ")} was left as it is, because something else changed it since.` : "";
  if (kind === "select") return `The designer went to another version of the design. These files are as that version has them: ${files}.${left} Read a file again before you edit it.`;
  const what =
    kind === "undo"
      ? `The designer took back your last change. These files are as they were before it: ${files}.${left} Do not make that change again unless they ask.`
      : kind === "reset"
        ? `The designer took back every change you made. These files are as they were at the start: ${files}.${left} Do not make those changes again unless they ask.`
        : `The designer put back the change they had taken back. These files hold it again: ${files}.${left}`;
  return `${what} Read a file again before you edit it.`;
}
