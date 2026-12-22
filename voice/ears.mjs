// A Talkman's way to the ear (ear.mjs): it joins the ear that is there, or starts one, and is told what is
// heard as the thread that heard was once told it. It looks to the Talkman like that thread: `on("message")`
// for what is heard, `postMessage` for what it asks, and { kind: "stop" } to go.
//
// When the ear goes while it is still wanted, another is started, and joined. That is said once, as
// { kind: "lost" }, and { kind: "back" } once it is joined again; an ear that dies again soon after is started
// again more slowly. When no ear can be joined at all, it says { kind: "failed", why: "ear" } and stops trying.
//
// Nothing here knows of pi.
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { connect } from "node:net";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readEar } from "./ear.mjs";
import { turnDir } from "./turn.mjs";

const EAR = join(dirname(fileURLToPath(import.meta.url)), "ear.mjs");
/** How long to go on trying to join an ear before saying it cannot be done, in milliseconds. */
const GIVE_UP_MS = 30_000;
/** The longest wait between two ears started. */
const SLOWEST_MS = 15_000;
/** A connection that lasted this long was a good one: the next ear is started at once again. */
const GOOD_MS = 30_000;

/** Node, to run the ear with: the one this runs in, unless this is a program of its own. */
const node = () => (/^node(\.exe)?$/i.test(basename(process.execPath)) ? process.execPath : "node");

/**
 * Starts an ear as a program of its own, which outlives whoever started it. What it says of trouble is kept in `ear.log`.
 * @param {string} dir
 * @param {NodeJS.ProcessEnv} env
 */
function startOne(dir, env) {
  mkdirSync(dir, { recursive: true });
  const log = openSync(join(dir, "ear.log"), "a");
  try {
    const child = spawn(node(), [EAR], { detached: true, cwd: dir, stdio: ["ignore", log, log], env: { ...env, TALKMAN_RUNNING: dir } });
    child.on("error", () => {});
    child.unref();
  } finally {
    closeSync(log);
  }
}

/**
 * Joins the ear for `pid`, the Talkman's, with `device` the microphone it chose (null for the machine's own).
 * With `program`, this is a connection of its own for what that program writes: the computer's sound.
 * `start: false` only joins an ear and never starts one. `env` is what an ear it starts is given: every setting
 * of the hearing, and a recording to play in place of the microphone, is read from it. `giveUpMs` is how long
 * to go on trying, for the tests.
 *
 * @typedef {import("node:events").EventEmitter & { postMessage(message: { kind: string, [more: string]: unknown }): void, close(): void, terminate(): void, unref(): EarLink }} EarLink
 * @param {{ dir?: string, pid?: number, device?: string | null, program?: string, start?: boolean, env?: NodeJS.ProcessEnv, retryMs?: number, giveUpMs?: number }} [options]
 * @returns {EarLink}
 */
export function connectEar({ dir = turnDir(), pid = process.pid, device = null, program, start = true, env = process.env, retryMs = 50, giveUpMs = GIVE_UP_MS } = {}) {
  const ear = /** @type {EarLink} */ (new EventEmitter());
  /** @type {import("node:net").Socket | null} */
  let socket = null;
  let closed = false;
  let lost = false;
  let joinedAt = 0;
  /** When an ear was last started, and how long to wait before starting another. */
  let startedAt = 0;
  let gap = 0;

  /** @param {{ kind: string, [more: string]: unknown }} message */
  const say = (message) => !closed && ear.emit("message", message);
  /** @param {unknown} message */
  const write = (message) => socket && !socket.destroyed && socket.write(`${JSON.stringify(message)}\n`);

  /**
   * Tries to join the ear in the record. Gives whether it did.
   * @param {import("./ear.mjs").EarRecord} record
   * @returns {Promise<boolean>}
   */
  function enter(record) {
    return new Promise((done) => {
      const made = connect({ port: record.port, host: "127.0.0.1" });
      let buffer = "";
      let first = true;
      const timer = setTimeout(() => made.destroy(), 3000);
      made.setEncoding("utf8");
      made.on("connect", () => made.write(`${JSON.stringify({ kind: "hello", key: record.key, pid, device, program })}\n`));
      made.on("data", (data) => {
        buffer += data;
        let at;
        while ((at = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, at);
          buffer = buffer.slice(at + 1);
          let said;
          try {
            said = JSON.parse(line);
          } catch {
            continue;
          }
          if (first) {
            first = false;
            clearTimeout(timer);
            if (closed) {
              made.destroy();
              return done(false);
            }
            socket = made;
            joinedAt = Date.now();
            if (lost) {
              lost = false;
              say({ kind: "back" });
            }
            done(true);
          }
          say(said);
        }
      });
      made.on("error", () => {});
      made.on("close", () => {
        clearTimeout(timer);
        if (first) return done(false);
        if (socket !== made) return;
        socket = null;
        if (closed) return;
        // The ear went while this was still wanted: another is found or started.
        if (!lost) {
          lost = true;
          say({ kind: "lost" });
        }
        gap = Date.now() - joinedAt > GOOD_MS ? 0 : Math.min(SLOWEST_MS, Math.max(1000, gap * 2));
        void find();
      });
    });
  }

  /** Joins the ear that is there, starting one when none is, until it is joined or it is time to give up. */
  async function find() {
    const until = Date.now() + giveUpMs;
    while (!closed) {
      const record = readEar(dir);
      if (record && (await enter(record))) return;
      if (closed) return;
      if (Date.now() > until) return void say({ kind: "failed", why: "ear", detail: `the listener of this machine could not be started (see ${join(dir, "ear.log")})` });
      if (start && Date.now() - startedAt >= gap && Date.now() - startedAt >= 2000) {
        startedAt = Date.now();
        startOne(dir, env);
      }
      await new Promise((done) => setTimeout(done, retryMs));
    }
  }

  ear.postMessage = (message) => {
    if (message?.kind === "stop") return ear.close();
    if (message?.kind === "mic") device = typeof message.id === "string" ? message.id : null;
    write(message);
  };
  ear.close = () => {
    if (closed) return;
    closed = true;
    socket?.end();
    socket = null;
    setImmediate(() => ear.emit("exit"));
  };
  ear.terminate = ear.close;
  ear.unref = () => ear;
  void find();
  return ear;
}
