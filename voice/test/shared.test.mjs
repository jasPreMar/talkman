// More than one pi listening at once, run through pi itself with the scripted stand-in, with no microphone: each
// listens at its door alone, and looks at the turn itself. Words said to all of them are taken only by the one
// whose turn it is. Here the words are posted at each pi's door and marked as the microphone's (`shared`), as if
// each had heard them. Through the ear, with a microphone, it is ear-pis.test.mjs.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { freePort, listen as follow } from "../../pi-mode/test/listen.mjs";
import { notices, start, status } from "../../pi-mode/test/rpc.mjs";

const PAGE = "export default function Page() {\n  return <main><h1>Welcome</h1></main>;\n}\n";
const GREET = [{ says: "greet", then: [{ calls: [{ name: "edit", arguments: { path: "src/page.jsx", edits: [{ oldText: "Welcome", newText: "Hello" }] } }] }] }];
const ORIGIN = "http://localhost:3400";
/** The footer of a Talkman that is listening while another hears: it says plainly that it is paused. */
const ELSEWHERE = "voice · paused · another Talkman hears";

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

async function eventually(test, ms = 5000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 25));
  }
}

/** A folder the pis of one test share, as the pis of one person share theirs. */
function shared() {
  const dir = mkdtempSync(join(tmpdir(), "talkman-running-"));
  open.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** An app with a pi in Talkman mode, listening. `say` posts words at its door as the microphone's, and gives what became of them. */
async function talkman(running) {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-shared-app-"));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/page.jsx"), PAGE);
  const port = await freePort();
  const pi = await start({ cwd, script: GREET, env: { TALKMAN_RUNNING: running, TALKMAN_PAGE_PORT: String(port), TALKMAN_STREAM: "0" } });
  open.push(async () => {
    await pi.stop();
    rmSync(cwd, { recursive: true, force: true });
  });
  const turned = await pi.prompt("/talkman");
  const address = new URL(notices(turned.records).join("\n").match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]+/)[0]);
  const at = `http://127.0.0.1:${port}`;
  return {
    pi,
    at,
    changed: () => readFileSync(join(cwd, "src/page.jsx"), "utf8").includes("Hello"),
    footer: () => status(pi.records, "voice"),
    say: async (text) => (await (await fetch(new URL(`/heard${address.search}`, address), { method: "POST", body: JSON.stringify({ text, shared: true }) })).json()).given,
    page: (type) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type }) }),
  };
}

/** Says the same words to every pi, as one microphone does, and gives what became of them at each. */
const everyone = (pis, text) => Promise.all(pis.map((one) => one.say(text)));

test("words said once, with two Talkmans listening, are taken by one: the one started last", async () => {
  const running = shared();
  const [first, second] = [await talkman(running), await talkman(running)];
  assert.ok(await eventually(() => first.footer() === ELSEWHERE), `the first one's footer: ${first.footer()}`);
  assert.equal(second.footer(), "voice · listening");
  const settled = second.pi.until((record) => record.type === "agent_settled");
  assert.deepEqual(await everyone([first, second], "greet"), ["elsewhere", "now"]);
  await settled;
  assert.deepEqual([first.changed(), second.changed()], [false, true]);
});

test("a page turned to takes the hearing for its own pi, and the page of the other is told it no longer hears", async () => {
  const running = shared();
  const [first, second] = [await talkman(running), await talkman(running)];
  const [pageOne, pageTwo] = [await follow(`${first.at}/events`, ORIGIN), await follow(`${second.at}/events`, ORIGIN)];
  assert.ok(await eventually(() => first.footer() === ELSEWHERE));
  assert.equal((await pageTwo.next()).hearing, undefined);
  let told;
  do told = await pageOne.next();
  while (told.hearing !== "off");
  await first.page("front");
  assert.equal((await pageOne.next()).hearing, undefined);
  assert.equal((await pageTwo.next()).hearing, "off");
  assert.equal(first.footer(), "voice · listening");
  const settled = first.pi.until((record) => record.type === "agent_settled");
  assert.deepEqual(await everyone([first, second], "greet"), ["now", "elsewhere"]);
  await settled;
  assert.deepEqual([first.changed(), second.changed()], [true, false]);
  pageOne.close();
  pageTwo.close();
});

test("something typed in a Talkman's terminal takes the hearing for it", async () => {
  const running = shared();
  const [first, second] = [await talkman(running), await talkman(running)];
  assert.ok(await eventually(() => first.footer() === ELSEWHERE));
  await first.pi.prompt("greet");
  assert.equal(first.footer(), "voice · listening");
  assert.ok(await eventually(() => second.footer() === ELSEWHERE));
  assert.deepEqual(await everyone([first, second], "greet again"), ["now", "elsewhere"]);
});

test("mute on one Talkman's page mutes that one, and changes nothing for the other", async () => {
  const running = shared();
  const [first, second] = [await talkman(running), await talkman(running)];
  assert.ok(await eventually(() => first.footer() === ELSEWHERE));
  // The second hears. Its page's mute stops it, and the first does not start hearing because of it.
  await second.page("voice");
  assert.ok(await eventually(() => second.footer() === "voice · off"));
  await new Promise((done) => setTimeout(done, 600));
  assert.equal(first.footer(), ELSEWHERE);
  assert.deepEqual(await first.say("greet"), "elsewhere");
  // A muted Talkman stays muted when its page is turned to.
  await second.page("front");
  await new Promise((done) => setTimeout(done, 400));
  assert.equal(second.footer(), "voice · off");
  // Unmuted, it hears again. And the first, turned to, hears in its place.
  await second.page("voice");
  assert.ok(await eventually(() => second.footer() === "voice · listening"));
  await first.page("front");
  assert.ok(await eventually(() => first.footer() === "voice · listening"));
  assert.ok(await eventually(() => second.footer() === ELSEWHERE));
});

test("the mute of a Talkman that is not the one hearing, pressed on its page, makes it the one that hears", async () => {
  const running = shared();
  const [first, second] = [await talkman(running), await talkman(running)];
  assert.ok(await eventually(() => first.footer() === ELSEWHERE));
  // Its page shows it as muted, so the button there unmutes: it is never switched off by it.
  await first.page("voice");
  assert.ok(await eventually(() => first.footer() === "voice · listening"));
  assert.ok(await eventually(() => second.footer() === ELSEWHERE));
});

test("when the Talkman that hears ends, the other hears", async () => {
  const running = shared();
  const [first, second] = [await talkman(running), await talkman(running)];
  assert.ok(await eventually(() => first.footer() === ELSEWHERE));
  await second.pi.stop();
  assert.ok(await eventually(() => first.footer() === "voice · listening"), `the footer: ${first.footer()}`);
  assert.equal(await first.say("greet"), "now");
});

test("words posted at a pi's door and not marked as the microphone's are that pi's own, whoever hears", async () => {
  const running = shared();
  const [first] = [await talkman(running), await talkman(running)];
  assert.ok(await eventually(() => first.footer() === ELSEWHERE));
  const address = new URL(notices(first.pi.records).join("\n").match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]+/)[0]);
  const given = (await (await fetch(new URL(`/heard${address.search}`, address), { method: "POST", body: JSON.stringify({ text: "greet" }) })).json()).given;
  assert.equal(given, "now");
});

test("a Talkman that was muted while it had the turn, and then ends, gives the turn up: the other hears", async () => {
  const running = shared();
  const [first, second] = [await talkman(running), await talkman(running)];
  assert.ok(await eventually(() => first.footer() === ELSEWHERE));
  await second.page("voice");
  assert.ok(await eventually(() => second.footer() === "voice · off"));
  await second.pi.prompt("/talkman");
  assert.ok(await eventually(() => first.footer() === "voice · listening"), `the footer: ${first.footer()}`);
});
