// The ear: one listener for the whole machine, however many Talkmans there are. Tried here alone, with the
// stand-in listener (listener-standin.mjs) in place of the microphone and the model, and with pretend
// Talkmans: each is a process that does nothing, so that it has a pid of its own, and a client of the ear that
// says it is that pid. Which of them hears is kept as every Talkman keeps it (turn.mjs).
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { earFile, startEar } from "../ear.mjs";
import { connectEar } from "../ears.mjs";
import { Turn } from "../turn.mjs";

const STANDIN = join(import.meta.dirname, "listener-standin.mjs");
const EAR = join(import.meta.dirname, "..", "ear.mjs");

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

/** A folder for the turn and the ear, and one for the stand-in, which it is told of. */
function folders() {
  const dir = mkdtempSync(join(tmpdir(), "talkman-ear-"));
  const standin = mkdtempSync(join(tmpdir(), "talkman-ear-standin-"));
  const before = process.env.TALKMAN_STANDIN_DIR;
  process.env.TALKMAN_STANDIN_DIR = standin;
  open.push(() => {
    if (before === undefined) delete process.env.TALKMAN_STANDIN_DIR;
    else process.env.TALKMAN_STANDIN_DIR = before;
    rmSync(dir, { recursive: true, force: true });
    rmSync(standin, { recursive: true, force: true });
  });
  return {
    dir,
    standin,
    /** Says words into the stand-in's microphone, or with `computer` into what the computer plays. */
    say: (text, computer = false) => appendFileSync(join(standin, computer ? "said-computer" : "said"), `${JSON.stringify({ text })}\n`),
    state: (computer = false) => {
      try {
        return JSON.parse(readFileSync(join(standin, computer ? "state-computer.json" : "state.json"), "utf8"));
      } catch {
        return null;
      }
    },
    starts: (computer = false) => (existsSync(join(standin, computer ? "starts-computer" : "starts")) ? readFileSync(join(standin, computer ? "starts-computer" : "starts"), "utf8").trim().split("\n").length : 0),
  };
}

/** An ear in this process, with the stand-in for its listener. */
async function ear(dir, more = {}) {
  const made = await startEar({ dir, listener: STANDIN, lingerMs: 60_000, ...more });
  if (made) open.push(() => made.close());
  return made;
}

/** A process that does nothing, for a pretend Talkman's pid. */
function somebody() {
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  open.push(() => child.kill("SIGKILL"));
  return child.pid;
}

/** A pretend Talkman: listening, with the turn taken when `take`, and a client of the ear. What it is told is kept. */
async function talkman(dir, { take = true, program, start = false, env } = {}) {
  const pid = somebody();
  const turn = new Turn(dir, pid);
  turn.join();
  if (take) turn.take();
  const told = [];
  const client = connectEar({ dir, pid, program, start, env, retryMs: 50 });
  client.on("message", (said) => told.push(said));
  open.push(() => client.close());
  const hears = () => told.filter((said) => said.kind === "hears").at(-1)?.on;
  await eventually(() => hears() !== undefined);
  return { pid, turn, client, told, hears, settled: () => told.filter((said) => said.kind === "settled").map((said) => said.text) };
}

test("the one whose turn it is hears what is said, and the others are given nothing of it", async () => {
  const { dir, say } = folders();
  await ear(dir);
  const first = await talkman(dir);
  const second = await talkman(dir, { take: false });
  assert.equal(first.hears(), true);
  assert.equal(second.hears(), false);
  say("make it red");
  assert.ok(await eventually(() => first.settled().length === 1));
  await pause(200);
  assert.deepEqual(first.settled(), ["make it red"]);
  assert.deepEqual(second.told.filter((said) => said.kind === "words" || said.kind === "settled"), []);
});

test("when the turn moves the other hears at once, and the first is told it no longer hears", async () => {
  const { dir, say } = folders();
  await ear(dir);
  const first = await talkman(dir);
  const second = await talkman(dir, { take: false });
  second.turn.take();
  // Told at once, without either looking.
  assert.ok(await eventually(() => second.hears() === true, 1000), "the second was not told it hears");
  assert.ok(await eventually(() => first.hears() === false, 1000), "the first was not told it no longer hears");
  say("make it blue");
  assert.ok(await eventually(() => second.settled().length === 1));
  await pause(200);
  assert.deepEqual(first.settled(), []);
});

test("while the Talkman that has the turn is away (muted), nobody hears: no sound is turned into words", async () => {
  const { dir, say, state } = folders();
  await ear(dir);
  const first = await talkman(dir);
  const second = await talkman(dir, { take: false });
  // Muted: it leaves, and keeps the turn.
  first.turn.leave();
  first.client.close();
  assert.ok(await eventually(() => state()?.paused === true), "the listener was not paused");
  assert.equal(second.hears(), false);
  say("nobody hears this");
  assert.ok(await eventually(() => state()?.dropped.includes("nobody hears this")));
  assert.deepEqual(second.settled(), []);
});

test("a listener that ended by itself is started again for the Talkman that hears next", async () => {
  const { dir, standin, say, starts } = folders();
  await ear(dir);
  await talkman(dir);
  const second = await talkman(dir, { take: false });
  appendFileSync(join(standin, "said"), `${JSON.stringify({ end: true })}\n`);
  await pause(300);
  second.turn.take();
  assert.ok(await eventually(() => starts() === 2), "no listener was started again");
  assert.ok(await eventually(() => second.hears() === true));
  say("still heard");
  assert.ok(await eventually(() => second.settled().includes("still heard")), "nothing was heard");
});

test("one microphone and one model for all: the listener is started once, however many Talkmans", async () => {
  const { dir, starts } = folders();
  await ear(dir);
  await talkman(dir);
  await talkman(dir, { take: false });
  await talkman(dir, { take: false });
  assert.equal(starts(), 1);
});

test("with nobody hearing for the rest time, the microphone is closed, and opened again when someone hears", async () => {
  const { dir, state } = folders();
  await ear(dir, { restMs: 300 });
  const first = await talkman(dir);
  const second = await talkman(dir, { take: false });
  first.turn.leave();
  first.client.close();
  await pause(150);
  assert.equal(state().resting, false, "it rested too soon");
  assert.ok(await eventually(() => state()?.resting === true), "the microphone was not closed");
  second.turn.take();
  assert.ok(await eventually(() => state()?.resting === false && state()?.paused === false), "the microphone was not opened again");
});

test("the ear ends a while after its last Talkman goes, and takes its record away", async () => {
  const { dir } = folders();
  const made = await ear(dir, { lingerMs: 200 });
  assert.ok(existsSync(earFile(dir)));
  const one = await talkman(dir);
  one.client.close();
  await pause(100);
  assert.ok(existsSync(earFile(dir)), "it ended before the time");
  assert.equal(await Promise.race([made.ended.then(() => "ended"), pause(2000).then(() => "still going")]), "ended");
  assert.equal(existsSync(earFile(dir)), false);
});

test("with no Talkman left the microphone is closed at once, while the ear waits a little for one to come back", async () => {
  const { dir, state } = folders();
  await ear(dir, { lingerMs: 5000 });
  const one = await talkman(dir);
  assert.ok(await eventually(() => state()?.paused === false));
  one.turn.leave();
  one.client.close();
  assert.ok(await eventually(() => state()?.resting === true, 500), "the microphone was left open");
  // Back within the time, it hears again with the model it had.
  const again = connectEar({ dir, pid: one.pid, start: false });
  open.push(() => again.close());
  one.turn.join();
  assert.ok(await eventually(() => state()?.resting === false && state()?.paused === false), "it did not hear again");
});

test("two ears started at the same moment end as one", async () => {
  const { dir } = folders();
  const both = await Promise.all([ear(dir), ear(dir), ear(dir)]);
  assert.equal(both.filter(Boolean).length, 1);
  const record = JSON.parse(readFileSync(earFile(dir), "utf8"));
  assert.equal(record.port, both.find(Boolean).port);
});

test("a record of an ear that is gone is replaced", async () => {
  const { dir } = folders();
  // A process that has ended: its pid is free.
  const gone = spawn(process.execPath, ["-e", ""]);
  await new Promise((done) => gone.on("exit", done));
  writeFileSync(earFile(dir), JSON.stringify({ pid: gone.pid, port: 1, key: "old" }));
  const made = await ear(dir);
  assert.ok(made, "the stale record kept the ear from starting");
  assert.equal(JSON.parse(readFileSync(earFile(dir), "utf8")).port, made.port);
  await made.close();
  // A live process that answers on no port is not an ear either.
  const shut = createServer();
  await new Promise((done) => shut.listen(0, "127.0.0.1", done));
  const port = shut.address().port;
  await new Promise((done) => shut.close(done));
  writeFileSync(earFile(dir), JSON.stringify({ pid: somebody(), port, key: "old" }));
  const again = await ear(dir);
  assert.ok(again, "a record naming a port that does not answer kept the ear from starting");
});

test("a client that still wants to listen starts an ear, and starts another when that one dies, saying so once", async () => {
  const { dir, say } = folders();
  const env = { ...process.env, TALKMAN_VOICE_LISTENER: STANDIN, TALKMAN_RUNNING: dir };
  const one = await talkman(dir, { start: true, env });
  const first = JSON.parse(readFileSync(earFile(dir), "utf8"));
  open.push(() => {
    for (const pid of [first.pid, JSON.parse(readFileSync(earFile(dir), "utf8")).pid]) {
      try {
        process.kill(pid, "SIGKILL");
      } catch {}
    }
  });
  process.kill(first.pid, "SIGKILL");
  const lost = () => one.told.filter((said) => said.kind === "lost");
  assert.ok(await eventually(() => lost().length === 1));
  const second = await eventually(() => {
    try {
      const record = JSON.parse(readFileSync(earFile(dir), "utf8"));
      return record.pid !== first.pid && record;
    } catch {
      return false;
    }
  }, 10_000);
  assert.ok(second, "no ear was started again");
  assert.ok(await eventually(() => one.told.some((said) => said.kind === "back"), 10_000), "the client did not join the new ear");
  say("again");
  assert.ok(await eventually(() => one.settled().includes("again")), "nothing was heard through the new ear");
  assert.equal(lost().length, 1);
});

test("an ear that cannot hear says why to its Talkmans, rather than end in silence", async () => {
  const { dir } = folders();
  // The real listener, with no model where it is told to look.
  await ear(dir, { listener: join(import.meta.dirname, "..", "listener.mjs"), model: join(tmpdir(), "no-such-model") });
  const one = await talkman(dir);
  const failed = await eventually(() => one.told.find((said) => said.kind === "failed"));
  assert.ok(failed, "nothing was said");
  assert.ok(["packages", "model"].includes(failed.why), failed.why);
});

test("when no ear can be joined, a Talkman is told so, with where the ear's log is", async () => {
  const { dir } = folders();
  const told = [];
  const client = connectEar({ dir, pid: process.pid, start: false, retryMs: 20, giveUpMs: 200 });
  client.on("message", (said) => told.push(said));
  open.push(() => client.close());
  const failed = await eventually(() => told.find((said) => said.kind === "failed"));
  assert.ok(failed, "nothing was said");
  assert.equal(failed.why, "ear");
  assert.ok(failed.detail.includes(join(dir, "ear.log")), failed.detail);
});

test("what the computer plays is heard only by the Talkman that hears, and goes off when the turn moves", async () => {
  const { dir, say, state, starts } = folders();
  await ear(dir);
  const first = await talkman(dir);
  const second = await talkman(dir, { take: false });
  const told = [];
  const tap = connectEar({ dir, pid: first.pid, program: "/the/tap", start: false });
  tap.on("message", (said) => told.push(said));
  open.push(() => tap.close());
  assert.ok(await eventually(() => starts(true) === 1), "the computer's listener was not started");
  assert.equal(state(true).program, "/the/tap");
  say("from the call", true);
  assert.ok(await eventually(() => told.some((said) => said.kind === "settled" && said.text === "from the call")));
  assert.deepEqual(second.told.filter((said) => said.kind === "settled"), []);
  second.turn.take();
  assert.ok(await eventually(() => told.some((said) => said.kind === "computer" && said.on === false)), "the first was not told the computer is no longer heard");
  assert.ok(await eventually(() => state(true)?.stopped === true), "the computer's listener was not stopped");
});

test("the microphone chosen is the one of the Talkman that hears", async () => {
  const { dir, state } = folders();
  await ear(dir);
  const first = await talkman(dir);
  const second = await talkman(dir, { take: false });
  first.client.postMessage({ kind: "mic", id: "desk" });
  assert.ok(await eventually(() => state()?.device === "desk"));
  // One that does not hear changes nothing for now.
  second.client.postMessage({ kind: "mic", id: "headset" });
  await pause(200);
  assert.equal(state().device, "desk");
  // Its choice is used once it hears.
  second.turn.take();
  assert.ok(await eventually(() => state()?.device === "headset"));
});

test("the ear runs by itself as a program, and ends at once when another is already there", async () => {
  const { dir } = folders();
  const env = { ...process.env, TALKMAN_VOICE_LISTENER: STANDIN, TALKMAN_RUNNING: dir, TALKMAN_EAR_LINGER_MS: "60000" };
  const first = spawn(process.execPath, [EAR], { env, stdio: "ignore" });
  open.push(() => first.kill("SIGKILL"));
  assert.ok(await eventually(() => existsSync(earFile(dir))), "the ear did not say where it is");
  const second = spawn(process.execPath, [EAR], { env, stdio: "ignore" });
  const code = await new Promise((done) => second.on("exit", done));
  assert.equal(code, 0);
  assert.equal(JSON.parse(readFileSync(earFile(dir), "utf8")).pid, first.pid);
  first.kill("SIGTERM");
  await new Promise((done) => first.on("exit", done));
  assert.equal(existsSync(earFile(dir)), false, "the ear's record was left behind");
});
