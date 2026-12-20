// Hearing what the computer plays: a second listener, switched by itself, whose words reach pi as the
// microphone's do. A pretend tap (tap/pretend.mjs) stands in for the real one, which is not tested.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { notices, start, status } from "../../pi-mode/test/rpc.mjs";
import { talkmanHome } from "../home.mjs";

const MODELS = process.env.TALKMAN_VOICE_MODELS ?? join(talkmanHome(), "models");
const MODEL = ["zipformer-2023", "nemotron-560"].map((name) => join(MODELS, name)).find((folder) => existsSync(join(folder, "tokens.txt")));
const PACKAGES = existsSync(join(import.meta.dirname, "..", "node_modules", "sherpa-onnx-node"));
// "After early nightfall the yellow lamps would light up here and there the squalid quarter of the brothels."
const RECORDING = MODEL && join(MODEL, "test_wavs", "0.wav");
const skip = !PACKAGES ? "the packages are not here: run `sh setup.sh`" : !MODEL ? "no model is here: run `sh setup.sh`" : !existsSync(RECORDING) ? "the model's recordings are not here" : false;
const TAP = join(import.meta.dirname, "..", "tap", "pretend.mjs");

const said = (words, then) => [{ says: words, then }, { says: words.toUpperCase(), then }];
const PAGE = "export default function Page() {\n  return <main><h1>Welcome</h1><button>Start</button></main>;\n}\n";
const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

/** A pi with the door for words open, so that it listens with no microphone, and a pretend tap. */
async function project(script, env = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-computer-app-"));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/page.jsx"), PAGE);
  const started = join(cwd, "started");
  const pi = await start({ cwd, script, session: true, args: ["--session-dir", join(cwd, ".sessions")], env: { TALKMAN_VOICE_MODEL: MODEL, TALKMAN_VOICE_TAP: TAP, PLAYS: RECORDING, STARTED: started, ...env } });
  open.push(async () => {
    await pi.stop();
    rmSync(cwd, { recursive: true, force: true });
  });
  const kept = () => {
    const folder = join(cwd, ".sessions");
    const files = existsSync(folder) ? readdirSync(folder, { recursive: true }).filter((name) => String(name).endsWith(".jsonl")) : [];
    return files.flatMap((name) => readFileSync(join(folder, String(name)), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)));
  };
  return { cwd, pi, kept, started, read: (path) => readFileSync(join(cwd, path), "utf8") };
}

const wordsOf = (message) => (typeof message.content === "string" ? message.content : (message.content ?? []).map((part) => part.text ?? "").join("\n"));
const askedOf = (request) => request.messages.filter((message) => message.role === "user").map(wordsOf);
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

test("the computer is not heard until it is asked for: starting Talkman starts no tap", async () => {
  const { pi, started } = await project([]);
  const turned = await pi.prompt("/talkman");
  assert.equal(status(turned.records, "voice"), "voice · listening");
  await pause(500);
  assert.equal(existsSync(started), false);
});

test("with no tap built, /voice computer says so, names the one command that builds it, and the computer stays unheard", async () => {
  const { pi } = await project([], { TALKMAN_VOICE_TAP: join(tmpdir(), "no-such-tap") });
  await pi.prompt("/talkman");
  const turned = await pi.prompt("/voice computer");
  assert.match(notices(turned.records).join("\n"), /computer.*sh .*voice\/setup\.sh/is);
  assert.equal(status(pi.records, "voice"), "voice · listening");
});

test("what the computer plays is heard, given to pi when it goes quiet, and the change is made", { skip }, async () => {
  const { pi, read, kept } = await project(said("yellow lamps", [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Lamps" } }, { text: "" }]));
  await pi.prompt("/talkman");
  const settled = pi.until((record) => record.type === "agent_settled", 40_000);
  const turned = await pi.prompt("/voice computer");
  assert.equal(status(turned.records, "voice"), "voice · listening · computer");
  await settled;
  const asked = askedOf(pi.requests()[0]);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /^after early nightfall,? .* quarter of the brothels$/i);
  assert.match(read("src/page.jsx"), /Lamps/);
  // What is kept says where the words came from.
  const heard = kept().filter((entry) => entry.customType === "voice-heard").map((entry) => entry.data);
  assert.equal(heard.length, 1);
  assert.equal(heard[0].source, "computer");
  assert.equal(status(pi.records, "voice"), "voice · listening · computer");
});

test("/voice computer again stops hearing the computer and leaves the listening on", { skip }, async () => {
  const { pi } = await project([]);
  await pi.prompt("/talkman");
  await pi.prompt("/voice computer");
  await pi.until((record) => record.type === "extension_ui_request" && record.method === "setStatus" && /after/i.test(record.statusText ?? ""), 20_000);
  const turned = await pi.prompt("/voice computer");
  assert.match(notices(turned.records).join("\n"), /no longer hearing the computer/i);
  assert.equal(status(turned.records, "voice"), "voice · listening");
  await pause(9000);
  assert.equal(pi.requests().length, 0);
});

test("whether the computer is heard is kept while listening is off: /voice off stops both, and both start again with /voice on", { skip }, async () => {
  const { pi } = await project([]);
  await pi.prompt("/talkman");
  await pi.prompt("/voice computer");
  await pi.until((record) => record.type === "extension_ui_request" && record.method === "setStatus" && /after/i.test(record.statusText ?? ""), 20_000);
  const off = await pi.prompt("/voice off");
  assert.equal(status(off.records, "voice"), "voice · off");
  const turned = await pi.prompt("/voice on");
  assert.equal(status(turned.records, "voice"), "voice · listening · computer");
  // Switched off for the computer alone, it stays off through the same.
  await pi.prompt("/voice computer off");
  await pi.prompt("/voice off");
  const again = await pi.prompt("/voice on");
  assert.equal(status(again.records, "voice"), "voice · listening");
});

test("/voice mic says the microphones there are and the one in use, and /voice mic with a name listens with that one", { skip }, async () => {
  const mics = [{ id: "coreaudio:a", name: "Built-in Microphone", isDefault: true }, { id: "coreaudio:b", name: "Desk Mic", isDefault: false }, { id: "", name: "Nameless", isDefault: false }];
  const { pi } = await project([], { TALKMAN_VOICE_FILE: RECORDING, TALKMAN_VOICE_MICS: JSON.stringify(mics) });
  await pi.prompt("/talkman");
  let said;
  for (let tries = 0; tries < 40; tries++) {
    said = notices((await pi.prompt("/voice mic")).records).join("\n");
    if (/Built-in/.test(said)) break;
    await pause(250);
  }
  assert.match(said, /Built-in Microphone \(in use\)/);
  assert.match(said, /Desk Mic/);
  assert.doesNotMatch(said, /Desk Mic \(in use\)|Nameless/);
  const picked = await pi.prompt("/voice mic desk");
  assert.match(notices(picked.records).join("\n"), /Listening with Desk Mic/);
  assert.equal(status(picked.records, "voice") ?? "voice · listening", "voice · listening");
  for (let tries = 0; tries < 40; tries++) {
    said = notices((await pi.prompt("/voice mic")).records).join("\n");
    if (/Desk Mic \(in use\)/.test(said)) break;
    await pause(250);
  }
  assert.match(said, /Desk Mic \(in use\)/);
  assert.doesNotMatch(said, /Built-in Microphone \(in use\)/);
  const none = await pi.prompt("/voice mic nothing-like-it");
  assert.match(notices(none.records).join("\n"), /no microphone/i);
});

test("a listener told to stop ends by itself, and the program it heard ends with it", { skip: !PACKAGES || !MODEL ? "the hearing is not set up: run `sh setup.sh`" : false }, async () => {
  const { Worker } = await import("node:worker_threads");
  const folder = mkdtempSync(join(tmpdir(), "talkman-stop-"));
  const started = join(folder, "started");
  const before = process.env.STARTED;
  process.env.STARTED = started;
  const worker = new Worker(new URL("../listener.mjs", import.meta.url), { workerData: { model: MODEL, program: TAP, quietMs: 400, level: 0.015 } });
  open.push(async () => {
    await worker.terminate();
    if (before === undefined) delete process.env.STARTED;
    else process.env.STARTED = before;
    rmSync(folder, { recursive: true, force: true });
  });
  await new Promise((done, fail) => worker.on("message", (said) => (said.kind === "ready" ? done() : said.kind === "failed" ? fail(new Error(said.detail)) : null)));
  for (let tries = 0; tries < 100 && !existsSync(started); tries++) await pause(50);
  const tap = Number(readFileSync(started, "utf8"));
  assert.ok(tap > 0, "the pretend tap said which program it is");
  const ended = new Promise((done) => worker.once("exit", done));
  worker.postMessage({ kind: "stop" });
  // By itself: nothing here ends it.
  assert.equal(await Promise.race([ended.then(() => "ended"), pause(2000).then(() => "still going")]), "ended");
  await pause(300);
  // Gone, or ended and not yet cleared away.
  const { spawnSync } = await import("node:child_process");
  const state = spawnSync("ps", ["-o", "stat=", "-p", String(tap)], { encoding: "utf8" }).stdout.trim();
  assert.ok(state === "" || state.startsWith("Z"), `the program is still running: ${state}`);
});
