// A second pi beside the one the designer talks to: started, sent a prompt, judged, and ended. What it is for
// is not known here: the dials' side agent (dials/side.ts) and the pattern agent (memory/side.ts) both run so.
//
// It is pi itself in its RPC mode, with no session and nothing loaded but the one extension named, which sets
// its rules and its tools. Why each argument is given is said at the top of dials/side.ts.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";

/** A record pi writes in its RPC mode, as far as it is read here. */
export type PiRecord = {
  type?: string;
  id?: string;
  success?: boolean;
  error?: unknown;
  data?: { disposition?: string };
  toolName?: string;
  toolCallId?: string;
  args?: { path?: unknown };
  isError?: boolean;
  result?: unknown;
  message?: { role?: string; stopReason?: string; errorMessage?: string };
};

export type Talk = {
  /** What its prompt is known by. */
  name: string;
  /** The one extension the child loads. */
  agent: string;
  cwd: string;
  /** A folder of the child's own, removed when it has ended, however that comes about. */
  dir: string;
  env: Record<string, string>;
  prompt: string;
  provider?: string;
  model?: string;
  /** The longest it may take, in ms, before it is ended. */
  longest: number;
  /** The most times it is asked to put its work right. */
  repairs: number;
  /** Each record it writes. */
  heard?: (record: PiRecord) => void;
  /** Looks at its work each time it settles: null when it is done, or a complaint to send it as its next prompt. */
  judge?: () => string | null;
  /** Called once, when it has ended and before its folder is removed. */
  leaving?: () => void;
};

/**
 * What became of it. `started` is whether pi took the prompt; `exit` its exit code, null when it was ended by
 * a signal or never ran; `refused` what pi's own process said when it refused the prompt.
 */
export type Went = { exit: number | null; timedOut: boolean; started: boolean; repairs: number; complaints: string[]; refused?: string };

/** How long pi is given to end in order once it is done. */
const ENDING = 3_000;

/** The arguments pi is started with. */
function argsOf(talk: Talk): string[] {
  const model = [...(talk.provider ? ["--provider", talk.provider] : []), ...(talk.model ? ["--model", talk.model] : [])];
  return ["--mode", "rpc", "--no-session", "--no-extensions", "-e", talk.agent, "--no-skills", "--no-prompt-templates", "--no-themes", "--no-context-files", "--no-mcp", "--no-approve", "--offline", ...model];
}

export const remove = (dir: string) => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Left for the next pi to find: see sweep in dials/side.ts.
  }
};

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

/**
 * Starts the child, sends it the prompt, and resolves when it has ended. With a `judge` it is kept when it
 * settles and judged; a complaint is its next prompt, up to `repairs` times, all within the one time limit.
 * Aborting kills it at once. It never throws and never rejects.
 */
export function converse(talk: Talk, signal: AbortSignal): Promise<Went> {
  const went: Went = { exit: null, timedOut: false, started: false, repairs: 0, complaints: [] };
  const left = () => {
    try {
      talk.leaving?.();
    } finally {
      remove(talk.dir);
    }
  };
  if (signal.aborted) {
    left();
    return Promise.resolve(went);
  }
  return new Promise<Went>((done) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(process.env.PI_BIN ?? "pi", argsOf(talk), { cwd: talk.cwd, env: { ...process.env, ...talk.env }, detached: true, stdio: ["pipe", "pipe", "ignore"] });
    } catch {
      left();
      return done(went);
    }
    const stdin = child.stdin!;
    const stdout = child.stdout!;
    let over = false;
    if (child.pid) watch(child.pid, talk.dir);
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
      left();
      done(went);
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
      went.timedOut = true;
      kill();
    }, talk.longest);
    signal.addEventListener("abort", onAbort);
    // Its end is read once its output is: what it said last is in. Whatever still holds its output is ended.
    let closing: ReturnType<typeof setTimeout> | undefined;
    child.on("exit", (code) => {
      went.exit = code;
      kill();
      closing = setTimeout(finish, 1_000);
    });
    child.on("close", finish);
    child.on("error", finish);
    stdin.on("error", () => {});

    /** The child has settled: it is judged, and either asked to put its work right or ended. */
    const settled = () => {
      if (over || ending || !talk.judge || !went.started || went.repairs >= talk.repairs || went.timedOut || signal.aborted) return end();
      let complaint: string | null;
      try {
        complaint = talk.judge();
      } catch {
        complaint = null;
      }
      if (!complaint) return end();
      went.repairs += 1;
      went.complaints.push(complaint);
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
        let record: PiRecord;
        try {
          record = JSON.parse(line);
        } catch {
          continue;
        }
        talk.heard?.(record);
        if (record.type === "agent_settled") settled();
        else if (record.type === "response" && record.id === talk.name) {
          // Taken: pi has the prompt. Refused: pi's own reason, from its process, not from a model.
          if (record.success) went.started = true;
          else went.refused = typeof record.error === "string" && record.error ? record.error : "no reason given";
          if (!record.success || record.data?.disposition === "handled") end();
        } else if (record.type === "response" && record.id === "repair" && (!record.success || record.data?.disposition === "handled")) end();
      }
    });
    stdin.write(`${JSON.stringify({ id: talk.name, type: "prompt", message: talk.prompt })}\n`);
  });
}
