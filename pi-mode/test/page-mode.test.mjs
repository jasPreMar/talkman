// The channel to the page, run through pi itself with the scripted stand-in: what a page is told as pi works.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { freePort, listen } from "./listen.mjs";
import { notices, start, status } from "./rpc.mjs";
import { talkmanHome } from "../../voice/home.mjs";

const PAGE = "export default function Page() {\n  return <main><h1>Welcome</h1></main>;\n}\n";
const ORIGIN = "http://localhost:3400";
const edit = (path, oldText, newText) => ({ name: "edit", arguments: { path, edits: [{ oldText, newText }] } });

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
  delete process.env.TALKMAN_PAGE_PORT;
  delete process.env.TALKMAN_SETTINGS;
});

/**
 * A small project with pi started in it, and the address its channel will have: a port of the test's own.
 * Drawing a change while it is typed is switched off here, so that a page is told of the edits alone,
 * whether or not a TypeScript can be found from the project. What a page is told of a change drawn early
 * is in stream-mode.test.mjs.
 */
async function project(script, options = {}) {
  const port = options.port ?? (await freePort());
  process.env.TALKMAN_PAGE_PORT = String(port);
  const cwd = mkdtempSync(join(tmpdir(), "talkman-pi-app-"));
  // The keys held to point are kept in a file of the test's own, never the person's.
  process.env.TALKMAN_SETTINGS = join(cwd, "talkman-settings.json");
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/page.jsx"), PAGE);
  writeFileSync(join(cwd, "src/button.jsx"), "export const Button = () => <button>Start</button>;\n");
  const pi = await start({ cwd, script, ...options, env: { TALKMAN_STREAM: "0", ...options.env } });
  open.push(async () => {
    await pi.stop();
    rmSync(cwd, { recursive: true, force: true });
  });
  return { pi, at: `http://127.0.0.1:${port}`, port, cwd };
}

/** Whether anything answers at the address. */
const answers = (at) => fetch(`${at}/talkman.js`).then((response) => response.status === 200, () => false);

/** Waits until something is so. */
async function eventually(test, ms = 5000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 25));
  }
}

test("with the mode off nothing listens for a page", async () => {
  const { pi, at } = await project([{ says: "hello", then: [{ text: "hi" }] }]);
  await pi.prompt("hello");
  assert.equal(await answers(at), false);
});

test("the channel is there while the mode is on, and gone when it is switched off", async () => {
  const { pi, at } = await project([]);
  await pi.prompt("/talkman");
  assert.equal(await answers(at), true);
  await pi.prompt("/talkman");
  assert.equal(await answers(at), false);
});

test("started in the mode, the channel is there from the start", async () => {
  const { at } = await project([], { args: ["--talkman"] });
  assert.equal(await eventually(() => answers(at)), true);
});

test("a page is told when pi starts working, the file being edited, and what changed when it is done", async () => {
  const { pi, at, cwd } = await project([{ says: "greet", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }]);
  const path = join(cwd, "src/page.jsx");
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  await pi.prompt("greet");
  assert.deepEqual(await page.next(), { working: true, file: null, line: null, at: null, tool: "point" });
  // Where the edit is: first from what the model means to replace, then from what the file shows was changed.
  assert.deepEqual(await page.next(), { tool: "point", working: true, file: "src/page.jsx", line: null, at: { path, lines: [[2, 2]], written: false } });
  assert.deepEqual(await page.next(), { tool: "point", working: true, file: "src/page.jsx", line: null, at: { path, lines: [[2, 2]], written: true } });
  assert.deepEqual(await page.next(), { tool: "point", working: false, file: null, line: "Changed src/page.jsx.", at: null, reset: true });
  page.close();
});

test("something asked while a run is under way: the page is told what the first part changed, and that pi is still working", async () => {
  const { pi, at } = await project(
    [
      { says: "greet", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }, { text: "" }] },
      { says: "and begin", then: [{ calls: [edit("src/button.jsx", "Start", "Begin")] }, { text: "" }] },
    ],
    { delay: 300 },
  );
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  await page.next();
  const started = pi.until((record) => record.type === "agent_start");
  const first = pi.prompt("greet");
  await started;
  await pi.prompt("and begin", { streamingBehavior: "followUp" });
  await first;
  const told = [];
  do told.push(await page.next());
  while (told.at(-1).working);
  assert.deepEqual(told.at(-1), { tool: "point", working: false, file: null, line: "Changed src/button.jsx.", at: null, reset: true });
  assert.ok(told.some((state) => state.working && state.line === "Changed src/page.jsx."), JSON.stringify(told));
});

test("a page is told of a change taken back", async () => {
  const { pi, at } = await project([{ says: "greet", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("greet");
  const page = await listen(`${at}/events`, ORIGIN);
  assert.deepEqual(await page.next(), { tool: "point", working: false, file: null, line: "Changed src/page.jsx.", at: null, reset: true });
  await pi.prompt("/undo");
  assert.deepEqual(await page.next(), { tool: "point", working: false, file: null, line: "Took back the last change: src/page.jsx.", at: null, redo: true });
  page.close();
});

test("a page that says undo has the last change taken back, and one that says redo has it put back; the page is told when there is something to put back", async () => {
  const { pi, at, cwd } = await project([{ says: "greet", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }]);
  const say = (type) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type }) });
  const file = () => readFileSync(join(cwd, "src/page.jsx"), "utf8");
  await pi.prompt("/talkman");
  await pi.prompt("greet");
  assert.match(file(), /Hello/);
  const page = await listen(`${at}/events`, ORIGIN);
  assert.deepEqual(await page.next(), { tool: "point", working: false, file: null, line: "Changed src/page.jsx.", at: null, reset: true });
  await say("undo");
  assert.deepEqual(await page.next(), { tool: "point", working: false, file: null, line: "Took back the last change: src/page.jsx.", at: null, redo: true });
  assert.match(file(), /Welcome/);
  await say("redo");
  assert.equal((await page.next()).redo, undefined);
  assert.match(file(), /Hello/);
  page.close();
});

test("a page that says reset has every change put back as it was at the start, and the page is told when there is something to reset", async () => {
  const { pi, at, cwd } = await project([
    { says: "greet", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] },
    { says: "begin", then: [{ calls: [edit("src/button.jsx", "Start", "Begin")] }] },
  ]);
  const say = (type) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type }) });
  const file = (path) => readFileSync(join(cwd, path), "utf8");
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  await pi.prompt("greet");
  await pi.prompt("begin");
  let told;
  do told = await page.next();
  while (told.working || told.line !== "Changed src/button.jsx.");
  assert.equal(told.reset, true);
  await say("reset");
  assert.deepEqual(await page.next(), { working: false, file: null, line: "Put everything back as it was at the start: src/page.jsx and src/button.jsx.", at: null, tool: "point" });
  assert.match(file("src/page.jsx"), /Welcome/);
  assert.match(file("src/button.jsx"), /Start/);
  await say("undo");
  assert.deepEqual(await page.next(), { tool: "point", working: false, file: null, line: "Took back the last change: src/page.jsx and src/button.jsx.", at: null, redo: true, reset: true });
  assert.match(file("src/page.jsx"), /Hello/);
  assert.match(file("src/button.jsx"), /Begin/);
  page.close();
});

const TAP = join(import.meta.dirname, "..", "..", "voice", "tap", "pretend.mjs");
const MODEL = process.env.TALKMAN_VOICE_MODEL ?? join(process.env.TALKMAN_VOICE_MODELS ?? join(talkmanHome(), "models"), "nemotron-560");
const deaf = !existsSync(join(import.meta.dirname, "..", "..", "voice", "node_modules", "sherpa-onnx-node")) || !existsSync(join(MODEL, "tokens.txt")) ? "the hearing is not set up: run `sh voice/setup.sh`" : false;

test("a page is told that the computer cannot be heard when nothing is there to tap it with", async () => {
  const { pi, at } = await project([], { env: { TALKMAN_VOICE_TAP: join(tmpdir(), "no-such-tap") } });
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  const told = await page.next();
  assert.equal(told.hearing, undefined);
  assert.equal("computer" in told, false);
  page.close();
});

test("a page is told while a voice is being heard, and that it is over when the voice goes quiet", { skip: deaf }, async () => {
  const { pi, at } = await project([], { env: { TALKMAN_VOICE_FILE: join(MODEL, "test_wavs", "0.wav") } });
  await pi.prompt("/talkman");
  const told = await listen(`${at}/events`, ORIGIN);
  let now;
  const seen = [];
  const until = Date.now() + 20_000;
  do {
    now = await told.next(20_000);
    seen.push(now.speaking);
  } while (!(seen.includes(true) && now.speaking === undefined) && Date.now() < until);
  assert.equal(seen.includes(true), true, "the page was not told a voice was heard");
  assert.equal(now.speaking, undefined, "the page was not told the voice was over");
  told.close();
});

test("a page is told when the computer is heard and when it is not, and a page that says computer switches it", { skip: deaf }, async () => {
  const { pi, at } = await project([], { env: { TALKMAN_VOICE_TAP: TAP } });
  const say = (type) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type }) });
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  // Not heard, and it could be.
  assert.equal((await page.next()).computer, "off");
  await say("computer");
  assert.equal((await page.next()).computer, "on");
  await say("computer");
  assert.equal((await page.next()).computer, "off");
  await pi.prompt("/voice computer");
  assert.equal((await page.next()).computer, "on");
  // Listening switched off stops the computer being heard with it, and the switch for it stays as it was set.
  await pi.prompt("/voice");
  const off = await page.next();
  assert.equal(off.hearing, "off");
  assert.equal(off.computer, "on");
  // Switched while nothing is listened to, it is only set: listening does not start.
  await say("computer");
  const set = await page.next();
  assert.deepEqual([set.hearing, set.computer], ["off", "off"]);
  await say("computer");
  assert.equal((await page.next()).computer, "on");
  // Listening again, the computer is heard again.
  await pi.prompt("/voice");
  const again = await page.next();
  assert.deepEqual([again.hearing, again.computer], [undefined, "on"]);
  page.close();
});

test("a page that says end has Talkman mode switched off but is not left: it is told Talkman rests, and a page that says start, or /talkman, has the mode on again", async () => {
  const { pi, at } = await project([]);
  const say = (type) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type }) });
  const until = async (test) => {
    let now;
    do now = await page.next();
    while (!test(now));
    return now;
  };
  await pi.prompt("/talkman");
  await pi.prompt("/point on");
  assert.equal(status(pi.records), "talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  assert.equal((await page.next()).resting, undefined);
  // Start does nothing while the mode is on.
  await say("start");
  await say("end");
  // Resting, the mode is off and nothing is pointed with; the page is still told.
  const resting = await until((now) => now.resting === true);
  assert.equal(resting.tool, "point");
  for (let tries = 0; tries < 100 && status(pi.records) !== undefined; tries++) await new Promise((done) => setTimeout(done, 20));
  assert.equal(status(pi.records), undefined);
  assert.match(notices(pi.records).join("\n"), /Talkman mode is off/);
  assert.equal(await answers(at), true);
  await say("start");
  await until((now) => now.resting === undefined);
  for (let tries = 0; tries < 100 && status(pi.records) !== "talkman"; tries++) await new Promise((done) => setTimeout(done, 20));
  assert.equal(status(pi.records), "talkman");
  // And from the terminal: /talkman while it rests is Talkman on again, and /talkman then leaves the page as it always did.
  await say("end");
  await until((now) => now.resting === true);
  for (let tries = 0; tries < 100 && status(pi.records) !== undefined; tries++) await new Promise((done) => setTimeout(done, 20));
  await pi.prompt("/talkman");
  await until((now) => now.resting === undefined);
  assert.equal(status(pi.records), "talkman");
  await pi.prompt("/talkman");
  await eventually(async () => !(await answers(at)));
  page.close();
});

test("a page is told when pi stops listening and when it listens again, and a page that says voice switches it", async () => {
  const { pi, at } = await project([]);
  const say = (type) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type }) });
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  // Listening, nothing is said of it.
  assert.equal((await page.next()).hearing, undefined);
  await pi.prompt("/voice");
  assert.equal((await page.next()).hearing, "off");
  await say("voice");
  assert.equal((await page.next()).hearing, undefined);
  await say("voice");
  assert.equal((await page.next()).hearing, "off");
  page.close();
});

test("a page that says hello is shown in pi's footer until it goes", async () => {
  const { pi, at } = await project([]);
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  await page.next();
  const said = await fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type: "hello", url: `${ORIGIN}/pricing?x=1` }) });
  assert.equal(said.status, 200);
  assert.equal(await eventually(() => status(pi.records, "talkman-page")), "page · localhost:3400");
  page.close();
  assert.equal(await eventually(() => status(pi.records, "talkman-page") === undefined), true);
});

test("the session's record says when a page joined and when the last one went", async () => {
  const home = mkdtempSync(join(tmpdir(), "talkman-pi-kept-"));
  open.push(() => rmSync(home, { recursive: true, force: true }));
  const { pi, at } = await project([{ says: "hello", then: [{ text: "hi" }] }], { home, session: true });
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  await page.next();
  await fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type: "hello", url: `${ORIGIN}/pricing?x=1` }) });
  await eventually(() => status(pi.records, "talkman-page"));
  page.close();
  await eventually(() => status(pi.records, "talkman-page") === undefined);
  await pi.prompt("hello");
  const kept = () =>
    readdirSync(home, { recursive: true })
      .filter((name) => String(name).endsWith(".jsonl") && String(name).includes("sessions"))
      .flatMap((name) => readFileSync(join(home, String(name)), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)))
      .filter((entry) => entry.customType === "talkman-page")
      .map((entry) => entry.data);
  assert.deepEqual(await eventually(() => (kept().length >= 2 ? kept() : null)), [{ pages: 1, page: "localhost:3400" }, { pages: 0 }]);
});

// What a second pi's own page is given is in apps-mode.test.mjs.
test("when another pi has the port, the mode works and says nothing of it: this pi answers on a port of its own", async () => {
  const first = await project([]);
  await first.pi.prompt("/talkman");
  const second = await project([{ says: "greet", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }], { port: first.port });
  const turned = await second.pi.prompt("/talkman");
  assert.doesNotMatch(notices(turned.records).join("\n"), /port|page/);
  const run = await second.pi.prompt("greet");
  assert.match(notices(run.records).join("\n"), /Changed src\/page\.jsx\./);
});

test("while the model is still typing an edit, a page is told the lines it is on, before the file is changed", async () => {
  const { pi, at, cwd } = await project([{ says: "greet", then: [{ calls: [edit("src/page.jsx", "<h1>Welcome</h1>", "<h1>Hello</h1>\n    <p>New</p>")] }] }], { typing: 40 });
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  await page.next();
  const run = pi.prompt("greet");
  let told;
  do told = await page.next();
  while (!told.at);
  assert.equal(told.file, "src/page.jsx");
  assert.deepEqual(told.at, { path: join(cwd, "src/page.jsx"), lines: [[2, 2]], written: false });
  assert.equal(readFileSync(join(cwd, "src/page.jsx"), "utf8"), PAGE);
  // Then the lines that were changed, and then nothing once the run is over.
  do told = await page.next();
  while (!told.at?.written);
  assert.deepEqual(told.at, { path: join(cwd, "src/page.jsx"), lines: [[2, 3]], written: true });
  assert.match(readFileSync(join(cwd, "src/page.jsx"), "utf8"), /Hello/);
  do told = await page.next();
  while (told.working);
  assert.equal(told.at, null);
  await run;
  page.close();
});

test("a whole file written is shown by the lines that changed, once it is written", async () => {
  const { pi, at, cwd } = await project([{ says: "greet", then: [{ calls: [{ name: "write", arguments: { path: "src/page.jsx", content: PAGE.replace("Welcome", "Hello") } }] }] }]);
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  await page.next();
  const run = pi.prompt("greet");
  const told = [];
  do told.push(await page.next());
  while (told.at(-1).working);
  assert.deepEqual(told.filter((state) => state.at).map((state) => state.at), [{ path: join(cwd, "src/page.jsx"), lines: [[2, 2]], written: true }]);
  await run;
  page.close();
});

test("an edit that could not be made leaves the page shown nowhere", async () => {
  const { pi, at } = await project([{ says: "greet", then: [{ calls: [edit("src/page.jsx", "Goodbye", "Hello")] }, { text: "" }] }]);
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  await page.next();
  const run = pi.prompt("greet");
  const told = [];
  do told.push(await page.next());
  while (told.at(-1).working);
  assert.deepEqual(told.filter((state) => state.at), []);
  await run;
  page.close();
});

const say = (at, said) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify(said) });
/** What the model was last asked: the words of the person, as it was given them. */
const asked = (pi) => {
  const users = pi.requests().at(-1).messages.filter((message) => message.role === "user");
  const content = users.at(-1).content;
  return typeof content === "string" ? content : content.map((part) => part.text ?? "").join("\n");
};
const BUTTON = { type: "pointed", tag: "button", text: "Start", component: "Button", file: "src/button.jsx", line: 1 };

test("/point on and /point off switch pointing, and a page is told", async () => {
  const { pi, at } = await project([]);
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  await pi.prompt("/point on");
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "inspect" });
  await pi.prompt("/point off");
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  page.close();
});

test("/point opens the recorder of keys on the page, and says where to press them", async () => {
  const { pi, at } = await project([]);
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  await page.next();
  const { records } = await pi.prompt("/point");
  assert.deepEqual(await page.next(), { tool: "point", working: false, file: null, line: null, at: null, recording: true });
  assert.match(notices(records).join("\n"), /on the page/);
  // /point again closes it.
  await pi.prompt("/point");
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  page.close();
});

test("/point with no page listening says so, and opens nothing", async () => {
  const { pi, at } = await project([]);
  await pi.prompt("/talkman");
  const { records } = await pi.prompt("/point");
  assert.match(notices(records).join("\n"), /No page/);
  const page = await listen(`${at}/events`, ORIGIN);
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  page.close();
});

test("keys saved on the page are kept in the settings file, and pi says which", async () => {
  const { pi, at, cwd } = await project([]);
  await pi.prompt("/talkman");
  const said = pi.until((record) => record.type === "extension_ui_request" && record.method === "notify" && /hold/i.test(record.message));
  await fetch(`${at}/keys`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ keys: [["AltLeft"], ["ControlLeft", "KeyD"]] }) });
  assert.match((await said).record.message, /AltLeft.*ControlLeft \+ KeyD/);
  assert.deepEqual(JSON.parse(readFileSync(join(cwd, "talkman-settings.json"), "utf8")).pointKeys, [["AltLeft"], ["ControlLeft", "KeyD"]]);
});

test("/point with the mode off says the mode is off, and switches nothing", async () => {
  const { pi, at } = await project([]);
  const { records } = await pi.prompt("/point");
  assert.match(notices(records).join("\n"), /Talkman mode/);
  assert.equal(await answers(at), false);
});

test("pointing switched from elsewhere is shown in pi", async () => {
  const { pi, at } = await project([]);
  await pi.prompt("/talkman");
  const shown = pi.until((record) => record.type === "extension_ui_request" && record.method === "setStatus" && record.statusKey === "talkman-point" && Boolean(record.statusText));
  await fetch(`${at}/point`, { method: "POST" });
  assert.match((await shown).record.statusText, /pointing/);
});

test("what is pointed at is told to the model with what is asked, and only while it is pointed at", async () => {
  const { pi, at } = await project([{ says: "bigger", then: [{ text: "" }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("/point on");
  await say(at, BUTTON);
  await pi.prompt("make this bigger");
  assert.equal(asked(pi), 'Pointed at: <button> "Start" in Button (src/button.jsx:1)\nmake this bigger');
  // Still pointed at, it is told again; let go, it is not.
  await pi.prompt("and bigger still");
  assert.match(asked(pi), /^Pointed at: <button> "Start"/);
  await say(at, { type: "pointed", none: true });
  await pi.prompt("bigger again");
  assert.equal(asked(pi), "bigger again");
});

test("every locked thing and what the pointer is over are told, and still just after the key is let go on the page", async () => {
  const { pi, at } = await project([{ says: "bigger", then: [{ text: "" }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("/point on");
  await say(at, { type: "pointed", all: [BUTTON, { tag: "h1", text: "Welcome" }, { tag: "p", hover: true }] });
  await pi.prompt("make these bigger");
  assert.equal(asked(pi), 'Pointed at: <button> "Start" in Button (src/button.jsx:1)\nPointed at: <h1> "Welcome"\nUnder the pointer: <p>\nmake these bigger');
  // The key is let go as the words end: they reach pi a moment later, and are still about what was pointed at.
  await fetch(`${at}/point`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ on: false }) });
  await pi.prompt("and bigger still");
  assert.match(asked(pi), /^Pointed at: <button> "Start".*\nPointed at: <h1> "Welcome"\nUnder the pointer: <p>\nand bigger still$/);
});

test("with pointing switched off, nothing is added to what is asked", async () => {
  const { pi, at } = await project([{ says: "bigger", then: [{ text: "" }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("/point on");
  await say(at, BUTTON);
  await pi.prompt("/point off");
  await pi.prompt("make this bigger");
  assert.equal(asked(pi), "make this bigger");
});

test("switching the mode off switches pointing off", async () => {
  const { pi, at } = await project([{ says: "bigger", then: [{ text: "" }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("/point on");
  await say(at, BUTTON);
  await pi.prompt("/talkman");
  await pi.prompt("/talkman");
  assert.deepEqual(await (await fetch(`${at}/pointed`)).json(), { pointing: false, pointed: [], line: null });
  await pi.prompt("make this bigger");
  assert.equal(asked(pi), "make this bigger");
});

// The status panel: a page is sent a line for what was asked and each thing pi did, when it happened.

/** The lines a page was sent, short, of these kinds. */
const linesOf = (page, kinds = ["asked", "pointed", "doing", "outcome", "model", "trouble"]) => page.lines.filter((line) => kinds.includes(line.kind)).map((line) => `${line.kind}: ${line.text}`);

test("the status panel is sent what was asked, each tool the model began, and what changed, in order", async () => {
  const { pi, at } = await project([{ says: "say hello", then: [{ calls: [{ name: "read", arguments: { path: "src/page.jsx" } }, { name: "grep", arguments: { pattern: "Welcome" } }] }, { calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }], { args: ["--talkman"] });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  await pi.prompt("say hello instead");
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(linesOf(page), ["asked: say hello instead", "doing: Reading src/page.jsx", "doing: Searching for Welcome", "doing: Editing src/page.jsx", "outcome: Changed src/page.jsx."]);
  assert.equal(page.lines.find((line) => line.kind === "outcome").ok, true);
  // Taking it back is said too, as what it is.
  await pi.prompt("/undo");
  await eventually(() => page.lines.filter((line) => line.kind === "outcome").length === 2);
  assert.equal(linesOf(page).at(-1), "outcome: Took back the last change: src/page.jsx.");
  assert.equal(page.lines.at(-1).ok, true);
  page.close();
});

test("words the model writes are sent as the model's, and that nothing changed is said from the files", async () => {
  const { pi, at } = await project([{ says: "is it good", then: [{ text: "It looks fine to me.\nI changed the heading." }] }], { args: ["--talkman"] });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  await pi.prompt("is it good?");
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(linesOf(page), ["asked: is it good?", "model: It looks fine to me. I changed the heading.", "outcome: Nothing changed."]);
  assert.equal(page.lines.find((line) => line.kind === "outcome").ok, undefined);
  page.close();
});

test("an edit that could not be made is said, not as a change; and what was pointed at is sent with what was asked", async () => {
  const { pi, at } = await project([{ says: "bigger", then: [{ calls: [edit("src/page.jsx", "Nowhere", "Hello")] }, { text: "" }] }], { args: ["--talkman"] });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  await fetch(`${at}/tool`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ tool: "inspect" }) });
  await say(at, { type: "pointed", all: [{ tag: "h1", text: "Welcome", file: "src/page.jsx", line: 2 }] });
  await pi.prompt("bigger");
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(linesOf(page), ["asked: bigger", 'pointed: Pointed at: <h1> "Welcome" (src/page.jsx:2)', "doing: Editing src/page.jsx", "outcome: Nothing changed. An edit to src/page.jsx could not be made."]);
  assert.equal(page.lines.find((line) => line.kind === "outcome").ok, undefined);
  page.close();
});

test("what the mode says in the terminal is sent as a notice, and so is a page that joins", async () => {
  const { pi, at } = await project([], { args: ["--talkman"] });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  await say(at, { type: "hello", url: `${ORIGIN}/pricing` });
  await pi.prompt("/point");
  await pi.prompt("/point");
  await eventually(() => page.lines.some((line) => line.text.startsWith("Press the keys")));
  const notices = linesOf(page, ["notice"]);
  assert.equal(notices.includes("notice: Page joined: localhost:3400"), true, notices.join("\n"));
  assert.equal(notices.some((line) => line.startsWith("notice: Press the keys to hold for pointing")), true, notices.join("\n"));
  // A command is not something asked of the model.
  assert.deepEqual(linesOf(page, ["asked"]), []);
  page.close();
});

test("a model that cannot be asked is said as trouble, with its reason", async () => {
  const { pi, at } = await project([{ says: "break", then: [{ fail: "The stand-in is out of order." }] }], { args: ["--talkman"] });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  await pi.prompt("break it");
  await eventually(() => page.lines.some((line) => line.kind === "trouble"));
  const trouble = linesOf(page, ["trouble"]);
  assert.equal(trouble.length >= 1, true, linesOf(page).join("\n"));
  assert.match(trouble[0], /^trouble: The model could not be asked: .*out of order/);
  page.close();
});

test("with the mode off nothing is kept of what is asked", async () => {
  const { pi, at } = await project([{ says: "hello", then: [{ text: "hi" }] }]);
  await pi.prompt("hello");
  await pi.prompt("/talkman");
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  await page.next();
  await new Promise((done) => setTimeout(done, 100));
  assert.deepEqual(linesOf(page), []);
  page.close();
});

// The model picker: the status panel offers the models that play the tiers, and a click picks one.

const MODELS = ["small", "middle", "large"];
const TIERS = { fast: { provider: "standin", model: "small", label: "Small" }, standard: { provider: "standin", model: "middle", label: "Middle" }, deep: { provider: "standin", model: "large" } };
const OFFERED = [{ id: "standin/middle", label: "Middle" }, { id: "standin/large", label: "large" }, { id: "standin/small", label: "Small" }];
const blue = [{ says: "blue", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }, { says: "slow", then: [{ text: "done" }] }];
/** A project whose tier settings name the stand-in's three models. */
async function picking(options = {}) {
  const tiers = join(mkdtempSync(join(tmpdir(), "talkman-tiers-")), "tiers.json");
  writeFileSync(tiers, JSON.stringify(options.tiers ?? TIERS));
  return project(options.script ?? blue, { models: MODELS, args: ["--talkman"], ...options, env: { TALKMAN_TIERS: tiers, ...options.env } });
}
/** What a page is told of the model, once that is so: each thing it is told is looked at in turn. */
async function modelIs(page, test) {
  for (;;) {
    const told = await page.next(5000);
    if (told.model && test(told.model)) return told.model;
  }
}

test("a fresh session in the mode starts on the model that plays the standard tier, and a page is told it and those offered", async () => {
  const { pi, at } = await picking({ model: null });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  assert.deepEqual(await modelIs(page, (model) => model.now === "standin/middle"), { now: "standin/middle", choices: OFFERED });
  await pi.prompt("make it blue");
  assert.deepEqual(pi.requests().map((request) => request.model), ["middle"]);
  page.close();
});

test("a model named when pi is started is left alone", async () => {
  const { pi, at } = await picking({ model: ["standin", "large"] });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  await modelIs(page, (model) => model.now === "standin/large");
  await pi.prompt("make it blue");
  assert.deepEqual(pi.requests().map((request) => request.model), ["large"]);
  page.close();
});

test("switched on later, the mode leaves the model as it is: only a session started in the mode begins on the standard tier's", async () => {
  // pi's own settings name the model it starts on, as a person's do.
  const home = mkdtempSync(join(tmpdir(), "talkman-pi-home-"));
  writeFileSync(join(home, "settings.json"), JSON.stringify({ defaultProvider: "standin", defaultModel: "large" }));
  const { pi, at } = await picking({ model: null, args: [], home });
  await pi.prompt("make it blue");
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  await modelIs(page, (model) => model.now === "standin/large");
  await pi.prompt("blue again");
  assert.deepEqual([...new Set(pi.requests().map((request) => request.model))], ["large"]);
  page.close();
});

test("a page picks a model: the next thing asked goes to it, the page is told, and the panel says so", async () => {
  const { pi, at } = await picking({ model: null });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  await modelIs(page, (model) => model.now === "standin/middle");
  // pi has done starting once it answers a command: until then it takes itself to be at work.
  await pi.prompt("/point off");
  await say(at, { type: "model", id: "standin/small" });
  assert.deepEqual(await modelIs(page, (model) => model.now === "standin/small"), { now: "standin/small", choices: OFFERED });
  await eventually(() => page.lines.some((line) => line.text === "Model: Small"));
  assert.equal(page.lines.some((line) => line.kind === "notice" && line.text === "Model: Small"), true, JSON.stringify(page.lines));
  await pi.prompt("make it blue");
  assert.deepEqual(pi.requests().map((request) => request.model), ["small"]);
  // One that is not offered is not picked.
  await say(at, { type: "model", id: "standin/other" });
  await say(at, { type: "model" });
  await new Promise((done) => setTimeout(done, 150));
  await pi.prompt("blue again");
  assert.equal(pi.requests().at(-1).model, "small");
  page.close();
});

test("a model in use that is not one of those offered is told to the page as one more", async () => {
  const { at } = await picking({ model: ["standin", "large"], tiers: { standard: TIERS.standard } });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  const model = await modelIs(page, (told) => told.now === "standin/large");
  assert.deepEqual(model.choices.map((one) => one.id), ["standin/middle", "standin/large"]);
  page.close();
});

test("a model picked while pi works is refused, and the panel says why", async () => {
  const { pi, at } = await picking({ model: null, delay: 600 });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  await modelIs(page, (model) => model.now === "standin/middle");
  const run = pi.prompt("slow one");
  await eventually(() => page.lines.some((line) => line.kind === "asked"));
  await say(at, { type: "model", id: "standin/large" });
  await eventually(() => page.lines.some((line) => /model can be changed when pi has finished/.test(line.text)));
  assert.equal(page.lines.some((line) => line.level === "warning" && /model can be changed when pi has finished/.test(line.text)), true, JSON.stringify(page.lines.map((line) => line.text)));
  await run;
  await pi.prompt("blue");
  assert.deepEqual(pi.requests().map((request) => request.model), ["middle", "middle"]);
  page.close();
});

// The pencil: a drawing a page sends is given to the model as one message, with its picture when the model takes pictures.

// The smallest picture there is: one red dot.
const SHOT = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const MARKS_DRAWN = [
  { how: "around", all: [{ tag: "h1", text: "Welcome", file: "src/page.jsx", line: 2 }] },
  { how: "on", all: [{ tag: "button", text: "Start", file: "src/button.jsx", line: 1 }] },
];
const DRAWN = "Notes are drawn on the page by hand, in white on what is dark and black on what is light. Do what they ask.";
const ONE = "The picture is the page with the notes.";
// The page without its notes, and the notes alone, told apart from the first by their kind.
const CLEAN = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDxyiiiv3E8w//Z";
const INK = "data:image/webp;base64,UklGRj4AAABXRUJQVlA4IDIAAADQAQCdASoBAAEAAUAmJaACdLoB+AADsAD+6SIf+8+fufP3Pn/Rn/+U/fI4/kcf/KBAAA==";
const SHAPES = [
  { kind: "ring", colour: "white", points: [[120, 340], [180, 320], [130, 345]] },
  { kind: "line", colour: "black", points: [[10, 20], [30, 40]] },
  { kind: "note", colour: "black", points: [[40, 200], [180, 200]], note: "make this bigger" },
];
const SHAPE_LINES = 'Where each note is, in the picture\'s pixels:\n1. A ring, white: 120,340 180,320 130,345\n2. A line, black: 10,20 30,40\n3. Written "make this bigger", black, from 40,200 to 180,200';
const LINES_DRAWN = 'Drawn around: <h1> "Welcome" (src/page.jsx:2)\nDrawn on: <button> "Start" (src/button.jsx:1)';
const THREE = "Pictures, in order: the page with the notes, the page without them, the notes alone.";
const draw = (at, sent) => fetch(`${at}/draw`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify(sent) });
/** What the model's service was last sent as the user's words: each part, a picture as its first letters. */
const lastAsked = (pi) => {
  const content = pi.requests().at(-1)?.messages.filter((message) => message.role === "user").at(-1)?.content;
  return (typeof content === "string" ? [{ type: "text", text: content }] : content ?? []).map((part) => (part.type === "text" ? part.text : part.image_url?.url.slice(0, 40)));
};
const noted = [{ says: "Notes", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }, { says: "slow", then: [{ text: "done" }] }];

test("a drawing is given to a model that takes pictures as one message: what to do, what was drawn over, and the picture", async () => {
  const { pi, at, cwd } = await project(noted, { args: ["--talkman"], pictures: true });
  await pi.prompt("/point off");
  const page = await listen(`${at}/events`, ORIGIN);
  assert.equal((await draw(at, { picture: SHOT, marks: MARKS_DRAWN })).status, 200);
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(lastAsked(pi), [`${DRAWN}\n${ONE}\nDrawn around: <h1> "Welcome" (src/page.jsx:2)\nDrawn on: <button> "Start" (src/button.jsx:1)`, SHOT.slice(0, 40)]);
  assert.match(readFileSync(join(cwd, "src/page.jsx"), "utf8"), /Hello/);
  assert.deepEqual(linesOf(page), ["asked: Sent a drawing.", 'pointed: Drawn around: <h1> "Welcome" (src/page.jsx:2)', 'pointed: Drawn on: <button> "Start" (src/button.jsx:1)', "doing: Editing src/page.jsx", "outcome: Changed src/page.jsx."]);
  page.close();
});

test("a drawing with the page without its notes and the notes alone gives the model all three pictures in order, and where each stroke is", async () => {
  const { pi, at } = await project(noted, { args: ["--talkman"], pictures: true });
  await pi.prompt("/point off");
  const page = await listen(`${at}/events`, ORIGIN);
  assert.equal((await draw(at, { picture: SHOT, clean: CLEAN, ink: INK, shapes: SHAPES, marks: MARKS_DRAWN })).status, 200);
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(lastAsked(pi), [`${DRAWN}\n${THREE}\n${SHAPE_LINES}\n${LINES_DRAWN}`, SHOT.slice(0, 40), CLEAN.slice(0, 40), INK.slice(0, 40)]);
  // The panel is told what was drawn over, and not where each stroke lies.
  assert.deepEqual(linesOf(page, ["asked", "pointed"]), ["asked: Sent a drawing.", ...LINES_DRAWN.split("\n").map((line) => `pointed: ${line}`)]);
  page.close();
});

test("a drawing whose page could not be pictured still gives the notes alone, and where each stroke is; a model that takes no pictures is given where they are", async () => {
  const { pi, at } = await project(noted, { args: ["--talkman"], pictures: true });
  await pi.prompt("/point off");
  const page = await listen(`${at}/events`, ORIGIN);
  await draw(at, { picture: null, clean: null, ink: INK, shapes: SHAPES, marks: MARKS_DRAWN });
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(lastAsked(pi), [`${DRAWN}\nThe picture is the notes alone.\n${SHAPE_LINES}\n${LINES_DRAWN}`, INK.slice(0, 40)]);
  page.close();
  const blind = await project(noted, { args: ["--talkman"] });
  await blind.pi.prompt("/point off");
  const other = await listen(`${blind.at}/events`, ORIGIN);
  await draw(blind.at, { picture: SHOT, clean: CLEAN, ink: INK, shapes: SHAPES, marks: [] });
  await eventually(() => other.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(lastAsked(blind.pi), [`Notes were drawn on the page.\n${SHAPE_LINES}`]);
  other.close();
});

test("a page that says stop while pi works stops what it is doing, as Escape in pi does, and Talkman stays on; said while pi waits, it does nothing", async () => {
  const { pi, at, cwd } = await project([{ says: "greet", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }], { delay: 1500 });
  const say = (type) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type }) });
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  await page.next();
  await say("stop");
  const asked = pi.prompt("greet");
  let now;
  do now = await page.next();
  while (!now.working);
  await say("stop");
  do now = await page.next();
  while (now.working);
  await asked.catch(() => {});
  assert.match(now.line, /^Stopped\./);
  assert.match(readFileSync(join(cwd, "src/page.jsx"), "utf8"), /Welcome/);
  assert.match(status(pi.records), /^talkman/);
  assert.equal(now.resting, undefined);
  page.close();
});

test("a page is told how much of the model's limit is used, when the service's reply says", async () => {
  const { pi, at } = await project([{ says: "say hello", then: [{ text: "hello" }] }], { headers: { "x-ratelimit-limit-tokens": "1000", "x-ratelimit-remaining-tokens": "400" } });
  await pi.prompt("/talkman");
  const page = await listen(`${at}/events`, ORIGIN);
  assert.equal((await page.next()).usage, undefined);
  await pi.prompt("say hello");
  let now;
  do now = await page.next();
  while (now.usage === undefined);
  assert.equal(now.usage, 0.6);
  page.close();
});

test("what is typed on the status panel's line is asked of pi as if typed in the terminal", async () => {
  const { pi, at, cwd } = await project([{ says: "say hello", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }], { args: ["--talkman"] });
  await pi.prompt("/point off");
  const page = await listen(`${at}/events`, ORIGIN);
  const say = (more) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type: "ask", ...more }) });
  await say({ text: "   " });
  await say({ text: 7 });
  await say({ text: " say hello " });
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(lastAsked(pi), ["say hello"]);
  assert.match(readFileSync(join(cwd, "src/page.jsx"), "utf8"), /Hello/);
  assert.equal(linesOf(page, ["asked"])[0], "asked: say hello");
  assert.equal(pi.requests().length >= 1 && linesOf(page, ["asked"]).length, 1);
  page.close();
});

test("comments sent from a page are given to the model as one message, each note with what it was left on", async () => {
  const { pi, at, cwd } = await project([{ says: "Comments", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }], { args: ["--talkman"] });
  await pi.prompt("/point off");
  const page = await listen(`${at}/events`, ORIGIN);
  const sent = await fetch(`${at}/comment`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ comments: [{ notes: ["make it friendlier", "and shorter"], all: [{ tag: "h1", text: "Welcome", file: "src/page.jsx", line: 2 }] }] }) });
  assert.equal(sent.status, 200);
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(lastAsked(pi), ['Comments were left on the page. Do what they ask.\nComment "make it friendlier" on: <h1> "Welcome" (src/page.jsx:2)\nComment "and shorter" on: <h1> "Welcome" (src/page.jsx:2)']);
  assert.match(readFileSync(join(cwd, "src/page.jsx"), "utf8"), /Hello/);
  assert.deepEqual(linesOf(page, ["asked", "pointed"]).slice(0, 3), ["asked: Sent 1 comment.", 'pointed: Comment "make it friendlier" on: <h1> "Welcome" (src/page.jsx:2)', 'pointed: Comment "and shorter" on: <h1> "Welcome" (src/page.jsx:2)']);
  page.close();
});

test("a drawing for a model that takes no pictures is given as what was drawn over, without one, and the panel says so", async () => {
  const { pi, at } = await project(noted, { args: ["--talkman"] });
  await pi.prompt("/point off");
  const page = await listen(`${at}/events`, ORIGIN);
  await draw(at, { picture: SHOT, marks: MARKS_DRAWN });
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(lastAsked(pi), ['Notes were drawn on the page.\nDrawn around: <h1> "Welcome" (src/page.jsx:2)\nDrawn on: <button> "Start" (src/button.jsx:1)']);
  assert.deepEqual(linesOf(page, ["asked", "notice", "pointed"]).filter((line) => !/^notice: (Page|Listening|Not listening)/.test(line)).slice(0, 3), ["asked: Sent a drawing.", "notice: This model takes no pictures. pi was told what was drawn over.", 'pointed: Drawn around: <h1> "Welcome" (src/page.jsx:2)']);
  page.close();
});

test("a drawing whose picture could not be taken goes without it and the panel says so; with nothing drawn over either, nothing is sent", async () => {
  const { pi, at } = await project(noted, { args: ["--talkman"], pictures: true });
  await pi.prompt("/point off");
  const page = await listen(`${at}/events`, ORIGIN);
  await draw(at, { picture: null, marks: [] });
  await eventually(() => page.lines.some((line) => line.kind === "notice" && /Nothing was sent/.test(line.text)));
  assert.equal(pi.requests().length, 0);
  assert.deepEqual(linesOf(page, ["asked"]), []);
  await draw(at, { picture: null, marks: MARKS_DRAWN });
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.match(lastAsked(pi)[0], /^Notes were drawn on the page\.\nDrawn around/);
  assert.equal(linesOf(page, ["notice"]).includes("notice: The picture could not be taken. pi was told what was drawn over."), true, linesOf(page, ["notice"]).join("\n"));
  page.close();
});

/** A page with ink on it, that sends its drawing each time it is asked for it. */
async function inkedPage(at, sent = { picture: SHOT, marks: MARKS_DRAWN }) {
  const page = await listen(`${at}/events`, ORIGIN);
  const ink = (on) => fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type: "ink", on }) });
  await ink(true);
  let answered = 0;
  const timer = setInterval(async () => {
    if (page.asks.length <= answered) return;
    const { n } = page.asks[answered++];
    // Sent, the ink is gone, as a real page's is.
    if ((await draw(at, { ...sent, asked: n })).ok) await ink(false);
  }, 20);
  // A test that fails before it closes the page is not kept waiting by this.
  timer.unref();
  return { ...page, close: () => (clearInterval(timer), page.close()) };
}
const helloed = [{ says: "say hello", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello")] }] }];
const ALONG = "Notes are drawn on the page by hand, in white on what is dark and black on what is light, and go with what is asked.";

test("what is asked while a page has ink goes as one message with the drawing: what was drawn over, the words, and the picture", async () => {
  const { pi, at, cwd } = await project(helloed, { args: ["--talkman"], pictures: true });
  await pi.prompt("/point off");
  const page = await inkedPage(at);
  await pi.prompt("make this say hello");
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(lastAsked(pi), [`${ALONG}\n${ONE}\n${LINES_DRAWN}\nmake this say hello`, SHOT.slice(0, 40)]);
  assert.match(readFileSync(join(cwd, "src/page.jsx"), "utf8"), /Hello/);
  assert.deepEqual(linesOf(page), ["asked: make this say hello", ...LINES_DRAWN.split("\n").map((line) => `pointed: ${line}`), "doing: Editing src/page.jsx", "outcome: Changed src/page.jsx."]);
  // The ink went with that: what is asked next goes by itself.
  await pi.prompt("say hello again");
  assert.deepEqual(lastAsked(pi), ["say hello again"]);
  page.close();
});

test("what is asked while a page has ink goes with all three pictures in order, and where each stroke is", async () => {
  const { pi, at } = await project([{ says: "say hello", then: [{ text: "done" }] }], { args: ["--talkman"], pictures: true });
  await pi.prompt("/point off");
  const page = await inkedPage(at, { picture: SHOT, clean: CLEAN, ink: INK, shapes: SHAPES, marks: MARKS_DRAWN });
  await pi.prompt("make this say hello");
  assert.deepEqual(lastAsked(pi), [`${ALONG}\n${THREE}\n${SHAPE_LINES}\n${LINES_DRAWN}\nmake this say hello`, SHOT.slice(0, 40), CLEAN.slice(0, 40), INK.slice(0, 40)]);
  // Carried over to the same words said on, all of it goes again.
  await pi.prompt("make this say hello and bigger");
  assert.deepEqual(lastAsked(pi), [`${ALONG}\n${THREE}\n${SHAPE_LINES}\n${LINES_DRAWN}\nmake this say hello and bigger`, SHOT.slice(0, 40), CLEAN.slice(0, 40), INK.slice(0, 40)]);
  page.close();
});

test("with ink, a model that takes no pictures is given what was drawn over with the words; a command is given nothing", async () => {
  const { pi, at } = await project(helloed, { args: ["--talkman"] });
  await pi.prompt("/point off");
  const page = await inkedPage(at);
  // A command is not something asked: the ink stays for what is.
  assert.deepEqual(page.asks, []);
  await pi.prompt("make this say hello");
  assert.deepEqual(lastAsked(pi), [`Notes were drawn on the page, and go with what is asked.\n${LINES_DRAWN}\nmake this say hello`]);
  assert.equal(page.asks.length, 1);
  page.close();
});

test("words asked again with more said, as a voice does when it goes on, carry the drawing the first had", async () => {
  const { pi, at } = await project([{ says: "say hello", then: [{ text: "done" }] }], { args: ["--talkman"], pictures: true });
  await pi.prompt("/point off");
  const page = await inkedPage(at);
  await pi.prompt("make this say hello");
  await pi.prompt("make this say hello and make it bigger");
  assert.deepEqual(lastAsked(pi), [`${ALONG}\n${ONE}\n${LINES_DRAWN}\nmake this say hello and make it bigger`, SHOT.slice(0, 40)]);
  // Other words do not.
  await pi.prompt("now say hello in red");
  assert.deepEqual(lastAsked(pi), ["now say hello in red"]);
  page.close();
});

test("words written on the page are given to the model with what they were written on", async () => {
  const { pi, at } = await project(noted, { args: ["--talkman"], pictures: true });
  await pi.prompt("/point off");
  const page = await listen(`${at}/events`, ORIGIN);
  await draw(at, { picture: SHOT, marks: [{ how: "on", note: "make this say Hello", all: MARKS_DRAWN[0].all }, { how: "on", note: "more room", all: [] }] });
  await eventually(() => page.lines.some((line) => line.kind === "outcome"));
  assert.deepEqual(lastAsked(pi), [`${DRAWN}\n${ONE}\nWritten "make this say Hello" on: <h1> "Welcome" (src/page.jsx:2)\nWritten on the page, on nothing of its own: "more room"`, SHOT.slice(0, 40)]);
  page.close();
});

test("a drawing sent while pi works is the next thing it does", async () => {
  const { pi, at, cwd } = await project(noted, { args: ["--talkman"], pictures: true, delay: 500 });
  await pi.prompt("/point off");
  const page = await listen(`${at}/events`, ORIGIN);
  const first = pi.prompt("slow please");
  await eventually(() => page.lines.some((line) => line.text === "slow please"));
  await draw(at, { picture: SHOT, marks: MARKS_DRAWN });
  await first;
  await eventually(() => /Hello/.test(readFileSync(join(cwd, "src/page.jsx"), "utf8")), 8000);
  assert.equal(lastAsked(pi).at(-1), SHOT.slice(0, 40));
  page.close();
});

// The effort selector: the status panel offers auto and the fixed efforts, and a click picks one.

/** What a page is told of the effort, once that is so. */
async function effortIs(page, test) {
  for (;;) {
    const told = await page.next(5000);
    if (told.effort && test(told.effort)) return told.effort;
  }
}
const JUDGED = { ...TIERS, judge: { module: join(dirname(fileURLToPath(import.meta.url)), "slow-judge.mjs"), within: 2000 } };

test("a page is told the effort and those offered, and picks auto or a fixed one: the next thing asked is thought about so", async () => {
  const { pi, at } = await picking({ tiers: JUDGED, model: ["standin", "middle"], args: ["--talkman", "--thinking", "high"], env: { JUDGE_MS: "20" } });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  assert.deepEqual(await effortIs(page, (effort) => effort.now === "high"), { now: "high", level: "high", choices: ["auto", "low", "medium", "high"] });
  await pi.prompt("/point off");
  await say(at, { type: "effort", level: "auto" });
  await effortIs(page, (effort) => effort.now === "auto");
  await pi.prompt("make it blue");
  // The test's judge takes this to be small.
  assert.deepEqual(pi.requests().map((request) => request.effort), ["low"]);
  assert.deepEqual(await effortIs(page, (effort) => effort.level === "low"), { now: "auto", level: "low", choices: ["auto", "low", "medium", "high"] });
  await say(at, { type: "effort", level: "medium" });
  await effortIs(page, (effort) => effort.now === "medium");
  await pi.prompt("blue again");
  assert.equal(pi.requests().at(-1).effort, "medium");
  // One that is no effort is not picked.
  await say(at, { type: "effort", level: "enormous" });
  await say(at, { type: "effort" });
  await new Promise((done) => setTimeout(done, 150));
  await pi.prompt("blue once more");
  assert.equal(pi.requests().at(-1).effort, "medium");
  page.close();
});

test("an effort in use that is not one of those offered is offered as one more, and pi's own change of effort is told", async () => {
  const { pi, at } = await picking({ model: ["standin", "middle"], args: ["--talkman", "--thinking", "minimal"] });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  assert.deepEqual(await effortIs(page, (effort) => effort.now === "minimal"), { now: "minimal", level: "minimal", choices: ["auto", "low", "medium", "high", "minimal"] });
  await pi.prompt("/effort low");
  await effortIs(page, (effort) => effort.now === "low" && effort.choices.length === 4);
  page.close();
});

test("a model the settings offer besides those that play the tiers is offered after them, and a page picks it", async () => {
  const { pi, at } = await picking({ model: null, tiers: { standard: TIERS.standard, fast: TIERS.fast, also: [{ provider: "standin", model: "large", label: "Large" }, { provider: "standin", model: "gone" }] } });
  await eventually(() => answers(at));
  const page = await listen(`${at}/events`, ORIGIN);
  // One pi does not know is not offered.
  const choices = [{ id: "standin/middle", label: "Middle" }, { id: "standin/small", label: "Small" }, { id: "standin/large", label: "Large" }];
  assert.deepEqual(await modelIs(page, (model) => model.now === "standin/middle"), { now: "standin/middle", choices });
  await pi.prompt("/point off");
  await say(at, { type: "model", id: "standin/large" });
  await modelIs(page, (model) => model.now === "standin/large");
  await pi.prompt("make it blue");
  assert.deepEqual(pi.requests().map((request) => request.model), ["large"]);
  page.close();
});
