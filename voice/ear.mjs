// The ear: one listener for the whole machine. There is one microphone, and one person speaking about one thing
// at a time, so however many Talkmans are running there is one microphone open and one model in memory, here.
// Each Talkman is a client of it, and what is heard goes to the one whose turn it is, and to no other.
//
// It is a small program of its own, started by the first Talkman that wants to listen, and it ends a few
// seconds after the last one goes. It answers on this machine only, on any free port, and says where in
// `ear.json` in the turn's folder (turn.mjs), with a key that each client must give. A second ear started
// while one is there ends at once.
//
// Which Talkman hears is kept as before, by the Talkmans themselves (turn.mjs): each joins, takes, releases and
// leaves through its own files. The ear reads those files, as each Talkman did, whenever they change and four
// times a second, and once more at the moment it hands a stretch on. When the turn moves, what was half heard
// is dropped, and every Talkman whose hearing changed is told at once.
//
// The listening itself is listener.mjs, in a thread, as it was in each pi. With nobody hearing nothing is turned
// into words, and after a while (TALKMAN_EAR_REST_MS) the microphone is closed, so the machine shows it is not in
// use. It opens again when someone hears. The model stays loaded, so hearing again is quick.
//
// Clients speak in lines of JSON. First { kind: "hello", key, pid, device, program }: `pid` is the Talkman's,
// `device` the microphone it chose (null for the machine's own), and `program`, on a connection of its own, asks
// for what that program writes to be heard too: what the computer plays. Then { kind: "mic", id } when it
// chooses another microphone, and { kind: "look" } when it has just taken the turn. The ear says
// { kind: "hears", on } at once and whenever that changes, { kind: "computer", on: false } when the computer is
// no longer heard because the turn moved, and passes on what listener.mjs says.
//
// Nothing here knows of pi, of a page, of a tab, or of what is said.
import { randomBytes } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, rmSync, watch, writeFileSync } from "node:fs";
import { connect, createServer } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker } from "node:worker_threads";
import { talkmanHome } from "./home.mjs";
import { alive, Turn, turnDir } from "./turn.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
/** How often the turn is looked at, in milliseconds, besides whenever its files change. */
const LOOK_MS = 250;
/** How long a thread that hears is given to end by itself before it is ended anyway. */
const GRACE_MS = 2000;

/**
 * @typedef {{ pid: number, port: number, key: string }} EarRecord
 * @typedef {{ kind: string, [more: string]: unknown }} Said
 * @typedef {{ socket: import("node:net").Socket, pid: number, device: string | null, program: string | null, hello: boolean }} Client
 * @typedef {{ worker: Worker, ready: boolean, devices: Said | null, device: string | null, resting: boolean }} Mic
 * @typedef {{ worker: Worker, client: Client }} Tap
 * @typedef {ReturnType<typeof settings> & { dir?: string }} Options
 */

/** Where the ear says where it is. */
export const earFile = (dir = turnDir()) => join(dir, "ear.json");

/** What the ear hears with, from the settings named in `env`: what each pi read for itself before. */
export function settings(env = process.env) {
  return {
    model: env.TALKMAN_VOICE_MODEL ?? join(env.TALKMAN_VOICE_MODELS ?? join(talkmanHome(), "models"), "nemotron-560"),
    quietMs: Number(env.TALKMAN_VOICE_QUIET_MS ?? 400),
    level: Number(env.TALKMAN_VOICE_LEVEL ?? 0.015),
    file: env.TALKMAN_VOICE_FILE || undefined,
    // A program whose output is the microphone, as when the person's own is on another machine.
    micProgram: env.TALKMAN_VOICE_PROGRAM || undefined,
    // Another module that says what listener.mjs says, in its place. For the tests.
    listener: env.TALKMAN_VOICE_LISTENER || join(HERE, "listener.mjs"),
    restMs: Number(env.TALKMAN_EAR_REST_MS ?? 30_000),
    lingerMs: Number(env.TALKMAN_EAR_LINGER_MS ?? 5000),
  };
}

/**
 * The ear's record, or null when there is none that can be read.
 * @returns {EarRecord | null}
 */
export function readEar(dir = turnDir()) {
  try {
    const record = JSON.parse(readFileSync(earFile(dir), "utf8"));
    return record && Number.isInteger(record.pid) && Number.isInteger(record.port) && typeof record.key === "string" ? record : null;
  } catch {
    return null;
  }
}

/**
 * Whether something answers on this port of this machine.
 * @param {number} port
 * @returns {Promise<boolean>}
 */
function answers(port) {
  return new Promise((done) => {
    const socket = connect({ port, host: "127.0.0.1" });
    socket.setTimeout(1000);
    socket.once("connect", () => {
      socket.destroy();
      done(true);
    });
    socket.once("error", () => done(false));
    socket.once("timeout", () => {
      socket.destroy();
      done(false);
    });
  });
}

/**
 * Whether a record is of an ear that is there: its process is, and its port answers.
 * @param {EarRecord | null} record
 */
async function live(record) {
  if (!record) return false;
  return alive(record.pid) && (await answers(record.port));
}

/** @param {string} path */
const readRaw = (path) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
};

/**
 * Makes `record` the ear's, unless a live ear has it. The file is made whole and then linked into place, which
 * fails when one is there, so of two ears starting at once only one has it. A record of an ear that is gone is
 * taken away, only if it is still the one found.
 * @param {string} dir
 * @param {EarRecord} record
 */
async function claim(dir, record) {
  const path = earFile(dir);
  for (let tries = 0; tries < 5; tries++) {
    const mine = `${path}.${record.pid}.${record.port}`;
    writeFileSync(mine, JSON.stringify(record), { mode: 0o600 });
    try {
      linkSync(mine, path);
      return true;
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== "EEXIST") throw error;
    } finally {
      rmSync(mine, { force: true });
    }
    const raw = readRaw(path);
    let there = null;
    try {
      there = JSON.parse(raw);
    } catch {}
    if (there && (await live(there))) return false;
    if (readRaw(path) === raw) rmSync(path, { force: true });
  }
  return false;
}

/**
 * Ends a thread that hears by asking, as it stops between one piece of sound and the next; ended anyway when it does not.
 * @param {Worker | undefined} worker
 * @returns {Promise<void>}
 */
function end(worker) {
  if (!worker) return Promise.resolve();
  return new Promise((done) => {
    // Not let go of: the ear waits for its threads before it ends.
    const anyway = setTimeout(() => void worker.terminate(), GRACE_MS);
    worker.once("exit", () => {
      clearTimeout(anyway);
      done();
    });
    worker.postMessage({ kind: "stop" });
  });
}

/**
 * Starts an ear in this process. Gives null when another is there already. `options` are those of `settings`,
 * with `dir`, the turn's folder. Gives its port and key, `close()`, and `ended`, which is over once it has ended.
 * @param {Partial<Options>} [options]
 */
export async function startEar(options = {}) {
  const set = { ...settings(), ...options };
  const dir = options.dir ?? turnDir();
  mkdirSync(dir, { recursive: true });
  if (await live(readEar(dir))) return null;
  const key = randomBytes(16).toString("hex");
  /** Every Talkman connected. @type {Set<Client>} */
  const clients = new Set();
  const server = createServer((socket) => welcome(socket));
  await /** @type {Promise<void>} */ (
    new Promise((done, fail) => {
      server.once("error", fail);
      server.listen(0, "127.0.0.1", done);
    })
  );
  const port = /** @type {import("node:net").AddressInfo} */ (server.address()).port;
  if (!(await claim(dir, { pid: process.pid, port, key }))) {
    await new Promise((done) => server.close(done));
    return null;
  }

  let closed = false;
  /** @type {() => void} */
  let finish = () => {};
  /** @type {Promise<void>} */
  const ended = new Promise((done) => (finish = done));
  /** The pid of the Talkman that hears, or null when none does. @type {number | null} */
  let holder = null;
  /** The microphone's thread: what it last said of the microphones there are, whether it is ready, and how it was last told to be. @type {Mic | null} */
  let mic = null;
  /** The thread that hears what the computer plays, and the connection it is for. @type {Tap | null} */
  let tap = null;
  /** @type {NodeJS.Timeout | undefined} */
  let resting;
  /** @type {NodeJS.Timeout | undefined} */
  let leaving;
  let ticks = 0;

  /** @type {(client: Client, message: unknown) => void} */
  const send = (client, message) => {
    if (!client.socket.destroyed) client.socket.write(`${JSON.stringify(message)}\n`);
  };
  const micClients = () => [...clients].filter((client) => client.hello && !client.program);
  const hearer = () => micClients().find((client) => client.pid === holder) ?? null;

  /** Starts the microphone's thread, paused while nobody hears. */
  function startMic() {
    const device = hearer()?.device ?? null;
    const worker = new Worker(set.listener, { workerData: { model: set.model, file: set.file, micProgram: set.micProgram, quietMs: set.quietMs, level: set.level, paused: holder === null, device: device ?? undefined } });
    worker.unref();
    /** @type {Mic} */
    const made = { worker, ready: false, devices: null, device, resting: false };
    mic = made;
    worker.on("message", (/** @type {Said} */ said) => {
      if (mic !== made) return;
      if (said.kind === "ready") made.ready = true;
      if (said.kind === "devices") made.devices = said;
      if (said.kind === "resting") return;
      if (said.kind === "words" || said.kind === "settled") {
        // Looked at again at the moment a stretch is handed on: words go only to the one that hears now.
        if (said.kind === "settled") look();
        const to = hearer();
        return void (to && send(to, said));
      }
      // That the microphone gives only silence is for the Talkman that hears, when there is one: not a notice in every one.
      const to = said.kind === "failed" && said.why === "silent" ? hearer() : null;
      for (const client of to ? [to] : micClients()) send(client, said);
      // Silence may be a microphone switched off for the moment. Anything else ends the thread; the next Talkman to come starts another.
      if (said.kind === "failed" && said.why !== "silent") {
        mic = null;
        void end(worker);
      }
    });
    worker.on("error", (error) => {
      if (mic !== made) return;
      mic = null;
      for (const client of micClients()) send(client, { kind: "failed", why: "", detail: String(error) });
    });
    worker.on("exit", () => {
      if (mic === made) mic = null;
    });
    if (holder === null) restSoon();
  }

  /**
   * Starts hearing what a program writes, for the connection that asked.
   * @param {Client} client
   */
  function startTap(client) {
    stopTap();
    const worker = new Worker(set.listener, { workerData: { model: set.model, program: client.program, quietMs: set.quietMs, level: set.level } });
    worker.unref();
    const made = { worker, client };
    tap = made;
    worker.on("message", (/** @type {Said} */ said) => {
      if (tap !== made || said.kind === "resting") return;
      if (said.kind === "settled") look();
      if ((said.kind === "words" || said.kind === "settled") && holder !== client.pid) return;
      send(client, said);
      if (said.kind === "failed") stopTap();
    });
    worker.on("error", (error) => {
      if (tap !== made) return;
      send(client, { kind: "failed", why: "program", detail: String(error) });
      stopTap();
    });
  }
  /**
   * Stops hearing what the computer plays. With `said`, the Talkman that asked for it is told.
   * @param {Said} [said]
   */
  function stopTap(said) {
    if (!tap) return;
    const { worker, client } = tap;
    tap = null;
    if (said) send(client, said);
    void end(worker);
  }

  /** The microphone is closed after a while with nobody hearing. */
  function restSoon() {
    clearTimeout(resting);
    resting = setTimeout(() => {
      if (holder !== null || !mic || mic.resting) return;
      mic.resting = true;
      mic.worker.postMessage({ kind: "rest" });
    }, set.restMs);
    resting.unref();
  }

  /** The microphone of the Talkman that hears is the one listened with. */
  function useDevice() {
    const to = hearer();
    if (!mic || !to || to.device === mic.device) return;
    mic.device = to.device;
    mic.worker.postMessage({ kind: "device", id: to.device });
  }

  /** Looks whose turn it is. When that has changed, the listening follows, and those it changed for are told. */
  function look() {
    if (closed) return holder;
    // A Talkman that hears only the computer, as one with no microphone may, is counted as well.
    const pids = [...new Set([...clients].filter((client) => client.hello).map((client) => client.pid))];
    const now = pids.find((pid) => new Turn(dir, pid).mine()) ?? null;
    if (now === holder) return holder;
    const was = holder;
    holder = now;
    // What was half heard is let go: it was said to the one that heard.
    mic?.worker.postMessage({ kind: "pause" });
    if (tap && tap.client.pid !== now) stopTap({ kind: "computer", on: false });
    if (now !== null) {
      clearTimeout(resting);
      // A microphone's thread that ended by itself is started again for the one that hears now. A recording, once played, is not.
      if (!mic && !set.file && micClients().length) startMic();
      useDevice();
      if (mic?.resting) {
        mic.resting = false;
        mic.worker.postMessage({ kind: "wake" });
      }
      mic?.worker.postMessage({ kind: "resume" });
    } else {
      restSoon();
    }
    for (const client of clients) if (client.hello && (client.pid === was || client.pid === now)) send(client, { kind: "hears", on: client.pid === now });
    return holder;
  }

  /** @param {import("node:net").Socket} socket */
  function welcome(socket) {
    /** @type {Client} */
    const client = { socket, pid: 0, device: null, program: null, hello: false };
    let buffer = "";
    socket.setEncoding("utf8");
    // One that does not say who it is soon is not a Talkman.
    socket.setTimeout(5000, () => client.hello || socket.destroy());
    socket.on("data", (/** @type {string} */ data) => {
      buffer += data;
      if (buffer.length > 100_000) return void socket.destroy();
      let at;
      while ((at = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, at);
        buffer = buffer.slice(at + 1);
        let said;
        try {
          said = JSON.parse(line);
        } catch {
          return void socket.destroy();
        }
        heard(client, said);
      }
    });
    socket.on("error", () => {});
    socket.on("close", () => {
      if (!clients.delete(client)) return;
      if (tap?.client === client) stopTap();
      look();
      if (clients.size === 0) lingerThenEnd();
    });
  }

  /**
   * @param {Client} client
   * @param {Said | null} said
   */
  function heard(client, said) {
    const { socket } = client;
    if (!client.hello) {
      // Only a Talkman of this person's, which can read the record, knows the key.
      if (said?.kind !== "hello" || said.key !== key || !Number.isInteger(said.pid)) return void client.socket.destroy();
      Object.assign(client, { hello: true, pid: said.pid, device: typeof said.device === "string" ? said.device : null, program: typeof said.program === "string" && said.program ? said.program : null });
      clients.add(client);
      socket.setTimeout(0);
      clearTimeout(leaving);
      look();
      send(client, { kind: "hears", on: client.pid === holder });
      if (client.program) {
        if (client.pid === holder) startTap(client);
        else send(client, { kind: "computer", on: false });
        return;
      }
      if (!mic) startMic();
      else {
        if (mic.ready) send(client, { kind: "ready" });
        if (mic.devices) send(client, mic.devices);
      }
      return;
    }
    if (said?.kind === "mic") {
      client.device = typeof said.id === "string" && said.id ? said.id : null;
      if (client.pid === holder) useDevice();
    }
    if (said?.kind === "look") look();
  }

  /** With no Talkman left, the microphone is closed at once, and the ear ends after a while unless one comes. */
  function lingerThenEnd() {
    clearTimeout(leaving);
    if (mic && !mic.resting) {
      mic.resting = true;
      mic.worker.postMessage({ kind: "rest" });
    }
    leaving = setTimeout(() => clients.size === 0 && void close(), set.lingerMs);
  }

  async function close() {
    if (closed) return ended;
    closed = true;
    clearInterval(looking);
    clearTimeout(resting);
    clearTimeout(leaving);
    watcher?.close();
    for (const client of clients) client.socket.destroy();
    clients.clear();
    server.close();
    // The record goes first: a Talkman that comes now starts another ear, and does not wait for this one.
    if (readEar(dir)?.key === key) rmSync(earFile(dir), { force: true });
    const threads = [mic?.worker, tap?.worker];
    mic = null;
    tap = null;
    await Promise.all(threads.map(end));
    finish();
    return ended;
  }

  const looking = setInterval(() => {
    look();
    // An ear whose record is gone, or is another's, is no longer the ear: its clients find the one that is.
    if (++ticks % 4 === 0 && readEar(dir)?.key !== key) void close();
  }, LOOK_MS);
  looking.unref();
  /** @type {import("node:fs").FSWatcher | null} */
  let watcher = null;
  try {
    watcher = watch(dir, () => look());
    watcher.unref();
    watcher.on("error", () => {});
  } catch {
    // Looking four times a second is enough.
  }
  // Started and never joined, it does not stay.
  lingerThenEnd();
  return { port, key, pid: process.pid, close, ended };
}

// Run as a program: the ear for this person, until its last Talkman has gone.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const made = await startEar();
  if (!made) process.exit(0);
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"]) process.on(signal, () => void made.close());
  await made.ended;
  process.exit(0);
}
