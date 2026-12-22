// The pattern agent's own extension: the only one its child pi loads (see side.ts).
//
// It gives the child its rules in place of pi's whole prompt, and holds it to the copy of the book it was
// given: it reads nothing outside that folder and writes only pages. What it may touch comes in a file named
// by TALKMAN_PATTERNS_ASK.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readFileSync } from "node:fs";
import { isAbsolute, relative, sep } from "node:path";
import { endWithParent } from "../orphan.ts";
import { fileOf, truePath } from "../paths.ts";
import { NAME } from "./book.ts";
import { PATTERN_RULES } from "./rules.ts";

/** What side.ts hands over: the pid of the pi that started this one, the folder it works in, and the one to remove if that pi is gone. */
export type Handed = { parent: number; book: string; scratch: string };

export const TOOLS = ["read", "ls", "grep", "find", "edit", "write"];
const WRITES = new Set(["edit", "write"]);

/** Why a call is refused, or null when it may be made. A call with no path is of the folder it works in. */
export function refusal(book: string, tool: string, path: unknown): string | null {
  if (!TOOLS.includes(tool)) return `Refused: the ${tool} tool is not to be used here. Only ${TOOLS.join(", ")}.`;
  if (path === undefined && !WRITES.has(tool)) return null;
  if (typeof path !== "string") return "Refused: the call names no file.";
  const inside = relative(truePath(book), truePath(fileOf(path, book)));
  if (inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) return "Refused: only the book can be read here.";
  if (!WRITES.has(tool)) return null;
  const [folder, file, ...deeper] = inside.split(sep);
  const page = folder === "patterns" && !deeper.length && file?.endsWith(".md") && NAME.test(file.slice(0, -3));
  return page ? null : "Refused: only pages can be written: patterns/<name>.md, the name lowercase words joined by hyphens.";
}

export default function (pi: ExtensionAPI) {
  const named = process.env.TALKMAN_PATTERNS_ASK;
  if (!named) return;
  const handed = JSON.parse(readFileSync(named, "utf8")) as Handed;
  const endIfOrphaned = endWithParent(handed.parent, handed.scratch);
  pi.on("session_start", async () => pi.setActiveTools(TOOLS));
  pi.on("before_agent_start", async () => {
    pi.setActiveTools(TOOLS);
    return { systemPrompt: PATTERN_RULES };
  });
  pi.on("tool_call", async (event) => {
    endIfOrphaned();
    const why = refusal(handed.book, event.toolName, (event.input as { path?: unknown }).path);
    return why ? { block: true, reason: why } : undefined;
  });
}
