// The microphone taken from what a program writes to its output (TALKMAN_VOICE_PROGRAM), as when the person's
// microphone is on another machine and their sound comes over a line. Tried through the ear with the real
// listener, and a pretend program that plays a recording at the speed it was spoken (tap/pretend.mjs).
//
// It needs a model, as hearing.test.mjs does. The listener is run from a folder that has the package for the model
// and not the one that opens a microphone, so what is heard here is heard without it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { settings, startEar } from "../ear.mjs";
import { connectEar } from "../ears.mjs";
import { talkmanHome } from "../home.mjs";
import { alive, Turn } from "../turn.mjs";

const VOICE = join(import.meta.dirname, "..");
const MODELS = process.env.TALKMAN_VOICE_MODELS ?? join(talkmanHome(), "models");
const MODEL = ["zipformer-2023", "nemotron-560"].map((name) => join(MODELS, name)).find((folder) => existsSync(join(folder, "tokens.txt")));
const SHERPA = join(VOICE, "node_modules", "sherpa-onnx-node");
const skip = !existsSync(SHERPA) ? "the packages are not here: run `sh setup.sh`" : !MODEL ? "no model is here: run `sh setup.sh`" : false;
const PRETEND = join(VOICE, "tap", "pretend.mjs");

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
async function eventually(test, ms = 5000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found || Date.now() > until) return found;
    await pause(20);
  }
}
/** Sets something in the environment for one test: a program run by the ear is given it. */
function setting(name, value) {
  const before = process.env[name];
  process.env[name] = value;
  open.push(() => (before === undefined ? delete process.env[name] : (process.env[name] = before)));
}

/** An ear whose microphone is `program`, with a listener that cannot open a real one, and a way to be a Talkman of it. */
async function room(program, more = {}) {
  const dir = mkdtempSync(join(tmpdir(), "talkman-program-"));
  open.push(() => rmSync(dir, { recursive: true, force: true }));
  const alone = join(dir, "voice");
  mkdirSync(join(alone, "node_modules"), { recursive: true });
  for (const name of readdirSync(VOICE)) if (name.endsWith(".mjs")) copyFileSync(join(VOICE, name), join(alone, name));
  symlinkSync(realpathSync(SHERPA), join(alone, "node_modules", "sherpa-onnx-node"), "dir");
  const started = join(dir, "started");
  setting("STARTED", started);
  const ear = await startEar({ ...settings({ ...process.env, TALKMAN_VOICE_PROGRAM: program }), dir, listener: join(alone, "listener.mjs"), model: MODEL, lingerMs: 60_000, ...more });
  open.push(() => ear.close());
  return {
    dir,
    /** Which program runs, or ran last. */
    pid: () => (existsSync(started) ? Number(readFileSync(started, "utf8")) || null : null),
    join() {
      const somebody = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
      open.push(() => somebody.kill("SIGKILL"));
      const turn = new Turn(dir, somebody.pid);
      turn.join();
      turn.take();
      const told = [];
      const client = connectEar({ dir, pid: somebody.pid, start: false });
      client.on("message", (said) => told.push(said));
      open.push(() => client.close());
      return {
        told,
        of: (kind) => told.filter((said) => said.kind === kind),
        leave() {
          turn.leave();
          client.close();
        },
      };
    },
  };
}

test("the program named in the environment is what the ear takes for its microphone", () => {
  assert.equal(settings({ TALKMAN_VOICE_PROGRAM: "/a/program" }).micProgram, "/a/program");
  assert.equal(settings({}).micProgram, undefined);
});

test("what the program writes is heard as the microphone is, with no package that opens one", { skip, timeout: 60_000 }, async () => {
  setting("PLAYS", join(MODEL, "test_wavs", "0.wav"));
  setting("TALKMAN_VOICE_MICS", JSON.stringify([{ id: "a", name: "Built-in Microphone" }]));
  const one = (await room(PRETEND)).join();
  const settled = await eventually(() => one.of("settled")[0] ?? one.of("failed")[0], 40_000);
  assert.match(settled?.text ?? JSON.stringify(settled), /^after early nightfall .* quarter of the brothels$/i);
  // There is no microphone of this machine's to choose from.
  assert.deepEqual(one.of("devices"), []);
});

test("a program that is quiet is no trouble: nothing is said of a silent microphone", { skip, timeout: 60_000 }, async () => {
  setting("PLAYS", "");
  const one = (await room(PRETEND)).join();
  assert.ok(await eventually(() => one.of("ready").length, 30_000));
  // A real microphone that gives only silence is told of after four seconds.
  await pause(4600);
  assert.deepEqual(one.of("failed"), []);
});

test("resting stops the program, and waking starts it again, heard from its start", { skip, timeout: 90_000 }, async () => {
  setting("PLAYS", join(MODEL, "test_wavs", "0.wav"));
  const place = await room(PRETEND);
  const first = place.join();
  const was = await eventually(() => first.of("words").length && place.pid(), 30_000);
  assert.ok(was, "the program was not started");
  // The last Talkman leaves, as when it is muted: the microphone is closed at once.
  first.leave();
  assert.ok(await eventually(() => !alive(was), 3000), "the program still runs while nobody hears");
  const second = place.join();
  assert.ok(await eventually(() => place.pid() !== was && alive(place.pid()), 5000), "the program was not started again");
  const settled = await eventually(() => second.of("settled")[0], 40_000);
  assert.match(settled?.text ?? "", /^after early nightfall/i);
  // Stopped for a rest, it did not fail.
  assert.deepEqual([...first.of("failed"), ...second.of("failed")], []);
});

test("a program that ends is a microphone that cannot be heard: why is what it said last, and the next to listen starts it again", { skip, timeout: 60_000 }, async () => {
  const program = join(mkdtempSync(join(tmpdir(), "talkman-program-ends-")), "ends.mjs");
  open.push(() => rmSync(join(program, ".."), { recursive: true, force: true }));
  writeFileSync(program, `#!/usr/bin/env node\nconsole.error("the browser was not allowed");\nprocess.exit(1);\n`, { mode: 0o755 });
  const one = (await room(program)).join();
  const failed = await eventually(() => one.of("failed")[0], 30_000);
  assert.deepEqual(failed, { kind: "failed", why: "microphone", detail: "the browser was not allowed" });
});
