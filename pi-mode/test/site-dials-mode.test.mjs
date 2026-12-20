// The dials on a website (TALKMAN_SITE=1), run through pi itself with the scripted stand-in as both the
// main model and the dial agent: the switch, the dial agent after a change, a move as a step, versions, and
// the handoff. Never a real model.
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { freePort, listen } from "./listen.mjs";
import { notices, start } from "./rpc.mjs";

const EXTENSION = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
const SITE = "https://www.example.com/pricing";
const HOST = "www.example.com";
const FRESH = "/* Styles put over every page of this site. */\n";
const BIG = `${FRESH}h1 { font-size: 48px !important; }\n`;
const DIALLED = `${FRESH}h1 { font-size: var(--tm-title-size) !important; }\n`;
const GROUP = { id: "title", title: "Title", for: "make the title bigger", controls: { size: { type: "slider", var: "--tm-title-size", value: 48, min: 16, max: 96, step: 1, unit: "px" } } };
const DIALS = `${JSON.stringify([GROUP], null, 2)}\n`;
const edit = (path, oldText, newText) => ({ name: "edit", arguments: { path, edits: [{ oldText, newText }] } });
/** The main model's reply to `words`: the title made bigger. */
const bigger = (words = "make the title bigger") => ({ says: words, then: [{ calls: [edit(`${HOST}/tweaks.css`, FRESH, BIG)] }, { text: "" }] });
/** The dial agent's reply for `words`: the size made a var(), and its dial added. */
const dialsFor = (words, dials = DIALS) => ({ says: `The designer asked: ${words}`, then: [{ calls: [edit(`${HOST}/tweaks.css`, "48px", "var(--tm-title-size)"), edit(`${HOST}/dials.json`, "[]", dials.trimEnd())] }] });

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

async function eventually(test, ms = 20_000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 25));
  }
}

/** pi in site mode in a sites' folder of the test's own, a page of the site listening, and the dials on. */
async function dialling(script, { on = true } = {}) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "talkman-site-dials-")));
  const port = await freePort();
  const pi = await start({ cwd: dir, script, env: { TALKMAN_PAGE_PORT: String(port), TALKMAN_SITES: dir, TALKMAN_SITE: "1" } });
  open.push(async () => {
    await pi.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const at = `http://127.0.0.1:${port}`;
  const say = (said) => fetch(`${at}/say`, { method: "POST", headers: { Origin: EXTENSION }, body: JSON.stringify(said) });
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, EXTENSION);
  open.push(async () => page.close());
  await fetch(`${at}/site`, { method: "POST", headers: { Origin: EXTENSION }, body: JSON.stringify({ url: SITE }) });
  const told = [];
  const until = async (test, ms = 20_000) => {
    const end = Date.now() + ms;
    for (;;) {
      const found = told.find(test);
      if (found) return found;
      try {
        told.push(await page.next(Math.max(1, end - Date.now())));
      } catch {
        throw new Error(`Not told in ${ms} ms. Told: ${JSON.stringify(told)}`);
      }
    }
  };
  if (on) {
    await say({ type: "dials" });
    await until((state) => state.dials === "on");
  }
  const files = join(dir, HOST);
  const read = (name) => (existsSync(join(files, name)) ? readFileSync(join(files, name), "utf8") : null);
  const moved = (values) => fetch(`${at}/dials`, { method: "POST", headers: { Origin: EXTENSION }, body: JSON.stringify({ values }) });
  return { pi, dir, at, say, page, told, until, read, moved, files };
}

test("on a site the switch is on by hand: after a change the dial agent adds a dial, the page is sent it, and one undo takes both back", async () => {
  const words = "make the title bigger";
  const { pi, page, until, read } = await dialling([dialsFor(words), bigger(words)]);
  await pi.prompt(words);
  await until((state) => state.dials === "making");
  await until((state, i, all) => state.dials === "on" && all.some((one) => one.dials === "making"));
  assert.ok(await eventually(() => read("dials.json") === DIALS), `the dials file is ${read("dials.json")}`);
  assert.equal(read("tweaks.css"), DIALLED);
  // The page is sent the stylesheet with the var() and the dial that sets it.
  assert.ok(await eventually(() => page.tweaks.some((one) => one.css === DIALLED && one.dials.length === 1 && one.dials[0].controls.size.value === 48)));
  // The dial agent was given the site's rules, the stylesheet before and after, and the dials file as it is.
  const asked = pi.requests().find((request) => JSON.stringify(request.messages).includes(`The designer asked: ${words}`));
  assert.match(asked.messages[0].content, /You add dials to a live website/);
  assert.match(JSON.stringify(asked.messages), /File: www\.example\.com\/dials\.json/);
  // The request and its dial are one step.
  await pi.prompt("/undo");
  assert.equal(read("tweaks.css"), FRESH);
  assert.equal(read("dials.json"), null);
});

test("a dial agent whose dial does not start at the value it took the place of: nothing is written, and why is said", async () => {
  const words = "make the title bigger";
  const wrong = `${JSON.stringify([{ ...GROUP, controls: { size: { ...GROUP.controls.size, value: 60 } } }], null, 2)}\n`;
  // Asked to put it right twice, it writes the same each time.
  const agent = { says: `The designer asked: ${words}`, then: [dialsFor(words, wrong).then[0], { text: "" }, { text: "" }] };
  const { pi, until, read } = await dialling([agent, bigger(words)]);
  const before = pi.records.length;
  await pi.prompt(words);
  await until((state) => state.dials === "making");
  assert.ok(await eventually(() => notices(pi.records.slice(before)).some((line) => line.startsWith("No panel: the page would not look the same"))), JSON.stringify(notices(pi.records.slice(before))));
  assert.equal(read("tweaks.css"), BIG);
  assert.equal(read("dials.json"), null);
});

test("a move told is one step: the file holds the value, the line says it, and undo puts it back", async () => {
  const words = "make the title bigger";
  const { pi, page, read, moved, until } = await dialling([dialsFor(words), bigger(words)]);
  await pi.prompt(words);
  assert.ok(await eventually(() => read("dials.json") === DIALS));
  const before = pi.records.length;
  // Values the same as the file's are no move.
  await moved({ "talkman:title": { size: 48 } });
  assert.equal((await moved({ "talkman:title": { size: 56 } })).status, 200);
  assert.ok(await eventually(() => notices(pi.records.slice(before)).includes("Size 48 → 56")), JSON.stringify(notices(pi.records.slice(before))));
  assert.equal(JSON.parse(read("dials.json"))[0].controls.size.value, 56);
  assert.equal(notices(pi.records.slice(before)).length, 1);
  assert.ok(await eventually(() => page.tweaks.some((one) => one.dials[0]?.controls.size.value === 56)));
  await until((state) => state.line === "Size 48 → 56" && state.reset === true);
  await pi.prompt("/undo");
  assert.equal(JSON.parse(read("dials.json"))[0].controls.size.value, 48);
  assert.ok(notices(pi.records).includes("Took back: Size 56 → 48"));
  // The undo of a move tells the model nothing: no file it reads changed.
  await pi.prompt("/redo");
  assert.equal(JSON.parse(read("dials.json"))[0].controls.size.value, 56);
  assert.ok(notices(pi.records).includes("Put back: Size 48 → 56"));
});

test("with the dials off, a move is not taken, no dial agent is asked, and the dials file stays as it is", async () => {
  const words = "make the title bigger";
  const { pi, read, moved, say, until } = await dialling([dialsFor(words), bigger(words)]);
  await pi.prompt(words);
  assert.ok(await eventually(() => read("dials.json") === DIALS));
  await say({ type: "dials" });
  await until((state) => state.dials === undefined);
  await moved({ "talkman:title": { size: 70 } });
  await new Promise((done) => setTimeout(done, 300));
  assert.equal(read("dials.json"), DIALS);
  assert.equal(read("tweaks.css"), DIALLED);
});

test("the main agent writes a plain value where a dial was: the dial goes in the same step, and undo brings both back", async () => {
  const words = "make the title bigger";
  const plain = `${FRESH}h1 { font-size: 30px !important; }\n`;
  const { pi, read } = await dialling([dialsFor(words), bigger(words), { says: "exactly 30px", then: [{ calls: [edit(`${HOST}/tweaks.css`, DIALLED, plain)] }, { text: "" }] }]);
  await pi.prompt(words);
  assert.ok(await eventually(() => read("dials.json") === DIALS));
  await pi.prompt("make the title exactly 30px");
  assert.equal(read("tweaks.css"), plain);
  assert.deepEqual(JSON.parse(read("dials.json")), []);
  await pi.prompt("/undo");
  assert.equal(read("tweaks.css"), DIALLED);
  assert.equal(read("dials.json"), DIALS);
});

test("what is said of the dials is passed to the dial agent, which may clear them out", async () => {
  const words = "make the title bigger";
  const clear = { says: "About the dials themselves, the designer said: clear out the dials", then: [{ calls: [edit(`${HOST}/tweaks.css`, "var(--tm-title-size)", "48px"), edit(`${HOST}/dials.json`, DIALS.trimEnd(), "[]")] }] };
  const main = { says: "clear out the dials", then: [{ calls: [{ name: "dials", arguments: { request: "clear out the dials" } }] }, { text: "" }] };
  const { pi, read } = await dialling([clear, dialsFor(words), main, bigger(words)]);
  await pi.prompt(words);
  assert.ok(await eventually(() => read("dials.json") === DIALS));
  await pi.prompt("clear out the dials");
  assert.ok(await eventually(() => read("dials.json")?.trim() === "[]"), read("dials.json"));
  assert.equal(read("tweaks.css"), BIG);
});

test("+ makes a version from the site's files as they are; a change in it, then selecting the first, moves all three files back", async () => {
  const words = "make the title bigger";
  const red = `${DIALLED}h1 { color: red !important; }\n`;
  const { pi, say, read, until, at } = await dialling([dialsFor(words), bigger(words), { says: "make it red", then: [{ calls: [edit(`${HOST}/tweaks.css`, DIALLED, red)] }, { text: "" }] }]);
  await pi.prompt(words);
  assert.ok(await eventually(() => read("dials.json") === DIALS));
  await say({ type: "version", name: "V2" });
  await until((state) => state.version === 2 && state.versions?.length === 2);
  await pi.prompt("make it red");
  await new Promise((done) => setTimeout(done, 300));
  assert.equal(read("tweaks.css"), red);
  const handoff = await (await fetch(`${at}/handoff`, { headers: { Origin: EXTENSION } })).text();
  assert.match(handoff, /overrides that Talkman put over the live site/);
  assert.match(handoff, /In "V1":\n {4}1\. "make the title bigger"\n {2}In "V2" \(this version\):\n {4}2\. "make it red"/);
  assert.match(handoff, /\+ h1 \{ font-size: 48px !important; \}\n {4}\+ h1 \{ color: red !important; \}/);
  assert.match(handoff, /Title \(www\.example\.com\), for "make the title bigger":\n {4}size: 48px \(--tm-title-size\)/);
  await moved(at, { "talkman:title": { size: 60 } });
  assert.ok(await eventually(() => JSON.parse(read("dials.json"))[0].controls.size.value === 60));
  await say({ type: "select", id: 1 });
  await until((state) => state.version === 1);
  assert.ok(await eventually(() => read("tweaks.css") === DIALLED && read("dials.json") === DIALS), read("dials.json"));
  // Reset in V2 goes back to where it started: the dial at 48 and no red.
  await say({ type: "select", id: 2 });
  assert.ok(await eventually(() => read("tweaks.css") === red));
  await say({ type: "reset" });
  assert.ok(await eventually(() => read("tweaks.css") === DIALLED && read("dials.json") === DIALS));
});

const moved = (at, values) => fetch(`${at}/dials`, { method: "POST", headers: { Origin: EXTENSION }, body: JSON.stringify({ values }) });
