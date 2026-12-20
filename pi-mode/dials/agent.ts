// The side agent's own extension: the only one the child pi loads (see side.ts).
//
// It gives the child its rules in place of pi's whole prompt, lets it edit only the files it was allowed,
// refuses every other tool, and ends the run when its edits are made, as the mode does. What it was asked
// comes from side.ts in a file named by TALKMAN_DIALS_ASK. It ends itself at once if its parent is gone, so
// nothing is edited with no one there to check it, and takes the folder of copies it worked in with it.
import { createEditToolDefinition, createReadToolDefinition, type ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { existsSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, sep } from "node:path";
import { fileOf } from "../paths.ts";
import { DIAL_RULES, ROOT_RULES, SITE_DIAL_RULES } from "./rules.ts";

/**
 * What side.ts hands over. `allowed` are absolute paths. With `root`, any source file of the app may gain
 * lines, but `root` itself may not be edited. `parent` is the pid of the pi that started this one. `scratch`
 * is the folder side.ts made for the copies, removed here if the parent is gone and cannot remove it. The
 * copies are laid out in `tree` as the files are in `app`, where a file that was not copied is read from.
 * With `site`, the files are a website's stylesheet and dials, and the rules are the site's.
 */
export type Handed = { parent?: number; cwd: string; allowed: string[]; root?: string; scratch?: string; tree?: string; app?: string; site?: boolean };

/** The files setting up may add lines to. */
const SOURCE = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs"]);

/**
 * The one true path of a file, with links followed and, on a disk that ignores case, the case as stored, so
 * two ways of naming one file compare equal. A file not there yet is its folder's true path and its name.
 */
export function truePath(path: string): string {
  try {
    return realpathSync.native(path);
  } catch {
    const up = dirname(path);
    return up === path ? path : join(truePath(up), basename(path));
  }
}

/** The tools the child may use. Setting up also needs to find the app's root. */
export const TOOLS = ["read", "edit"];
export const ROOT_TOOLS = ["read", "edit", "find", "grep", "ls"];

type Edit = { oldText?: unknown; newText?: unknown };

/** Whether `made` is `was` with only text put in: every character of `was` is still there, in order. */
export function onlyAdds(was: string, made: string): boolean {
  let at = 0;
  for (const char of made) if (at < was.length && char === was[at]) at += 1;
  return at === was.length;
}

/** Why an edit of `file` is refused, or null when it may be made. */
export function refusal(handed: Handed, file: string, edits: Edit[]): string | null {
  const real = truePath(file);
  const named = relative(handed.cwd, file);
  if (!handed.root) return handed.allowed.some((path) => truePath(path) === real) ? null : `Refused: ${named} was not changed by this request. Only the files you were shown may be edited.`;
  if (real === truePath(handed.root)) return "Refused: Talkman's file is not to be edited. Add its import and its element to the app's root.";
  const inside = relative(truePath(handed.cwd), real);
  const outside = !inside || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside);
  if (outside || inside.split(sep).some((part) => part === "node_modules" || part.startsWith(".")) || !SOURCE.has(extname(real).toLowerCase())) return `Refused: ${named} is not a source file of the app.`;
  for (const edit of edits) {
    if (typeof edit.oldText !== "string" || typeof edit.newText !== "string") continue;
    if (!onlyAdds(edit.oldText, edit.newText)) return "Refused: this edit takes text away. Every edit may only add: an import and one element.";
  }
  return null;
}

export default function (pi: ExtensionAPI) {
  const named = process.env.TALKMAN_DIALS_ASK;
  if (!named) return;
  const handed = JSON.parse(readFileSync(named, "utf8")) as Handed;
  const tools = handed.root ? ROOT_TOOLS : TOOLS;

  // A parent that is gone (killed outright, so it could not end this one) leaves no one to check the edits:
  // this pi ends at once, without its usual orderly end, which would let the run finish.
  const first = process.ppid;
  const orphaned = () => {
    if (process.ppid !== first) return true;
    if (!handed.parent) return false;
    try {
      process.kill(handed.parent, 0);
      return false;
    } catch {
      return true;
    }
  };
  const endIfOrphaned = () => {
    if (!orphaned()) return;
    if (handed.scratch) rmSync(handed.scratch, { recursive: true, force: true });
    process.kill(process.pid, "SIGKILL");
  };
  setInterval(endIfOrphaned, 100).unref();

  // The tools are set here and nowhere else. One that is not active is answered by pi as not found.
  pi.on("session_start", async () => pi.setActiveTools(tools));

  // The rules are the whole prompt: nothing of pi's own, which is written for a coding assistant that replies.
  pi.on("before_agent_start", async () => {
    pi.setActiveTools(tools);
    return { systemPrompt: handed.root ? ROOT_RULES : handed.site ? SITE_DIAL_RULES : DIAL_RULES };
  });

  pi.on("tool_call", async (event) => {
    endIfOrphaned();
    if (!tools.includes(event.toolName)) return { block: true, reason: `Refused: the ${event.toolName} tool is not to be used here. Only ${tools.join(", ")}.` };
    if (event.toolName !== "edit") return undefined;
    const input = event.input as { path?: unknown; edits?: unknown } & Edit;
    if (typeof input.path !== "string" || !input.path) return { block: true, reason: "Refused: the edit names no file." };
    const edits = Array.isArray(input.edits) ? (input.edits as Edit[]) : [input];
    const why = refusal(handed, fileOf(input.path, handed.cwd), edits);
    return why ? { block: true, reason: why } : undefined;
  });

  // pi's own read, except that working on copies, a file that was not copied is read from the app's folder:
  // the child may read any file of the app to understand the code, and edit only its copies.
  const reading = createReadToolDefinition(handed.cwd);
  if (handed.app && handed.tree) {
    const { app, tree } = handed;
    pi.registerTool({
      ...reading,
      async execute(id, input, signal, onUpdate, ctx) {
        const given = input as { path?: unknown };
        if (typeof given.path === "string" && given.path) {
          const file = fileOf(given.path, handed.cwd);
          const inside = relative(tree, file);
          if (!existsSync(file) && inside && !inside.startsWith("..") && !isAbsolute(inside)) given.path = join(app, inside);
        }
        return reading.execute(id, given as never, signal, onUpdate, ctx);
      },
    } as never);
  }

  // pi's own edit, except that the run is over once it is made: the model is not asked again for words.
  // pi ends a run only when every call of a reply says so, so a reply that also reads, or an edit that failed, carries on.
  const own = createEditToolDefinition(handed.cwd);
  pi.registerTool({
    ...own,
    async execute(id, input, signal, onUpdate, ctx) {
      endIfOrphaned();
      const result = await own.execute(id, input as never, signal, onUpdate, ctx);
      if ((result as { isError?: boolean }).isError) return result;
      return { ...result, terminate: true };
    },
  } as never);
}
