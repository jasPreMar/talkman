#!/usr/bin/env node
// Talkman on another machine, in one command, run in the app's folder: the app's development server, pi in the
// mode with no terminal, and the one address in front of both (proxy.mjs). The browser needs only that address.
//
//   node spikes/hosted/start.mjs --dev "pnpm dev" --dev-port 3400 [--port 8080] [pi args, such as --model ID]
//
// pi runs as the hub runs each tab's (pi-mode/site/hub.ts): in its RPC mode, with what it asks of whoever drives
// it let go, as no one is there to answer. What is asked comes from the toolbar's own line on the page. What pi
// says to the person is written here. All of it stops together: on Ctrl+C, and when any one of them ends.
//
// The microphone is the browser's: the toolbar's opens it, its sound comes over the one address, and the hearing here
// (voice/) takes it from mic.mjs in place of a microphone of this machine's. It needs `sh voice/setup.sh` run once.
//
// TALKMAN_HOSTED_KEY, when set, is a key the browser must give once (`?key=…`) before anything is answered.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { all, runningDir } from "../../pi-mode/running.ts";
import { PORT, startProxy } from "./proxy.mjs";

const here = dirname(fileURLToPath(import.meta.url));
/** The mode's package: what pi is given with -e. */
const PACKAGE = resolve(here, "..", "..", "pi-mode");
/** The program that is the listener's microphone. */
const MIC = join(here, "mic.mjs");
/** What Next.js's development server writes into an app's folder for coding agents: the whole of it, from its first words to its last. */
const NEXT_RULES = /^\s*<!-- BEGIN:nextjs-agent-rules -->(?:(?!<!-- END:nextjs-agent-rules -->)[^])*<!-- END:nextjs-agent-rules -->\s*$/;
/** What pi asks of whoever drives it and waits for an answer to. No one is there to answer: each is let go. */
const DIALOGS = new Set(["select", "confirm", "input", "editor"]);
/** How long the app and pi may take to start, in ms. */
const WAIT = 120_000;
/** How long one asked to stop is given before it is made to, in ms. */
const GRACE = 3000;

const OWN = new Set(["--dev", "--dev-port", "--port", "--host", "--app"]);
const given = {};
const piArgs = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (OWN.has(argv[i])) given[argv[i].slice(2)] = argv[++i];
  else piArgs.push(argv[i]);
}
if (!given.dev || !given["dev-port"]) {
  console.error(`Say how the app is started and on which port: --dev "pnpm dev" --dev-port 3400`);
  process.exit(2);
}
const app = resolve(given.app ?? process.cwd());
const devPort = Number(given["dev-port"]);
const log = (line) => console.log(line);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// The app's folder is left without the AGENTS.md Next.js writes there, where there was none before.
const rules = join(app, "AGENTS.md");
const hadRules = existsSync(rules);
function tidy() {
  if (ownRunning) rmSync(running, { recursive: true, force: true });
  try {
    // One with anything else in it is somebody's.
    if (!hadRules && NEXT_RULES.test(readFileSync(rules, "utf8"))) rmSync(rules);
  } catch {
    // There is none.
  }
}

// pi's record of itself and its listener's (voice/ear.mjs) are kept apart from any other Talkman's on this machine: a
// listener that is there already hears with its own microphone, or one that was of a start before this.
const ownRunning = !process.env.TALKMAN_RUNNING;
if (ownRunning) process.env.TALKMAN_RUNNING = mkdtempSync(join(tmpdir(), "talkman-hosted-"));
const running = process.env.TALKMAN_RUNNING;
mkdirSync(running, { recursive: true });
/** Where the page's sound is handed from the one address to the listener. */
const sound = join(running, "mic.sock");

const children = [];
let ending = false;
let proxy = null;

/** Stops everything, the latest first, and leaves. */
async function end(code, why) {
  if (ending) return;
  ending = true;
  if (why) log(why);
  proxy?.close();
  await Promise.all(
    children.map(({ child, group }) => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const gone = new Promise((done) => child.once("exit", done));
      const kill = (signal) => {
        try {
          // The app's command may start others under it: they are stopped with it.
          if (group) process.kill(-child.pid, signal);
          else child.kill(signal);
        } catch {
          // Already gone.
        }
      };
      child.stdin?.end();
      kill("SIGTERM");
      const hard = setTimeout(() => kill("SIGKILL"), GRACE);
      return gone.then(() => clearTimeout(hard));
    }),
  );
  tidy();
  process.exit(code);
}
process.on("SIGINT", () => void end(0));
process.on("SIGTERM", () => void end(0));

/** Starts one of the three, and ends everything when it ends. */
function run(name, child, group = false) {
  children.push({ child, group });
  child.once("exit", (code, signal) => void end(code ? 1 : 0, `${name} ended${signal ? ` (${signal})` : code ? ` (${code})` : ""}, so everything is stopped.`));
  child.once("error", (error) => void end(1, `${name} could not start: ${error.message}`));
  return child;
}

// 1. The app's development server, in the app's folder.
log(`Starting the app: ${given.dev}`);
const dev = run("The app's server", spawn(given.dev, { cwd: app, shell: true, detached: true, stdio: ["ignore", "pipe", "pipe"] }), true);
let devLog = "";
for (const stream of [dev.stdout, dev.stderr]) stream.on("data", (part) => (devLog = (devLog + part).slice(-4000)));
for (const until = Date.now() + WAIT; ; ) {
  if (ending) break;
  const up = await fetch(`http://127.0.0.1:${devPort}/`, { redirect: "manual" }).then(() => true, () => false);
  if (up) break;
  if (Date.now() > until) await end(1, `The app did not answer on port ${devPort}:\n${devLog}`);
  await sleep(250);
}

// 2. pi in the mode, with no terminal.
log(`Starting pi in Talkman mode${piArgs.length ? `: ${piArgs.join(" ")}` : ""}`);
const env = { ...process.env, TALKMAN_VOICE_HEAR: "1", TALKMAN_VOICE_PROGRAM: MIC, TALKMAN_HOSTED_SOUND: sound };
const pi = run("pi", spawn(process.env.PI_BIN || "pi", ["-e", PACKAGE, "--talkman", "--mode", "rpc", ...piArgs], { cwd: app, env, stdio: ["pipe", "pipe", "pipe"] }));
pi.stdin.on("error", () => {});
let piErrors = "";
pi.stderr.on("data", (part) => (piErrors = (piErrors + part).slice(-4000)));
let buffer = "";
pi.stdout.on("data", (data) => {
  buffer += data;
  let at;
  while ((at = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, at);
    buffer = buffer.slice(at + 1);
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (record.type !== "extension_ui_request") continue;
    if (record.method === "notify" && typeof record.message === "string") log(`pi: ${record.message}`);
    if (DIALOGS.has(record.method)) pi.stdin.write(`${JSON.stringify({ type: "extension_ui_response", id: record.id, cancelled: true })}\n`);
  }
});

// Its channel's port, from the record it keeps of itself once the channel is open.
const records = runningDir();
let channel = null;
for (const until = Date.now() + WAIT; !channel && !ending; ) {
  channel = all(records).find((one) => one.pid === pi.pid)?.port ?? null;
  if (channel) break;
  if (Date.now() > until) await end(1, `pi's channel did not open:\n${piErrors}`);
  await sleep(100);
}

// 3. The one address.
if (!ending) {
  try {
    proxy = await startProxy({ ...(given.port !== undefined ? { port: Number(given.port) } : {}), ...(given.host ? { host: given.host } : {}), app: devPort, pi: channel, sound });
  } catch (error) {
    await end(1, `The one address could not open on port ${given.port ?? process.env.TALKMAN_HOSTED_PORT ?? PORT}: ${error.message}`);
  }
  if (!ending) {
    log(`Talkman is at http://localhost:${proxy.port}/${process.env.TALKMAN_HOSTED_KEY ? "?key=…" : ""}`);
    if (!process.env.TALKMAN_HOSTED_KEY) log("No key is set (TALKMAN_HOSTED_KEY): anyone who can reach this address can ask pi to change the app.");
  }
}
