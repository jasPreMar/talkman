// The handoff: what DialKit's Copy gives for the version selected, for whoever makes the real code match the
// design. What was asked along the versions that led to it, each file's change from the very first state of
// the session, and the dial values in effect. The files say what changed, never what the model said.
import { isAbsolute, relative } from "node:path";
import type { Trail } from "./versions.ts";

/** A panel of dials in effect: its values, and what was asked in the request it was made for, when known. */
export type InEffect = { id: string; name: string; asked?: string; values: Record<string, unknown> };

export type Given = {
  /** The selected version's name. */
  name: string;
  /** The words asked in each version on the way to it, its own last. */
  trail: Trail[];
  /** What each file held before Talkman first changed it. */
  first: ReadonlyMap<string, string | null>;
  /** What each file holds now, with the dials that are up written in as plain values. */
  now: (path: string) => string | null;
  dials: InEffect[];
  cwd: string;
};

function named(path: string, cwd: string) {
  const inside = relative(cwd, path);
  return !inside || inside.startsWith("..") || isAbsolute(inside) ? path : inside;
}

/** A line diff by longest common run of lines: "-" what went, "+" what came, "  " what stayed, with one line either side of a change. */
export function diff(before: string | null, after: string | null): string {
  const a = before === null ? [] : before.replace(/\n$/, "").split("\n");
  const b = after === null ? [] : after.replace(/\n$/, "").split("\n");
  const keep = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) keep[i][j] = a[i] === b[j] ? keep[i + 1][j + 1] + 1 : Math.max(keep[i + 1][j], keep[i][j + 1]);
  const out: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      out.push(`  ${a[i++]}`);
      j++;
    } else if (i < a.length && (j === b.length || keep[i + 1][j] >= keep[i][j + 1])) out.push(`- ${a[i++]}`);
    else out.push(`+ ${b[j++]}`);
  }
  const near = (k: number) => out.slice(Math.max(0, k - 1), k + 2).some((line) => !line.startsWith("  "));
  return out.filter((_, k) => near(k)).join("\n");
}

const shownValue = (value: unknown) => (typeof value === "string" ? JSON.stringify(value) : typeof value === "object" && value !== null ? JSON.stringify(value) : String(value));

export function handoff(given: Given): string {
  const lines = [`Talkman's handoff for version "${given.name}". Make the real code match the design as it is in this version.`, "", "What was asked, along the versions that led here:"];
  let n = 0;
  for (const [k, part] of given.trail.entries()) {
    if (!part.asked.length) continue;
    lines.push(`  In "${part.name}"${k === given.trail.length - 1 ? " (this version)" : ""}:`);
    for (const asked of part.asked) {
      const said = asked.reset ? `Reset to where "${part.name}" started.` : `"${asked.words}"`;
      lines.push(`    ${++n}. ${said}${asked.back ? " (taken back, and left out)" : ""}`);
    }
  }
  if (!n) lines.push("  Nothing yet.");
  lines.push("", "What changed in the files, from the very first state (before any change in any version) to now:");
  let changed = false;
  for (const [path, before] of given.first) {
    const after = given.now(path);
    if (before === after) continue;
    changed = true;
    lines.push(`  ${named(path, given.cwd)}${before === null ? " (new)" : after === null ? " (removed)" : ""}:`, diff(before, after).replace(/^/gm, "    "));
  }
  if (!changed) lines.push("  No file differs.");
  lines.push("", "Dial values in effect, by panel and the request it was made for (make them the values in the code):");
  if (!given.dials.length) lines.push("  No dials.");
  for (const panel of given.dials) {
    lines.push(`  ${panel.name} (${panel.id})${panel.asked ? `, for "${panel.asked}"` : ""}:`);
    for (const [path, value] of Object.entries(panel.values)) lines.push(`    ${path}: ${shownValue(value)}`);
  }
  return `${lines.join("\n")}\n`;
}
