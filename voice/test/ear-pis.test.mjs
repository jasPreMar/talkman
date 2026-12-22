// Real pis, with the scripted stand-in, listening through one ear: the stand-in listener (listener-standin.mjs)
// is the ear's microphone, so words are said once, as to a real microphone, and not posted to each pi.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { freePort, watcher } from "../../pi-mode/test/listen.mjs";
import { start, status } from "../../pi-mode/test/rpc.mjs";
import { earFile } from "../ear.mjs";

const STANDIN = join(import.meta.dirname, "listener-standin.mjs");
const PAGE = "export default function Page() {\n  return <main><h1>Welcome</h1></main>;\n}\n";
const GREET = [{ says: "greet", then: [{ text: "" }] }];
const ORIGIN = "http://localhost:3400";
/** The footer of a Talkman that is listening while another hears. */
const ELSEWHERE = "voice · paused · another Talkman hears";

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

/** What the pis of one test share: the turn's folder, where the ear is, and the stand-in's, where words are said. */
function shared() {
  const running = mkdtempSync(join(tmpdir(), "talkman-running-"));
  const standin = mkdtempSync(join(tmpdir(), "talkman-standin-"));
  open.push(async () => {
    // The ear ends by itself once its pis are gone.
    await eventually(() => !existsSync(earFile(running)), 3000);
    rmSync(running, { recursive: true, force: true });
    rmSync(standin, { recursive: true, force: true });
  });
  return {
    running,
    standin,
    say: (text, more = {}) => appendFileSync(join(standin, "said"), `${JSON.stringify({ text, ...more })}\n`),
    starts: () => (existsSync(join(standin, "starts")) ? readFileSync(join(standin, "starts"), "utf8").trim().split("\n").length : 0),
    state: () => JSON.parse(readFileSync(join(standin, "state.json"), "utf8")),
  };
}

/** An app with a pi in Talkman mode, hearing through the ear, with its page's events followed. */
async function talkman({ running, standin }, more = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-ear-app-"));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/page.jsx"), PAGE);
  const port = await freePort();
  const env = { TALKMAN_RUNNING: running, TALKMAN_PAGE_PORT: String(port), TALKMAN_STREAM: "0", TALKMAN_VOICE_HEAR: "1", TALKMAN_VOICE_LISTENER: STANDIN, TALKMAN_STANDIN_DIR: standin, TALKMAN_EAR_LINGER_MS: "300", ...more };
  const pi = await start({ cwd, script: GREET, env });
  open.push(async () => {
    await pi.stop();
    rmSync(cwd, { recursive: true, force: true });
  });
  await pi.prompt("/talkman");
  const at = `http://127.0.0.1:${port}`;
  // A page that follows its pi as the toolbar does.
  const page = watcher(at, ORIGIN);
  assert.ok(await page.joined(), "the page could not follow its pi");
  open.push(() => page.close());
  const told = page.told;
  return {
    pi,
    /** What the page's status panel says. */
    lines: () => page.lines.map((line) => line.text),
    footer: () => status(pi.records, "voice"),
    asked: () => pi.requests().length,
    told,
    /** What the page was last told of the listening. */
    shown: () => told.at(-1) ?? {},
    /** Follows the page again, as the toolbar does when the mode is switched on again. */
    rejoin: () => page.joined(),
    page: (type) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type }) }),
  };
}

test("a pi alone hears through the ear as it heard before, and the ear ends once the pi has gone", async () => {
  const room = shared();
  const one = await talkman(room);
  assert.ok(await eventually(() => one.footer() === "voice · listening"), one.footer());
  assert.ok(await eventually(() => existsSync(earFile(room.running))), "no ear was started");
  room.say("greet");
  assert.ok(await eventually(() => one.asked() === 1), "the words did not reach pi");
  await one.pi.stop();
  assert.ok(await eventually(() => !existsSync(earFile(room.running)), 3000), "the ear did not end");
});

test("words said once reach exactly one pi: the one started last, and the other plainly shows it is paused", async () => {
  const room = shared();
  const first = await talkman(room);
  const second = await talkman(room);
  assert.ok(await eventually(() => first.footer() === ELSEWHERE), `the first one's footer: ${first.footer()}`);
  assert.equal(second.footer(), "voice · listening");
  assert.ok(await eventually(() => first.shown().hearing === "off"), "the first one's page was not told it is not hearing");
  // One microphone, one model, for both.
  assert.equal(room.starts(), 1);
  room.say("greet");
  assert.ok(await eventually(() => second.asked() === 1));
  await pause(400);
  assert.equal(first.asked(), 0);
});

test("after the other's page says it is in front, the next words reach that one, and the one that lost the turn shows paused at once", async () => {
  const room = shared();
  const first = await talkman(room);
  const second = await talkman(room);
  assert.ok(await eventually(() => first.footer() === ELSEWHERE));
  await first.page("front");
  assert.ok(await eventually(() => first.footer() === "voice · listening"));
  assert.ok(await eventually(() => second.footer() === ELSEWHERE, 1000), `the second one's footer: ${second.footer()}`);
  assert.ok(await eventually(() => second.shown().hearing === "off", 1000));
  room.say("greet");
  assert.ok(await eventually(() => first.asked() === 1));
  await pause(400);
  assert.equal(second.asked(), 0);
  // And back.
  await second.page("front");
  assert.ok(await eventually(() => first.footer() === ELSEWHERE, 1000));
  room.say("greet");
  assert.ok(await eventually(() => second.asked() === 1));
  assert.equal(first.asked(), 1);
});

test("something typed at a pi takes the hearing for it", async () => {
  const room = shared();
  const first = await talkman(room);
  const second = await talkman(room);
  assert.ok(await eventually(() => first.footer() === ELSEWHERE));
  await first.pi.prompt("greet");
  assert.ok(await eventually(() => second.footer() === ELSEWHERE, 1000));
  room.say("greet");
  assert.ok(await eventually(() => first.asked() === 2));
  await pause(400);
  assert.equal(second.asked(), 0);
});

test("the one that hears, muted, hears nothing, and no other hears in its place; unmuted, it hears again", async () => {
  const room = shared();
  const first = await talkman(room);
  const second = await talkman(room);
  assert.ok(await eventually(() => first.footer() === ELSEWHERE));
  await second.page("voice");
  assert.ok(await eventually(() => second.footer() === "voice · off"));
  assert.ok(await eventually(() => room.state().paused === true), "the ear's listener was not paused");
  room.say("greet");
  await pause(500);
  assert.equal(first.asked() + second.asked(), 0);
  assert.deepEqual(room.state().dropped, ["greet"]);
  await second.page("voice");
  assert.ok(await eventually(() => second.footer() === "voice · listening"));
  room.say("greet");
  assert.ok(await eventually(() => second.asked() === 1));
  assert.equal(first.asked(), 0);
});

test("a Talkman that lost the turn while words were being heard does not show a voice when it hears again", async () => {
  const room = shared();
  const first = await talkman(room);
  const second = await talkman(room);
  assert.ok(await eventually(() => first.footer() === ELSEWHERE));
  room.say("half of a thought", { partial: true });
  assert.ok(await eventually(() => second.shown().speaking === true), "the voice was not shown");
  await first.page("front");
  assert.ok(await eventually(() => second.footer() === ELSEWHERE, 1000));
  assert.notEqual(second.shown().speaking, true, "the one that lost the turn still shows a voice");
  await second.page("front");
  assert.ok(await eventually(() => second.footer() === "voice · listening", 1000));
  await pause(300);
  assert.notEqual(second.shown().speaking, true, "a voice is shown that nobody is speaking");
});

// The microphone is off each time Talkman starts: the designer turns it on, with the page's microphone or /voice.
// These pis are started without TALKMAN_VOICE_START, which the shared helper sets for the tests above.
const OFF = { TALKMAN_VOICE_START: undefined };

test("a Talkman starts with its microphone off: no ear, the page shows it off, and /voice turns it on", async () => {
  const room = shared();
  const one = await talkman(room, OFF);
  assert.ok(await eventually(() => one.shown().hearing === "off"), `the page was told: ${JSON.stringify(one.shown())}`);
  assert.equal(one.footer(), "voice · off");
  await pause(500);
  assert.equal(existsSync(earFile(room.running)), false, "an ear was started");
  assert.equal(room.starts(), 0, "a microphone was opened");
  await one.pi.prompt("/voice");
  assert.ok(await eventually(() => one.footer() === "voice · listening"), one.footer());
  assert.ok(await eventually(() => existsSync(earFile(room.running))), "no ear was started");
  assert.ok(await eventually(() => one.shown().hearing === undefined), "the page was not told it hears");
  room.say("greet");
  assert.ok(await eventually(() => one.asked() === 1), "the words did not reach pi");
});

test("the page's microphone turns it on, and the mode switched off and on starts with it off again", async () => {
  const room = shared();
  const one = await talkman(room, OFF);
  assert.ok(await eventually(() => one.shown().hearing === "off"));
  await one.page("voice");
  assert.ok(await eventually(() => one.footer() === "voice · listening"), one.footer());
  await one.pi.prompt("/talkman");
  assert.ok(await eventually(() => one.footer() === undefined));
  await one.pi.prompt("/talkman");
  assert.ok(await eventually(() => one.footer() === "voice · off"), one.footer());
  assert.ok(await one.rejoin(), "the page could not follow its pi again");
  assert.ok(await eventually(() => one.shown().hearing === "off"), JSON.stringify(one.shown()));
  room.say("greet");
  await pause(400);
  assert.equal(one.asked(), 0);
});

test("a microphone that cannot be heard is off again on the page, and the page's panel says why, as pi's terminal does", async () => {
  const one = await talkman(shared(), { ...OFF, TALKMAN_STANDIN_FAIL: "microphone" });
  await one.page("voice");
  assert.ok(await eventually(() => one.lines().some((line) => line === "Talkman cannot hear: the stand-in was told to fail")), one.lines().join("\n"));
  assert.ok(await eventually(() => one.shown().hearing === "off"), JSON.stringify(one.shown()));
});

test("a second Talkman starting does not take the hearing from the first, nor does its page brought to the front", async () => {
  const room = shared();
  const first = await talkman(room, OFF);
  await first.pi.prompt("/voice");
  assert.ok(await eventually(() => first.footer() === "voice · listening"));
  const second = await talkman(room, OFF);
  assert.ok(await eventually(() => second.shown().hearing === "off"));
  await second.page("front");
  await pause(400);
  assert.equal(first.footer(), "voice · listening");
  assert.equal(second.footer(), "voice · off");
  room.say("greet");
  assert.ok(await eventually(() => first.asked() === 1), "the words did not reach the first");
  await pause(300);
  assert.equal(second.asked(), 0);
});
