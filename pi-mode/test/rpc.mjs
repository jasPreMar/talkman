// Starts pi in its RPC mode against the scripted stand-in, for the tests and for the speed script.
// pi's own settings are never touched: it is given a folder of its own, with only the stand-in in it.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "./standin.mjs";

const here = dirname(fileURLToPath(import.meta.url));
/** The package's folder: what pi is given with -e. */
export const PACKAGE = dirname(here);
/** The pi a checkout may already hold. Not every checkout has one. */
export const LOCAL_PI = join(PACKAGE, "..", "agent", "pi", "node_modules", ".bin", "pi");

/** The pi to run: the one named in PI_BIN, else the checkout's own when it is there, else the installed one. */
export function piBin(env = process.env, has = existsSync) {
  if (env.PI_BIN) return env.PI_BIN;
  return has(LOCAL_PI) ? LOCAL_PI : "pi";
}

/**
 * Starts pi in `cwd`. With `script`, the model is the stand-in; without, `args` must name a real one.
 * `home` is pi's settings folder (a new one by default, removed at the end unless it was given).
 * `delay`, `typing` and `quiet` slow the stand-in down: see standin.mjs.
 * `wait` is how long a prompt may take, in milliseconds, before it is given up on.
 * `env` is added to what pi is started with.
 * `models` are the names the stand-in answers to, as models that can be told how hard to think, and `model`
 * is the one pi starts with, as [provider, name]: by default the stand-in's first. With `model: null` pi is
 * started with no model named. With `pictures` the stand-in's models are listed as taking pictures.
 */
export async function start({ cwd, script, args = [], bin = piBin(), extension = PACKAGE, home, session = false, delay = 0, typing = 0, quiet = 0, headers, wait = 30_000, env: more = {}, models = ["scripted"], model: starts = ["standin", models[0]], pictures = false }) {
  const made = home ? null : mkdtempSync(join(tmpdir(), "talkman-pi-home-"));
  const dir = home ?? made;
  const log = join(dir, "requests.jsonl");
  const model = script ? await serve(script, { log, delay, typing, quiet, headers }) : null;
  // The channel to the page and the door for heard words take any free port unless a test names one, so pis run side by side never meet.
  // No tap unless a test names one: whether this machine has one built must change no test.
  // Each pi keeps its record of itself in its own folder unless a test names one to share: it never meets a real Talkman's.
  // The same goes for the design memory: no test writes to a designer's own.
  // Listening starts with the mode, as it did before the microphone was off at each start: the tests that are about that start without it.
  const env = { TALKMAN_PAGE_PORT: "0", TALKMAN_VOICE_PORT: "0", TALKMAN_VOICE_START: "on", ...process.env, TALKMAN_VOICE_TAP: "", TALKMAN_RUNNING: join(dir, "running"), TALKMAN_MEMORY: join(dir, "memory"), ...more };
  // A name given as undefined is taken away, so a test can start pi without it.
  for (const name of Object.keys(more)) if (more[name] === undefined) delete env[name];
  const chosen = [];
  if (model) {
    // Nothing is fetched while the stand-in answers. A real model is run as pi is set up.
    env.PI_OFFLINE = "1";
    writeFileSync(join(dir, "models.json"), JSON.stringify({ providers: { standin: { baseUrl: model.url, api: "openai-completions", apiKey: "none", models: models.map((id) => ({ id, ...(models.length > 1 ? { reasoning: true } : {}), ...(pictures ? { input: ["text", "image"] } : {}) })) } } }));
    env.PI_CODING_AGENT_DIR = dir;
    // With no model named, pi starts on whichever it would by itself.
    if (starts) chosen.push("--provider", starts[0], "--model", starts[1]);
  }
  const child = spawn(bin, ["--mode", "rpc", ...(session ? [] : ["--no-session"]), ...(extension ? ["-e", extension] : []), ...chosen, ...args], { cwd, env });
  let errors = "";
  child.stderr.on("data", (data) => (errors += data));
  // A pi that is gone no longer reads what it is sent: that is not an error of the test's.
  child.stdin.on("error", () => {});
  const exited = new Promise((done) => child.on("exit", done));

  /** Every record pi wrote, with when it came. */
  const records = [];
  const waiting = [];
  let buffer = "";
  child.stdout.on("data", (data) => {
    buffer += data;
    let end;
    while ((end = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 1);
      if (!line.trim()) continue;
      const entry = { at: performance.now(), record: JSON.parse(line) };
      records.push(entry);
      for (const wait of [...waiting]) {
        if (!wait.test(entry.record)) continue;
        wait.done(entry);
      }
    }
  });
  /** Waits for a record that passes the test. `cancel()` gives the wait up. */
  function until(test, ms = wait) {
    let cancel;
    const found = new Promise((done, fail) => {
      const wait = { test };
      const over = () => {
        clearTimeout(timer);
        const at = waiting.indexOf(wait);
        if (at >= 0) waiting.splice(at, 1);
      };
      const timer = setTimeout(() => {
        over();
        fail(new Error(`pi did not answer in ${ms} ms.\n${errors}`));
      }, ms);
      wait.done = (entry) => {
        over();
        done(entry);
      };
      wait.gone = () => {
        over();
        fail(new Error(`pi is gone, and did not answer.\n${errors}`));
      };
      cancel = over;
      waiting.push(wait);
    });
    found.cancel = cancel;
    return found;
  }
  // Whoever is waiting for a pi that is gone is told so at once, and does not wait out its time.
  child.on("exit", () => {
    for (const wait of [...waiting]) wait.gone();
  });
  let n = 0;

  /**
   * Sends what a person would type and waits for it to be over: at once for a command the mode handles,
   * and at the end of the run otherwise. Gives the records it produced and when it was sent.
   * `more` is added to the command: `{ streamingBehavior: "followUp" }` queues it behind a run under way.
   */
  async function prompt(message, more = {}) {
    const id = `p${++n}`;
    const from = records.length;
    const answered = until((record) => record.type === "response" && record.id === id);
    const settled = until((record) => record.type === "agent_settled");
    const sent = performance.now();
    child.stdin.write(`${JSON.stringify({ id, type: "prompt", message, ...more })}\n`);
    try {
      const { record } = await answered;
      if (!record.success) throw new Error(record.error);
      if (record.data?.disposition !== "handled") await settled;
    } finally {
      // Whichever wait is not over is given up, so nothing is left to fail later with no one listening.
      answered.cancel();
      settled.cancel();
    }
    return { sent, records: records.slice(from) };
  }

  /** Stops the run under way, as Escape does. */
  function abort() {
    child.stdin.write(`${JSON.stringify({ id: `a${++n}`, type: "abort" })}\n`);
  }

  async function stop() {
    child.stdin.end();
    await exited;
    await model?.close();
    if (made) rmSync(made, { recursive: true, force: true });
  }

  /** Kills pi outright, as `kill -9` does: it is given no chance to put anything in order. Waits until it is gone. */
  async function kill() {
    child.kill("SIGKILL");
    await exited;
  }

  return {
    prompt,
    abort,
    until,
    stop,
    kill,
    pid: child.pid,
    /** pi's settings folder, where it keeps its sessions. */
    home: dir,
    records,
    errors: () => errors,
    /** What the stand-in was asked, one entry for each request. */
    requests: () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []),
  };
}

/** The notices in these records, in order. */
export const notices = (entries) => entries.map((entry) => entry.record).filter((record) => record.type === "extension_ui_request" && record.method === "notify").map((record) => record.message);

/** The last status the mode set in these records, or undefined when it set none. */
export function status(entries, key = "talkman") {
  const set = entries.map((entry) => entry.record).filter((record) => record.type === "extension_ui_request" && record.method === "setStatus" && record.statusKey === key);
  return set.length ? set[set.length - 1].statusText : undefined;
}
