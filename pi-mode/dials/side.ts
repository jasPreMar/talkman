// The side agent: a second, small pi that adds dials to what a run changed, started after the run is over.
//
// It is pi itself, in its RPC mode, with no session. It is handed the designer's words and the step's files,
// sends one prompt, and is ended when its run settles. To add dials it works on copies of the step's files, in
// a folder of its own laid out as they are around the app, so nothing of the designer's is touched while it works and a new
// request need not stop it: what it made is given back, and whether it is kept is decided by the caller, by
// reading it (dials/bake.ts). Setting an app up is the one time it edits the app's own files. Aborting kills
// it at once. The folder is always removed.
//
// How it is started, from pi's own documentation (docs/cli.md, rpc.md, extensions.md) and tried here:
// - `--no-extensions` turns off every extension pi would find or that its settings name (so the
//   talkman-pi-mode package, which opens the page's channel and the microphone, and its voice), and the
//   built-in ones. An extension given with `-e` still loads: only agent.ts is. test/side.test.mjs shows an
//   extension in pi's extensions folder and one named in its settings both load in a plain pi and not here.
// - The tools are set by agent.ts alone (read and edit), not by `--tools`, so the refusal is all in one
//   place: a tool that is not active is answered by pi as not found, and agent.ts refuses any other call.
// - `--no-skills`, `--no-prompt-templates`, `--no-themes`, `--no-context-files`, `--no-mcp` and
//   `--no-approve` keep out everything else the app's folder or pi's settings could bring in.
// - `--offline` is what the parent pi has already done: nothing is fetched at start, so it starts sooner.
// - pi's settings folder, its models and keys come from the parent's environment (PI_CODING_AGENT_DIR among
//   them), so in tests the child talks to the same stand-in the parent does.
// - The rules replace pi's whole prompt in agent.ts (`systemPrompt` from `before_agent_start`).
// - The run is over at `agent_settled`. Closing stdin then ends pi in order; it is killed if it lingers.
// - pi is started in a process group of its own, so killing the group leaves nothing of it running.
// - A child must never go on after its parent is gone. Plain pi ends by itself when its pipes close, but
//   that is not counted on: the group is killed and the folder removed when this process exits or is
//   signalled, and agent.ts removes the folder and ends the child at once if it sees its parent gone (the
//   one case no handler here can cover is SIGKILL).
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { Change } from "../steps.ts";
import type { Handed } from "./agent.ts";
import { importLine } from "./setup.ts";

/**
 * What a side agent is asked. `files` are the files it may add dials to, each as it was before the request and
 * as it is now; one the request did not change has the same text for both. `from` is where the file imports
 * Talkman's useDialKit from, given to the model as the line to write. `earlier` is each file that had
 * dials up before, with them in, for the agent to carry over. `about` is what the designer said of the dials
 * themselves. With `site`, the files are a website's stylesheet and dials, and the site's rules are used.
 */
export type Asked = { cwd: string; words: string; files: { path: string; before: string | null; after: string; from?: string }[]; earlier?: { path: string; text: string }[]; about?: string; root?: string; site?: boolean; provider?: string; model?: string };
/**
 * What happened. `started` is whether pi answered the prompt; `exit` its exit code, null when it was ended by
 * a signal or never ran. `timedOut` is whether it was ended for taking too long. `edits` counts the edits it
 * made, and `texts` is each copy as it was left, by the path it was given (empty when setting an app up).
 * `why` is why Talkman could not start it (its folder could not be made); `refused` what pi's own process said
 * when it refused the prompt. `tried` is each tool call it made, in order and no more than `TRIED`: the file
 * named as it is from the app, and for a call that failed or was refused, the error pi or the child's own
 * extension gave. `repairs` is how many times it was asked to put its work right, and `complaints` what it
 * was sent each time. What the model said is never kept.
 */
export type Made = { edits: number; exit: number | null; timedOut: boolean; started: boolean; texts: Map<string, string | null>; tried: Tried[]; repairs: number; complaints: string[]; why?: string; refused?: string };
export type Tried = { tool: string; path?: string; ok: boolean; why?: string };
/**
 * Looks at the copies each time the child settles, with the calls of the run just over: null when the work
 * is done, or a complaint to send the child as its next prompt.
 */
export type Judge = (texts: Map<string, string | null>, tried: Tried[]) => string | null;
/** The most tool calls noted. */
export const TRIED = 40;
/** The most times the child is asked to put its work right: three runs in all. */
export const REPAIRS = 2;

/** The extension the child loads, and nothing else. */
const AGENT = join(dirname(fileURLToPath(import.meta.url)), "agent.ts");
/** The longest a side agent may take before it is ended, in ms. TALKMAN_DIALS_LONGEST may say otherwise. */
export function longest(): number {
  return Number(process.env.TALKMAN_DIALS_LONGEST) || 180_000;
}
/** How long pi is given to end in order once it is done. */
const ENDING = 3_000;

/** A step's changes as the side agent is given them: only the files that are there after it. */
export function filesOf(changes: Change[]): Asked["files"] {
  return changes.filter((change) => change.after !== null).map((change) => ({ path: change.path, before: change.before, after: change.after as string }));
}

const fenced = (text: string) => {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}\n${text}${text.endsWith("\n") ? "" : "\n"}${fence}`;
};

/** What the child is asked: the designer's words and each file before and after, or Talkman's file to render. */
export function askOf(asked: Asked): string {
  const name = (path: string) => relative(asked.cwd, resolve(asked.cwd, path));
  if (asked.root) {
    const root = resolve(asked.cwd, asked.root);
    const own = asked.files.find((file) => resolve(asked.cwd, file.path) === root);
    let text = own?.after;
    if (text === undefined) {
      try {
        text = readFileSync(root, "utf8");
      } catch {
        text = "";
      }
    }
    return `Talkman's file is ${name(root)}:\n\n${fenced(text)}\n\nRender it from the app's root.`;
  }
  const changed = asked.files.filter((file) => file.before !== file.after);
  const kept = asked.files.filter((file) => file.before === file.after);
  const line = (file: Asked["files"][number]) => (file.from ? [`Import line for this file: ${importLine(file.from)}`] : []);
  const files = changed.map((file) => [`File: ${name(file.path)}`, ...line(file), file.before === null ? "Before: the file did not exist." : `Before:\n${fenced(file.before)}`, `After:\n${fenced(file.after)}`].join("\n\n"));
  const parts = [`The designer asked: ${asked.words}`];
  parts.push(changed.length ? `The change made for it touched these files:\n\n${files.join("\n\n")}` : "No file was changed for it.");
  if (kept.length) parts.push(`${changed.length ? "These files were not changed by it" : "The files as they are"}:\n\n${kept.map((file) => [`File: ${name(file.path)}`, ...line(file), fenced(file.after)].join("\n\n")).join("\n\n")}`);
  if (asked.earlier?.length) parts.push(`Dials the designer already has, from earlier requests. Each file is shown as it was with those dials in it:\n\n${asked.earlier.map((file) => `File: ${name(file.path)}\n\n${fenced(file.text)}`).join("\n\n")}`);
  if (asked.about) parts.push(`About the dials themselves, the designer said: ${asked.about}`);
  return parts.join("\n\n");
}

/** The arguments pi is started with. */
function argsOf(asked: Asked): string[] {
  const model = [...(asked.provider ? ["--provider", asked.provider] : []), ...(asked.model ? ["--model", asked.model] : [])];
  return ["--mode", "rpc", "--no-session", "--no-extensions", "-e", AGENT, "--no-skills", "--no-prompt-templates", "--no-themes", "--no-context-files", "--no-mcp", "--no-approve", "--offline", ...model];
}

/** The process groups of the children still running, with their folders: killed and removed if this process ends first. */
const running = new Map<number, string>();
const killGroup = (pid: number) => {
  try {
    process.kill(-pid, "SIGKILL");
  } catch {
    // Already gone.
  }
};
const SIGNALS = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
const onExit = () => {
  for (const [pid, dir] of running) {
    killGroup(pid);
    remove(dir);
  }
};
/**
 * On a signal the children go first. If nothing else listens for it, the signal is then given again with
 * these handlers gone, so this process ends as it would have; otherwise what else listens decides.
 */
const onSignal = (signal: NodeJS.Signals) => {
  onExit();
  if (process.listenerCount(signal) > 1) return;
  unwatch();
  process.kill(process.pid, signal);
};
function watch(pid: number, dir: string) {
  if (!running.size) {
    process.on("exit", onExit);
    for (const signal of SIGNALS) process.on(signal, onSignal);
  }
  running.set(pid, dir);
}
function unwatch(pid?: number) {
  if (pid !== undefined) running.delete(pid);
  if (pid !== undefined && running.size) return;
  process.off("exit", onExit);
  for (const signal of SIGNALS) process.off(signal, onSignal);
}

/** The deepest folder that holds both `a` and `b`. */
function common(a: string, b: string): string {
  const one = a.split(sep);
  const two = b.split(sep);
  let n = 0;
  while (n < one.length && n < two.length && one[n] === two[n]) n += 1;
  return one.slice(0, n).join(sep) || sep;
}

const textOf = (path: string) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return null;
  }
};

const remove = (dir: string) => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Left for the next pi to find: see sweep.
  }
};

/** The start of the name of a side agent's folder: the pid of the pi that made it is after it. */
const FOLDER = "talkman-dials-";

/**
 * Removes the folders of side agents whose pi is gone. A pi killed outright cannot remove its own, and its
 * child may end, when its pipes close, before it has loaded what would have removed it.
 */
export function sweep(): void {
  try {
    for (const name of readdirSync(tmpdir())) {
      const pid = Number(new RegExp(`^${FOLDER}(\\d+)-`).exec(name)?.[1]);
      if (!pid || pid === process.pid) continue;
      try {
        process.kill(pid, 0);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ESRCH") remove(join(tmpdir(), name));
      }
    }
  } catch {
    // No temp folder to read: nothing to sweep.
  }
}

/** The words of a failed tool's result: what pi or the child's extension said. */
function errorOf(result: unknown): string {
  if (typeof result === "string") return result;
  const content = (result as { content?: unknown })?.content;
  const words = Array.isArray(content) ? content.map((part) => (typeof part?.text === "string" ? part.text : "")).join("\n").trim() : "";
  return words || "no reason given";
}

/**
 * Resolves with what happened when the child has ended. Adding dials, the child edits copies of the files,
 * which are given back. The copies are in a folder of its own, laid out as the files are around the app's
 * folder, so each is named to it as it is named from the app, beside the app's folder or in it. Setting an
 * app up (`root`), it edits the app's files. With a `judge`, the child is kept when it settles and judged;
 * a complaint is its next prompt, up to `REPAIRS` times, all within the one time limit. It never throws and
 * never rejects.
 */
export function makeDials(asked: Asked, signal: AbortSignal, judge?: Judge): Promise<Made> {
  const made: Made = { edits: 0, exit: null, timedOut: false, started: false, texts: new Map(), tried: [], repairs: 0, complaints: [] };
  if (signal.aborted) return Promise.resolve(made);
  const copy = !asked.root;
  const cwd = resolve(asked.cwd);
  const files = asked.files;
  /** The folder the copies are laid out from: the app's, or the one that holds it and every file. */
  const top = copy ? files.reduce((at, file) => common(at, dirname(resolve(cwd, file.path))), cwd) : cwd;
  let dir: string;
  try {
    dir = mkdtempSync(join(tmpdir(), `${FOLDER}${process.pid}-`));
  } catch (error) {
    return Promise.resolve({ ...made, why: `the folder for its copies could not be made (${(error as Error).message})` });
  }
  const tree = join(dir, "tree");
  const work = copy ? join(tree, relative(top, cwd)) : cwd;
  /** Where the child works on a file. */
  const at = (path: string) => (copy ? join(tree, relative(top, resolve(cwd, path))) : resolve(cwd, path));
  /** A path the child named, as it is named from the app. */
  const named = (path: string) => {
    const full = resolve(work, path);
    const inTree = relative(tree, full);
    return relative(cwd, copy && !inTree.startsWith("..") && !isAbsolute(inTree) ? join(top, inTree) : full) || ".";
  };
  try {
    mkdirSync(work, { recursive: true });
    for (const file of copy ? files : []) {
      mkdirSync(dirname(at(file.path)), { recursive: true });
      writeFileSync(at(file.path), file.after);
    }
    const handed: Handed = { parent: process.pid, cwd: work, allowed: files.map((file) => at(file.path)), ...(asked.root ? { root: resolve(cwd, asked.root) } : {}), ...(copy ? { scratch: dir, tree, app: top } : {}), ...(asked.site ? { site: true } : {}) };
    writeFileSync(join(dir, "ask.json"), JSON.stringify(handed));
  } catch (error) {
    remove(dir);
    return Promise.resolve({ ...made, why: `the folder for its copies could not be made (${(error as Error).message})` });
  }
  // Named to the child from where it works, as they are named from the app.
  const ask = askOf(copy ? { ...asked, cwd: work, files: files.map((file) => ({ ...file, path: at(file.path) })), earlier: asked.earlier?.map((file) => ({ ...file, path: at(file.path) })) } : asked);

  return new Promise<Made>((done) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(process.env.PI_BIN ?? "pi", argsOf(asked), { cwd: work, env: { ...process.env, TALKMAN_DIALS_ASK: join(dir, "ask.json") }, detached: true, stdio: ["pipe", "pipe", "ignore"] });
    } catch {
      remove(dir);
      return done(made);
    }
    const stdin = child.stdin!;
    const stdout = child.stdout!;
    let over = false;
    /** Each copy as it is now, by the path it was given. */
    const texts = () => new Map(copy ? files.map((file) => [file.path, textOf(at(file.path))] as const) : []);
    if (child.pid) watch(child.pid, dir);
    const kill = () => {
      if (child.pid) killGroup(child.pid);
    };
    const finish = () => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      clearTimeout(ending);
      clearTimeout(closing);
      signal.removeEventListener("abort", onAbort);
      if (child.pid) {
        // What the child may have left in its group goes with it.
        killGroup(child.pid);
        unwatch(child.pid);
      }
      made.texts = texts();
      remove(dir);
      done(made);
    };
    // Done: pi is asked to end in order, and killed if it does not.
    let ending: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      if (ending || over) return;
      stdin.end();
      ending = setTimeout(kill, ENDING);
    };
    const onAbort = () => kill();
    const timer = setTimeout(() => {
      made.timedOut = true;
      kill();
    }, longest());
    signal.addEventListener("abort", onAbort);
    // Its end is read once its output is: what it said last is in. Whatever still holds its output is ended.
    let closing: ReturnType<typeof setTimeout> | undefined;
    child.on("exit", (code) => {
      made.exit = code;
      kill();
      closing = setTimeout(finish, 1_000);
    });
    child.on("close", finish);
    child.on("error", finish);
    stdin.on("error", () => {});

    /** The calls under way, by their id, and the calls of the run under way, for the judge. */
    const calls = new Map<string, Tried>();
    let run: Tried[] = [];
    /** The child has settled: it is judged, and either asked to put its work right or ended. */
    const settled = () => {
      if (over || ending || !judge || !made.started || made.repairs >= REPAIRS || made.timedOut || signal.aborted) return end();
      let complaint: string | null;
      try {
        complaint = judge(texts(), run);
      } catch {
        complaint = null;
      }
      if (!complaint) return end();
      made.repairs += 1;
      made.complaints.push(complaint);
      run = [];
      stdin.write(`${JSON.stringify({ id: "repair", type: "prompt", message: complaint })}\n`);
    };
    let buffer = "";
    stdout.setEncoding("utf8");
    stdout.on("data", (data: string) => {
      buffer += data;
      let at;
      while ((at = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, at).replace(/\r$/, "");
        buffer = buffer.slice(at + 1);
        if (!line.trim()) continue;
        let record: { type?: string; id?: string; success?: boolean; error?: unknown; data?: { disposition?: string }; toolName?: string; toolCallId?: string; args?: { path?: unknown }; isError?: boolean; result?: unknown };
        try {
          record = JSON.parse(line);
        } catch {
          continue;
        }
        if (record.type === "tool_execution_start") {
          const call: Tried = { tool: String(record.toolName), ...(typeof record.args?.path === "string" ? { path: named(record.args.path) } : {}), ok: true };
          if (made.tried.length < TRIED) made.tried.push(call);
          run.push(call);
          calls.set(String(record.toolCallId), call);
        } else if (record.type === "tool_execution_end") {
          const call = calls.get(String(record.toolCallId));
          calls.delete(String(record.toolCallId));
          if (call && record.isError) Object.assign(call, { ok: false, why: errorOf(record.result) });
          if (record.toolName === "edit" && !record.isError) made.edits += 1;
        } else if (record.type === "agent_settled") settled();
        else if (record.type === "response" && record.id === "dials") {
          // Taken: pi has the prompt. Refused: pi's own reason, from its process, not from a model.
          if (record.success) made.started = true;
          else made.refused = typeof record.error === "string" && record.error ? record.error : "no reason given";
          if (!record.success || record.data?.disposition === "handled") end();
        } else if (record.type === "response" && record.id === "repair" && (!record.success || record.data?.disposition === "handled")) end();
      }
    });
    stdin.write(`${JSON.stringify({ id: "dials", type: "prompt", message: ask })}\n`);
  });
}
