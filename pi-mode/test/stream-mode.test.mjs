// A change is written to the file while the model is still typing it, run through pi itself with the scripted
// stand-in typing its tool calls a few characters at a time. That is how the mode is: nothing is asked for
// here but the mode, and TALKMAN_STREAM=0 switches it off.
import assert from "node:assert/strict";
import { closeSync, existsSync, fstatSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { delimiter } from "node:path";
import { freePort, listen, watcher } from "./listen.mjs";
import { notices, PACKAGE, start, status } from "./rpc.mjs";
import { app, noTypescript, TYPESCRIPT } from "./typescript.mjs";

const skip = noTypescript;
const ts = TYPESCRIPT ? createRequire(import.meta.url)(TYPESCRIPT) : null;
const parses = (text) => ts.createSourceFile("page.tsx", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX).parseDiagnostics.length === 0;

const PAGE = `export default function Page() {\n  return (\n    <main className="p-8">\n      <h1>Welcome</h1>\n    </main>\n  );\n}\n`;
const OLD = `      <h1>Welcome</h1>`;
const ITEMS = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth"];
const NEW = `${OLD}\n      <ul className="mt-4 space-y-2">\n${ITEMS.map((item) => `        <li className="rounded border p-2">${item} thing to do</li>`).join("\n")}\n      </ul>`;
const LISTED = PAGE.replace(OLD, NEW);
const ORIGIN = "http://localhost:3400";
const adds = [{ says: "add a list", then: [{ edit: { path: "app/page.tsx", oldText: OLD, newText: NEW } }, { text: "" }] }];

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

/**
 * pi with a page open beside it, as the designer has: a change is drawn early only while a page is
 * listening that would say when it fails. The page here draws at once and never fails (`page` says how it is
 * otherwise, and `page: false` is no page at all). It listens from when the mode is switched on.
 */
async function withPage(pi, at, how, args = []) {
  if (how === false) return { pi, page: null };
  const page = watcher(at, ORIGIN, how);
  open.push(async () => page.close());
  const prompt = async (message, more) => {
    const result = await pi.prompt(message, more);
    if (message === "/talkman") await page.join();
    return result;
  };
  if (args.includes("--talkman")) await page.joined();
  return { pi: { ...pi, prompt }, page };
}

/**
 * An app with TypeScript in it, and pi started there with nothing set: changes are drawn early. `stream: false`
 * switches that off. The stand-in types slowly enough for several early writes. `env` may be a function of the
 * app's folder.
 */
async function project(script, { stream = true, files = {}, typescript = true, env = {}, page: how, ...options } = {}) {
  const port = await freePort();
  const cwd = app({ "app/page.tsx": PAGE, ...files }, { typescript });
  const started = await start({ cwd, script, typing: 30, env: { TALKMAN_PAGE_PORT: String(port), TALKMAN_STREAM: stream ? undefined : "0", TALKMAN_EDIT: undefined, ...(typeof env === "function" ? env(cwd) : env) }, ...options });
  open.push(async () => {
    await started.stop();
    rmSync(cwd, { recursive: true, force: true });
  });
  const at = `http://127.0.0.1:${port}`;
  const { pi, page } = await withPage(started, at, how, options.args);
  const read = (path) => (existsSync(join(cwd, path)) ? readFileSync(join(cwd, path), "utf8") : null);
  return { pi, page, cwd, read, file: join(cwd, "app/page.tsx"), at };
}

/** Another pi started in an app that is already there, with a page port of its own. It is stopped before the app is taken away. */
async function again(cwd, script = [], { env = {}, page: how, ...options } = {}) {
  const port = await freePort();
  const started = await start({ cwd, script, typing: 30, env: { TALKMAN_PAGE_PORT: String(port), TALKMAN_STREAM: undefined, TALKMAN_EDIT: undefined, ...env }, ...options });
  open.push(async () => started.stop());
  return (await withPage(started, `http://127.0.0.1:${port}`, how, options.args)).pi;
}

/** The records kept beside of what files truly hold. */
const onRecord = (cwd) => (beside(cwd) ?? []).filter((name) => name.endsWith(".held"));

/**
 * Reads a file every few milliseconds until told to stop, and gives each thing it held, in order. Null is
 * "not there". `seen.files` says for each which file on the disk held it: a file put in place whole is
 * another file under the same name, and one written over is the same file.
 *
 * The file that held what was last seen is kept open until something else is seen. A disk gives a file's
 * number to the next file made once the file is gone, and a state too short-lived to be seen frees one: two
 * files under one number would pass for one file written over.
 */
function watch(file) {
  const seen = Object.assign([], { files: [] });
  let held = null;
  const letGo = () => {
    if (held !== null) closeSync(held);
    held = null;
  };
  const look = () => {
    let text = null;
    let which = null;
    let now = null;
    try {
      now = openSync(file, "r");
      which = fstatSync(now).ino;
      text = readFileSync(now, "utf8");
    } catch {
      // Not there.
    }
    if (seen.length && seen[seen.length - 1] === text) {
      if (now !== null) closeSync(now);
      return;
    }
    seen.push(text);
    seen.files.push(which);
    letGo();
    held = now;
  };
  look();
  const timer = setInterval(look, 3);
  // A test that fails before it stops watching must still end: the watching is stopped with the rest of what a test opened.
  open.push(async () => {
    clearInterval(timer);
    letGo();
  });
  return () => {
    clearInterval(timer);
    // One last look: the reply can be over before the timer next fires.
    look();
    letGo();
    return seen;
  };
}

/** Whether every change that was watched came as another file under the name: none was made by writing over the file there. */
const whole = (seen) => seen.files.every((which, n) => n === 0 || which !== seen.files[n - 1]);

/** Waits until something is so. */
async function eventually(test, ms = 10_000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 3));
  }
}

/** Listens as a page does while `ask` runs, and gives every state it was told, in order. */
async function told(at, ask) {
  const page = await listen(`${at}/events`, ORIGIN);
  open.push(async () => page.close());
  const asked = ask();
  const states = [];
  for (;;) {
    const state = await page.next();
    states.push(state);
    if (states.length > 3 && !state.working) break;
  }
  await asked;
  return states;
}

/** Whether a notice is about changes being drawn early, or not being. */
const aboutDrawing = (line) => /TypeScript|TALKMAN_STREAM|while they are typed/.test(line);

/** What was left in the folder early writes are made beside in. */
const beside = (cwd) => (existsSync(join(cwd, "node_modules/.cache/talkman")) ? readdirSync(join(cwd, "node_modules/.cache/talkman")) : null);

test("while the model types an edit the file grows, every state of it parses, and it ends as pi's own edit leaves it", { skip }, async () => {
  const { pi, cwd, file } = await project(adds);
  await pi.prompt("/talkman");
  const stop = watch(file);
  const { records } = await pi.prompt("add a list");
  const seen = stop();
  assert.equal(readFileSync(file, "utf8"), LISTED);
  const between = seen.filter((text) => text !== PAGE && text !== LISTED);
  assert.ok(between.length >= 3, `the file was seen in ${between.length} states on the way`);
  for (const text of between) assert.ok(parses(text), `a state on the way does not parse:\n${text}`);
  // Each state on the way holds the list so far: the items come one after another.
  const items = between.map((text) => (text.match(/<li /g) ?? []).length);
  assert.deepEqual([...items].sort((a, b) => a - b), items);
  assert.ok(items.at(-1) >= 3, `${items.at(-1)} items were there before the edit was made`);
  // The file is never found empty or cut short: each write is put in place whole, pi's own at the end too.
  assert.ok(seen.every((text) => text?.endsWith("}\n")), "the file was seen half written");
  assert.ok(whole(seen), "a write was made over the file that was there");
  assert.deepEqual(notices(records), ["Changed app/page.tsx."]);
  assert.deepEqual(beside(cwd), [], "nothing is left of the writes beside");
});

test("with TALKMAN_STREAM=0 nothing is written before pi's own edit, and nothing is kept beside the app's files", { skip }, async () => {
  const { pi, cwd, file } = await project(adds, { stream: false });
  await pi.prompt("/talkman");
  const stop = watch(file);
  const { records } = await pi.prompt("add a list");
  // pi's own write empties the file before it fills it, so a reader can catch it empty for a moment:
  // that is how it is without this, and not what this test is about.
  assert.deepEqual([...new Set(stop().filter((text) => text !== ""))], [PAGE, LISTED]);
  assert.equal(beside(cwd), null);
  assert.deepEqual(notices(records), ["Changed app/page.tsx."]);
});

test("for websites (TALKMAN_SITE=1) nothing is written before pi's own edit", { skip }, async () => {
  // The app is the sites' folder: a pi in site mode writes nowhere else.
  const { pi, cwd, file } = await project(adds, { env: (cwd) => ({ TALKMAN_SITE: "1", TALKMAN_SITES: cwd }) });
  await pi.prompt("/talkman");
  const stop = watch(file);
  await pi.prompt("add a list");
  assert.deepEqual([...new Set(stop().filter((text) => text !== ""))], [PAGE, LISTED]);
  assert.equal(beside(cwd), null);
});

test("TALKMAN_STREAM=1 is the same as nothing set: the change is drawn early", { skip }, async () => {
  const { pi, file } = await project(adds, { env: { TALKMAN_STREAM: "1" } });
  const switched = await pi.prompt("/talkman");
  const stop = watch(file);
  await pi.prompt("add a list");
  assert.ok(stop().filter((text) => text !== PAGE && text !== LISTED).length >= 3, "the edit was not drawn early");
  assert.deepEqual(notices(switched.records).filter(aboutDrawing), [], "there is nothing to say of it");
});

test("with the mode switched off again nothing is written early: the tools are pi's own", { skip }, async () => {
  const { pi, cwd, file } = await project(adds);
  await pi.prompt("/talkman");
  await pi.prompt("/talkman");
  const stop = watch(file);
  await pi.prompt("add a list");
  assert.deepEqual([...new Set(stop().filter((text) => text !== ""))], [PAGE, LISTED]);
  assert.equal(beside(cwd), null);
});

const HELLO = `      <h1>Hello</h1>\n      <p>One more line</p>\n      <p>And another</p>`;
const byLine = [{ says: "say hello", then: [{ calls: [{ name: "read", arguments: { path: "app/page.tsx" } }] }, { calls: [{ name: "edit", arguments: { path: "app/page.tsx", edits: [{ from: 4, to: 4, text: HELLO }] } }] }, { text: "" }] }];

test("it does not go with the edit by line: with TALKMAN_EDIT=lines nothing is written early, and nothing is said of it", { skip }, async () => {
  const { pi, cwd, file } = await project(byLine, { env: { TALKMAN_EDIT: "lines" } });
  await pi.prompt("/talkman");
  const stop = watch(file);
  await pi.prompt("say hello");
  assert.deepEqual([...new Set(stop().filter((text) => text !== ""))], [PAGE, PAGE.replace(OLD, HELLO)]);
  assert.equal(beside(cwd), null);
  assert.deepEqual(notices(pi.records).filter(aboutDrawing), []);
});

test("asked for by name together with the edit by line, it says once that nothing is drawn early", { skip }, async () => {
  const { pi, file } = await project([], { env: { TALKMAN_EDIT: "lines", TALKMAN_STREAM: "1" } });
  await pi.prompt("/talkman");
  await pi.prompt("/talkman");
  await pi.prompt("/talkman");
  assert.equal(notices(pi.records).filter((line) => /TALKMAN_STREAM/.test(line)).length, 1);
  assert.equal(readFileSync(file, "utf8"), PAGE);
});

test("started in the mode, a change is drawn early from the first one", { skip }, async () => {
  const { pi, file } = await project(adds, { args: ["--talkman"] });
  const stop = watch(file);
  await pi.prompt("add a list");
  assert.ok(stop().filter((text) => text !== PAGE && text !== LISTED).length >= 3, "the edit was not drawn early");
});

test("undo takes back the whole change, to the file as it was before anything was written early", { skip }, async () => {
  const { pi, file } = await project(adds);
  await pi.prompt("/talkman");
  await pi.prompt("add a list");
  assert.equal(readFileSync(file, "utf8"), LISTED);
  const undone = await pi.prompt("/undo");
  assert.equal(readFileSync(file, "utf8"), PAGE);
  assert.deepEqual(notices(undone.records), ["Took back the last change: app/page.tsx."]);
  await pi.prompt("/redo");
  assert.equal(readFileSync(file, "utf8"), LISTED);
});

test("a run stopped while its edit is being typed leaves the file as it was, and is no step", { skip }, async () => {
  const { pi, file } = await project(
    [
      { says: "more room", then: [{ edit: { path: "app/page.tsx", oldText: "p-8", newText: "p-12" } }, { text: "" }] },
      ...adds,
    ],
    { typing: 60 },
  );
  await pi.prompt("/talkman");
  await pi.prompt("more room");
  const roomy = PAGE.replace("p-8", "p-12");
  const running = pi.prompt("add a list");
  assert.ok(await eventually(() => readFileSync(file, "utf8") !== roomy), "something was written early");
  const undone = await pi.prompt("/undo");
  await running;
  assert.equal(readFileSync(file, "utf8"), roomy);
  assert.deepEqual(notices(undone.records).slice(-1), ["Stopped before it changed anything."]);
  // The change before it is still the last step.
  await pi.prompt("/undo");
  assert.equal(readFileSync(file, "utf8"), PAGE);
});

test("an edit that cannot be made leaves the file as it was, though part of it was written early", { skip }, async () => {
  const bad = { name: "edit", arguments: { path: "app/page.tsx", edits: [{ oldText: OLD, newText: NEW }, { oldText: "      <h2>Not in the file</h2>", newText: "      <h2>Here</h2>" }] } };
  const { pi, file } = await project([{ says: "add a list", then: [{ calls: [bad] }, { text: "" }] }]);
  await pi.prompt("/talkman");
  const stop = watch(file);
  const { records } = await pi.prompt("add a list");
  const seen = stop();
  assert.equal(readFileSync(file, "utf8"), PAGE);
  assert.ok(seen.some((text) => text !== PAGE), "something was written early");
  assert.deepEqual(notices(records), ["Nothing changed. An edit to app/page.tsx could not be made."]);
});

const CARD = `export function Card() {\n  return (\n    <section className="rounded border p-4">\n      <h2>Today</h2>\n      <p>Nothing planned yet</p>\n      <p>Add something to begin</p>\n    </section>\n  );\n}\n`;
const WITH_CARD = PAGE.replace(OLD, `${OLD}\n      <Card />`).replace("export default", `import { Card } from "../parts/card";\n\nexport default`);
const card = { name: "write", arguments: { path: "parts/card.tsx", content: CARD } };
const uses = { name: "edit", arguments: { path: "app/page.tsx", edits: [{ oldText: "export default", newText: `import { Card } from "../parts/card";\n\nexport default` }, { oldText: OLD, newText: `${OLD}\n      <Card />` }] } };

test("a new file is drawn as it is written, in a folder made for it, and the page that uses it follows", { skip }, async () => {
  const { pi, cwd, read, file } = await project([{ says: "add a card", then: [{ calls: [card, uses] }, { text: "" }] }]);
  await pi.prompt("/talkman");
  const stop = watch(join(cwd, "parts/card.tsx"));
  const stopPage = watch(file);
  const { records } = await pi.prompt("add a card");
  const seen = stop();
  const page = stopPage();
  assert.equal(read("parts/card.tsx"), CARD);
  assert.equal(read("app/page.tsx"), WITH_CARD);
  const between = seen.filter((text) => text !== null && text !== CARD);
  assert.ok(between.length >= 2, `the new file was seen in ${between.length} states on the way`);
  for (const text of between) assert.ok(text.trim() && parses(text), `the new file held this on the way:\n${text}`);
  for (const text of page) assert.ok(parses(text));
  assert.deepEqual(notices(records), ["Changed app/page.tsx. Made parts/card.tsx."]);
  // One step: undo puts the page back and takes the new file away.
  await pi.prompt("/undo");
  assert.equal(read("app/page.tsx"), PAGE);
  assert.equal(read("parts/card.tsx"), null);
});

test("a new file half written when the run is stopped is taken away, with the folder made for it", { skip }, async () => {
  const { pi, cwd, read } = await project([{ says: "add a card", then: [{ calls: [card] }, { text: "" }] }], { typing: 60 });
  await pi.prompt("/talkman");
  const running = pi.prompt("add a card");
  assert.ok(await eventually(() => read("parts/card.tsx") !== null), "the new file was written early");
  await pi.prompt("/undo");
  await running;
  assert.equal(existsSync(join(cwd, "parts")), false);
});

test("a reply that also looks at a file is not drawn early: what was written is taken back before any tool runs", { skip }, async () => {
  const looks = { name: "read", arguments: { path: "app/layout.tsx" } };
  const edit = { name: "edit", arguments: { path: "app/page.tsx", edits: [{ oldText: OLD, newText: NEW }] } };
  const { pi, file, at } = await project([{ says: "add a list", then: [{ calls: [edit, looks] }, { text: "" }] }], { files: { "app/layout.tsx": "export default function Layout({ children }) {\n  return children;\n}\n" } });
  await pi.prompt("/talkman");
  const stop = watch(file);
  const states = await told(at, () => pi.prompt("add a list"));
  const seen = stop();
  assert.equal(readFileSync(file, "utf8"), LISTED);
  assert.ok(seen.slice(1, -2).some((text) => text !== PAGE), "something was written early");
  // The other call is typed after the edit, and while it is typed the file is back as it was.
  assert.deepEqual(seen.slice(-2), [PAGE, LISTED], "it was taken back before the tools ran");
  // pi's own edit is put in place whole too: written over, the file is empty for a moment.
  assert.ok(whole(seen), "a write was made over the file that was there");
  // The page is not left with the lines of what was drawn: they are no longer in the file.
  const last = states.findLastIndex((state) => state.at?.early);
  assert.ok(last >= 0, "the page was told of what was drawn");
  assert.equal(states[last + 1].at, null, "the page was not told that what was drawn is gone");
});

test("after a reply that only looked at a file, the edit in the next reply is drawn early", { skip }, async () => {
  const looks = { name: "read", arguments: { path: "app/page.tsx" } };
  const { pi, file } = await project([{ says: "add a list", then: [{ calls: [looks] }, adds[0].then[0], { text: "" }] }]);
  await pi.prompt("/talkman");
  const stop = watch(file);
  await pi.prompt("add a list");
  const seen = stop();
  assert.equal(readFileSync(file, "utf8"), LISTED);
  assert.ok(seen.filter((text) => text !== PAGE && text !== LISTED).length >= 3, "the edit was not drawn early");
});

test("what the model has typed is drawn though it then goes quiet: a piece that came too soon after the last is not left waiting for the next", { skip }, async () => {
  // A small edit typed fast: all of it arrives sooner than one early write may follow another, and then nothing comes.
  const small = { path: "app/page.tsx", oldText: OLD, newText: `${OLD}\n      <p>One more line</p>` };
  const { pi, file } = await project([{ says: "add a line", then: [{ edit: small }, { text: "" }] }], { typing: 1, quiet: 3_000 });
  await pi.prompt("/talkman");
  const running = pi.prompt("add a line");
  assert.ok(await eventually(() => readFileSync(file, "utf8") !== PAGE, 2_000), "nothing was drawn while the model was quiet");
  await pi.prompt("/undo");
  await running;
  assert.equal(readFileSync(file, "utf8"), PAGE);
});

test("pi closed while an edit is being typed leaves the file as it was", { skip }, async () => {
  const { pi, cwd, file } = await project(adds, { typing: 60, wait: 5_000 });
  await pi.prompt("/talkman");
  // The run is never over for the one who asked: pi is gone first.
  const running = pi.prompt("add a list").catch(() => {});
  assert.ok(await eventually(() => readFileSync(file, "utf8") !== PAGE), "something was written early");
  await pi.stop();
  assert.equal(readFileSync(file, "utf8"), PAGE);
  assert.deepEqual(beside(cwd), []);
  await running;
});

test("a file someone else saves while the edit is typed is theirs: the edit is made to what they saved", { skip }, async () => {
  const { pi, file } = await project(adds, { typing: 60 });
  await pi.prompt("/talkman");
  const running = pi.prompt("add a list");
  assert.ok(await eventually(() => readFileSync(file, "utf8") !== PAGE), "something was written early");
  const theirs = PAGE.replace("p-8", "p-12");
  writeFileSync(file, theirs);
  await running;
  assert.equal(readFileSync(file, "utf8"), theirs.replace(OLD, NEW));
});

test("the page is told the lines drawn so far while the edit is typed, and at the end the lines that changed", { skip }, async () => {
  const { pi, at } = await project(adds);
  await pi.prompt("/talkman");
  const states = await told(at, () => pi.prompt("add a list"));
  const places = states.filter((state) => state.at).map((state) => state.at);
  const early = places.filter((place) => place.early);
  assert.ok(early.length >= 3, `told of ${early.length} early writes`);
  for (const place of early) assert.equal(place.written, false, "drawn early is not yet written");
  const ends = early.map((place) => place.lines.at(-1)[1]);
  assert.deepEqual([...ends].sort((a, b) => a - b), ends, "the lines drawn only grow");
  assert.equal(early[0].lines[0][0], 5, "from the first new line");
  // Once something is drawn the page is not sent back to the lines of the file as it was.
  const first = places.indexOf(early[0]);
  assert.ok(places.slice(first).every((place) => place.early || place.written), "told of the old lines again after the change began to show");
  assert.deepEqual(places.at(-1), { path: early[0].path, lines: [[5, 12]], written: true });
});

test("lines that are only taken away go once the call is whole, before the edit is made: until then more could still be typed", { skip }, async () => {
  const three = `${OLD}\n      <p>One</p>\n      <p>Two</p>`;
  const { pi, at } = await project([{ says: "fewer", then: [{ edit: { path: "app/page.tsx", oldText: three, newText: OLD } }, { text: "" }] }], { files: { "app/page.tsx": PAGE.replace(OLD, three) } });
  await pi.prompt("/talkman");
  const states = await told(at, () => pi.prompt("fewer"));
  const places = states.filter((state) => state.at).map((state) => state.at);
  const early = places.filter((place) => place.early);
  assert.equal(early.length, 1, "the page was told of one early write: the whole change");
  assert.ok(places.indexOf(early[0]) < places.findIndex((place) => place.written), "and that before the edit was made");
});

test("when the page says something went wrong while a change is drawn early, the change is taken back until it is made", { skip }, async () => {
  const { pi, file, at } = await project(adds, { typing: 80 });
  await pi.prompt("/talkman");
  const running = pi.prompt("add a list");
  assert.ok(await eventually(() => readFileSync(file, "utf8") !== PAGE), "something was written early");
  const stop = watch(file);
  const answer = await fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type: "error", message: "Cannot read properties of undefined" }) });
  assert.equal(answer.status, 200);
  assert.ok(await eventually(() => readFileSync(file, "utf8") === PAGE), "the file went back to what it was");
  await running;
  const seen = stop();
  assert.equal(readFileSync(file, "utf8"), LISTED, "the edit itself is still made");
  // After it went back nothing more was written early: the next thing in the file is the finished edit.
  assert.deepEqual(seen.slice(seen.lastIndexOf(PAGE)), [PAGE, LISTED]);
});

/** The pieces a page was told of, each once, with when it first heard of it. */
const pieces = (page) => page.told.filter((state) => state.at?.early && state.at.piece).filter((state, n, all) => all.findIndex((other) => other.at.piece === state.at.piece) === n);

test("the page is told the number of each piece, and a piece it says it drew is followed by the next as soon as that is typed", { skip }, async () => {
  const { pi, page } = await project(adds);
  await pi.prompt("/talkman");
  await pi.prompt("add a list");
  const drawn = pieces(page);
  assert.ok(drawn.length >= 4, `${drawn.length} pieces`);
  assert.deepEqual(drawn.map((state) => state.at.piece), drawn.map((_, n) => n + 1), "numbered from one, each one more than the last");
  // The last may be the whole of the call, which waits for nothing: it is the others that show the page was heard.
  const gaps = drawn.slice(1, -1).map((state, n) => state.heardAt - drawn[n].heardAt);
  assert.ok(Math.min(...gaps) < 300, `the times between pieces were ${gaps.map((gap) => gap.toFixed(0)).join(", ")} ms`);
});

test("a page that does not say it drew a piece is given the next one only after a while: it may yet fail on the last", { skip }, async () => {
  const { pi, page, file } = await project(adds, { page: { drawn: false }, typing: 60 });
  await pi.prompt("/talkman");
  await pi.prompt("add a list");
  const drawn = pieces(page);
  assert.ok(drawn.length >= 2, `${drawn.length} pieces`);
  const gaps = drawn.slice(1).map((state, n) => state.heardAt - drawn[n].heardAt);
  // The whole of the call is written when it is whole, and does not wait: that one may come sooner.
  const waited = gaps.slice(0, -1);
  // Each of the others waited 400 ms. What is timed here is when the page heard of each piece, and on a busy
  // machine that wanders: one heard late is a long wait before it and a short one after. So it is the middle
  // one of the waits that is held to the 400 ms, and none may be near as short as with no wait at all (120 ms).
  const middle = [...waited].sort((a, b) => a - b)[Math.floor(waited.length / 2)];
  assert.ok(waited.length >= 3 && middle >= 380 && Math.min(...waited) >= 250, `the times between pieces were ${gaps.map((gap) => gap.toFixed(0)).join(", ")} ms`);
  assert.equal(readFileSync(file, "utf8"), LISTED);
});

test("while no page is listening nothing is written early: there is no one to say that the page failed", { skip }, async () => {
  const { pi, cwd, file } = await project(adds, { page: false });
  await pi.prompt("/talkman");
  const stop = watch(file);
  const { records } = await pi.prompt("add a list");
  assert.deepEqual([...new Set(stop().filter((text) => text !== ""))], [PAGE, LISTED]);
  assert.deepEqual(notices(records), ["Changed app/page.tsx."]);
  assert.deepEqual(onRecord(cwd), []);
});

test("asked for by name with no page listening, it says once why nothing is drawn early", { skip }, async () => {
  const twice = [adds[0], { says: "and a title", then: [{ edit: { path: "app/page.tsx", oldText: "<h1>Welcome</h1>", newText: "<h1>Welcome back</h1>" } }, { text: "" }] }];
  const { pi } = await project(twice, { page: false, env: { TALKMAN_STREAM: "1" } });
  await pi.prompt("/talkman");
  await pi.prompt("add a list");
  await pi.prompt("and a title");
  assert.deepEqual(notices(pi.records).filter(aboutDrawing), ["No page that has Talkman's tag is open, so changes are not drawn while they are typed."]);
});

test("a page that comes to listen while a change is being typed is drawn on from then", { skip }, async () => {
  const { pi, file, at } = await project(adds, { page: false, typing: 80 });
  await pi.prompt("/talkman");
  const stop = watch(file);
  const running = pi.prompt("add a list");
  // Long enough for the first items of the list to be typed.
  await new Promise((done) => setTimeout(done, 1600));
  assert.equal(readFileSync(file, "utf8"), PAGE, "nothing is drawn while no page listens");
  const page = watcher(at, ORIGIN);
  open.push(async () => page.close());
  assert.ok(await page.joined());
  await running;
  assert.ok(stop().filter((text) => text !== PAGE && text !== LISTED).length >= 1, "nothing was drawn once the page was there");
  assert.equal(readFileSync(file, "utf8"), LISTED);
});

test("a page that shows an error of its development server's is not drawn on, and is again once the error is gone", { skip }, async () => {
  const twice = [adds[0], { says: "and more", then: [{ edit: { path: "app/page.tsx", oldText: "      </ul>", newText: `${ITEMS.map((item) => `        <li>${item} again</li>`).join("\n")}\n      </ul>` } }, { text: "" }] }];
  const { pi, page, file } = await project(twice, { page: { failing: true } });
  await pi.prompt("/talkman");
  let stop = watch(file);
  await pi.prompt("add a list");
  assert.deepEqual([...new Set(stop().filter((text) => text !== ""))], [PAGE, LISTED], "the change was made whole");
  // The change made, the server no longer shows its error, and the page says so.
  assert.ok(await page.say({ type: "page", failing: false }));
  stop = watch(file);
  await pi.prompt("and more");
  const between = stop().filter((text) => text !== LISTED && !text.includes("Sixth again"));
  assert.ok(between.length >= 2, `the next change was seen in ${between.length} states on the way`);
  // And when it shows one again, while a page that shows none is also listening: the last word counts.
  assert.ok(await page.say({ type: "page", failing: true }));
});

test("an error the page reports when nothing is drawn early changes nothing", { skip }, async () => {
  const { pi, file, at } = await project(adds);
  await pi.prompt("/talkman");
  await fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type: "error", message: "Something of the app's own" }) });
  const stop = watch(file);
  await pi.prompt("add a list");
  assert.ok(stop().filter((text) => text !== PAGE && text !== LISTED).length >= 3, "the next change is still drawn early");
});

test("a new file whose making something else refuses: what was drawn of it is not there for the edit after it, and is gone in the end", { skip }, async () => {
  const then = { name: "edit", arguments: { path: "parts/card.tsx", edits: [{ oldText: "Today", newText: "Tomorrow" }] } };
  const { pi, cwd, read } = await project([{ says: "add a card", then: [{ calls: [card, then] }, { text: "" }] }], { args: ["-e", join(import.meta.dirname, "refuses.ts")] });
  await pi.prompt("/talkman");
  const stop = watch(join(cwd, "parts/card.tsx"));
  const { records } = await pi.prompt("add a card");
  assert.ok(stop().some((text) => text !== null), "the new file was written early");
  // The edit was given no file, as there truly was none, and not the one drawn.
  assert.equal(read("parts/card.tsx"), null);
  assert.equal(existsSync(join(cwd, "parts")), false);
  // And the model is not shown, as the file it failed to edit, what was only drawn.
  const answers = pi.requests().at(-1).messages.filter((message) => message.role === "tool").map((message) => JSON.stringify(message.content));
  assert.equal(answers.length, 2);
  assert.ok(!answers.some((answer) => answer.includes("Nothing planned yet")), "the model was shown what was drawn early as the file");
  assert.deepEqual(notices(records), ["Nothing changed. An edit to parts/card.tsx could not be made."]);
});

test("the model is told of its edit just what it is told without: in a long file, where the change is, going by the file as it truly was", { skip }, async () => {
  // A file too long to be shown whole after an edit. The model is shown the part around the change, and
  // where the change is is worked out from the file as it was before.
  const rows = Array.from({ length: 320 }, (_, n) => `      <p>Row ${n + 1}</p>`).join("\n");
  const long = PAGE.replace(OLD, `${OLD}\n${rows}`);
  const results = [];
  for (const stream of [true, false]) {
    const { pi, cwd, file } = await project([...adds, { says: "thanks", then: [{ text: "" }] }], { stream, files: { "app/page.tsx": long } });
    await pi.prompt("/talkman");
    const stop = watch(file);
    await pi.prompt("add a list");
    const between = stop().filter((text) => text !== long && text !== long.replace(OLD, NEW));
    if (stream) assert.ok(between.length >= 3, "the edit was not drawn early");
    // What a tool answered reaches the model with the next thing asked.
    await pi.prompt("thanks");
    results.push(pi.requests().at(-1).messages.filter((message) => message.role === "tool").map((message) => JSON.stringify(message.content).replaceAll(cwd, "")));
  }
  assert.equal(results[0].length, 1);
  assert.match(results[0][0], /Lines 1 to 52 of 335 are now/);
  assert.deepEqual(results[0], results[1]);
});

test("in an app without TypeScript the mode works as it always did: nothing is drawn early, and nothing is said of it", async () => {
  const { pi, cwd, file } = await project(adds, { typescript: false });
  const switched = await pi.prompt("/talkman");
  const stop = watch(file);
  const first = await pi.prompt("add a list");
  assert.deepEqual([...new Set(stop().filter((text) => text !== ""))], [PAGE, LISTED]);
  assert.deepEqual(notices(first.records), ["Changed app/page.tsx."]);
  assert.equal(beside(cwd), null);
  const undone = await pi.prompt("/undo");
  assert.equal(readFileSync(file, "utf8"), PAGE);
  assert.deepEqual(notices(undone.records), ["Took back the last change: app/page.tsx."]);
  assert.deepEqual(notices(pi.records).filter(aboutDrawing), [], "nothing was asked for, so there is nothing to explain");
  assert.ok(switched.records.length);
});

test("asked for by name in an app without TypeScript, it says once why nothing is drawn early", async () => {
  const { pi, file } = await project(adds, { typescript: false, env: { TALKMAN_STREAM: "1" } });
  const switched = await pi.prompt("/talkman");
  const stop = watch(file);
  const first = await pi.prompt("add a list");
  assert.deepEqual([...new Set(stop().filter((text) => text !== ""))], [PAGE, LISTED]);
  await pi.prompt("/undo");
  await pi.prompt("/talkman");
  await pi.prompt("/talkman");
  await pi.prompt("add a list");
  assert.equal(notices(switched.records).filter((line) => /TypeScript/.test(line)).length, 1, "it says so when the mode is switched on");
  assert.equal(notices(pi.records).filter((line) => /TypeScript/.test(line)).length, 1, "and only once");
  assert.ok(first.records.length);
});

// A pi that is killed outright cannot take back what it has drawn. What the file truly held is on record
// beside the app's files (stream/record.ts), and the next pi to start there puts the file back.

/** Starts a change being drawn in a new app, kills pi outright in the middle of it, and gives the app as it was left. */
async function killedWhileDrawing(script = adds, says = "add a list", watched = "app/page.tsx") {
  const made = await project(script, { typing: 60 });
  const { pi, cwd, read } = made;
  const was = read(watched);
  await pi.prompt("/talkman");
  const running = pi.prompt(says).catch(() => {});
  assert.ok(await eventually(() => read(watched) !== was), "something was written early");
  await pi.kill();
  await running;
  return { ...made, left: read(watched) };
}

/** Waits for a notice that says what was found of a pi that was stopped, and gives it. */
const found = (pi) => eventually(() => notices(pi.records).find((line) => /pi was stopped in the middle of/.test(line)));

test("pi killed outright while an edit is typed leaves a part of it in the file, and the next pi started in the mode puts the file back and says so", { skip }, async () => {
  const { cwd, file, left } = await killedWhileDrawing();
  assert.ok(left !== PAGE && left !== LISTED && parses(left), "killed, pi put nothing back: the file holds a part of the change");
  assert.equal(onRecord(cwd).length, 1, "what the file truly held is on record");
  const next = await again(cwd, adds, { args: ["--talkman"] });
  assert.equal(await found(next), "Took back a change pi was stopped in the middle of: app/page.tsx.");
  assert.equal(readFileSync(file, "utf8"), PAGE);
  assert.deepEqual(beside(cwd), [], "the record is gone, and nothing else is left beside");
  // And the mode is as it always is: the next change is drawn early, and made.
  const stop = watch(file);
  const { records } = await next.prompt("add a list");
  assert.ok(stop().filter((text) => text !== PAGE && text !== LISTED).length >= 3, "the next edit was not drawn early");
  assert.equal(readFileSync(file, "utf8"), LISTED);
  assert.deepEqual(notices(records).slice(-1), ["Changed app/page.tsx."]);
  assert.equal(notices(next.records).filter((line) => /pi was stopped/.test(line)).length, 1, "it is said once");
});

test("the file is put back by the next pi to start there though its mode is off, and though drawing early is switched off", { skip }, async () => {
  for (const env of [{}, { TALKMAN_STREAM: "0" }]) {
    const { cwd, file } = await killedWhileDrawing();
    const next = await again(cwd, [], { env });
    assert.equal(await found(next), "Took back a change pi was stopped in the middle of: app/page.tsx.");
    assert.equal(readFileSync(file, "utf8"), PAGE);
    assert.deepEqual(beside(cwd), []);
  }
});

test("a pi that was already running puts the file back when its mode is switched on", { skip }, async () => {
  // It started before the other was killed, so it found nothing then.
  const first = await project(adds, { typing: 60 });
  const waiting = await again(first.cwd);
  await waiting.prompt("/undo");
  await first.pi.prompt("/talkman");
  const running = first.pi.prompt("add a list").catch(() => {});
  assert.ok(await eventually(() => readFileSync(first.file, "utf8") !== PAGE), "something was written early");
  await first.pi.kill();
  await running;
  assert.notEqual(readFileSync(first.file, "utf8"), PAGE);
  const switched = await waiting.prompt("/talkman");
  assert.deepEqual(notices(switched.records).slice(0, 1), ["Took back a change pi was stopped in the middle of: app/page.tsx."]);
  assert.equal(readFileSync(first.file, "utf8"), PAGE);
});

test("a file someone changed after pi was killed is theirs: it is left as it is, and that is said", { skip }, async () => {
  const { cwd, file } = await killedWhileDrawing();
  const theirs = PAGE.replace("Welcome", "Put right by hand");
  writeFileSync(file, theirs);
  const next = await again(cwd, [], { args: ["--talkman"] });
  assert.equal(await found(next), "Nothing was taken back of a change pi was stopped in the middle of. Left app/page.tsx alone: it was changed since.");
  assert.equal(readFileSync(file, "utf8"), theirs);
  assert.deepEqual(beside(cwd), []);
});

test("a new file half written when pi is killed is taken away by the next pi, with the folder made for it", { skip }, async () => {
  const { cwd, left } = await killedWhileDrawing([{ says: "add a card", then: [{ calls: [card] }, { text: "" }] }], "add a card", "parts/card.tsx");
  assert.ok(left !== null && left !== CARD, "killed, pi left the new file half written");
  const next = await again(cwd, [], { args: ["--talkman"] });
  assert.equal(await found(next), "Took back a change pi was stopped in the middle of: parts/card.tsx.");
  assert.equal(existsSync(join(cwd, "parts")), false);
  assert.deepEqual(beside(cwd), []);
});

test("a pi started while another is drawing a change leaves that change alone", { skip }, async () => {
  // The whole change is drawn, and the model then goes quiet for a while before the edit is made.
  const { pi, cwd, file } = await project(adds, { typing: 5, quiet: 4_000 });
  await pi.prompt("/talkman");
  const running = pi.prompt("add a list");
  assert.ok(await eventually(() => readFileSync(file, "utf8") === LISTED), "the whole change was drawn early");
  assert.equal(onRecord(cwd).length, 1);
  const stop = watch(file);
  const other = await again(cwd, [], { args: ["--talkman"] });
  await other.prompt("/undo");
  assert.equal(onRecord(cwd).length, 1, "the record is still the first pi's");
  const { records } = await running;
  assert.deepEqual([...stop()], [LISTED], "the file was never taken back");
  assert.deepEqual(notices(other.records).filter((line) => /pi was stopped/.test(line)), []);
  assert.deepEqual(notices(records), ["Changed app/page.tsx."]);
  assert.deepEqual(beside(cwd), []);
});

// Drawing early is part of the mode, and works together with the rest of it: what the page's badge and pi's
// footer are told, the words that are heard, and the command that starts it all.

test("the page and pi's footer are told what they are told without it: working while the change is drawn, then the line that says what changed", { skip }, async () => {
  const ends = [];
  for (const stream of [true, false]) {
    const { pi, at } = await project(adds, { stream });
    await pi.prompt("/talkman");
    let run;
    const states = await told(at, async () => (run = await pi.prompt("add a list")));
    const drawn = states.filter((state) => state.at?.early);
    if (stream) assert.ok(drawn.length >= 3, `the page was told of ${drawn.length} parts drawn`);
    else assert.equal(drawn.length, 0);
    for (const state of drawn) assert.deepEqual([state.working, state.file], [true, "app/page.tsx"], "while a part is drawn pi is working, on that file");
    ends.push({ last: states.at(-1), footer: status(run.records), said: notices(run.records) });
  }
  assert.deepEqual(ends[0].last, { tool: "point", working: false, file: null, line: "Changed app/page.tsx.", at: null, reset: true });
  assert.equal(ends[0].footer, "talkman · Changed app/page.tsx.");
  assert.deepEqual(ends[0], ends[1]);
});

/** Switches listening on and gives the door words can be posted at, from what pi said. */
async function door(pi) {
  const turned = await pi.prompt("/voice on");
  const address = notices(turned.records).join("\n").match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]+/)?.[0];
  assert.ok(address, "pi said where the door for words is");
  const at = new URL(address);
  return (text) => fetch(new URL(`/heard?t=${at.searchParams.get("t")}`, at), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
}

const ROOMY = { name: "edit", arguments: { path: "app/page.tsx", edits: [{ oldText: "p-8", newText: "p-12" }, { oldText: OLD, newText: NEW }] } };
const ROOMY_LISTED = LISTED.replace("p-8", "p-12");

test("words heard while a change is being drawn stop the reply: what was drawn is taken back, and the whole thought is drawn and made as one change", { skip }, async () => {
  // A reply may be stopped however long it has been in the writing, so the test does not hang on its timing.
  const script = [{ says: "and more room", then: [{ calls: [ROOMY] }, { text: "" }] }, ...adds];
  const { pi, cwd, file } = await project(script, { typing: 60, env: { TALKMAN_VOICE_TAKE_BACK_MS: "60000" } });
  await pi.prompt("/talkman");
  const heard = await door(pi);
  const settledTwice = pi.until((record) => record.type === "agent_settled" && pi.records.filter((entry) => entry.record.type === "agent_settled").length === 2);
  await heard("add a list");
  assert.ok(await eventually(() => readFileSync(file, "utf8") !== PAGE), "something of the first reply was drawn");
  const stop = watch(file);
  assert.equal((await (await heard("and more room")).json()).given, "stopped");
  await settledTwice;
  const seen = stop();
  assert.equal(readFileSync(file, "utf8"), ROOMY_LISTED);
  // What was drawn of the reply that was stopped is gone before anything of the next is drawn.
  const back = seen.indexOf(PAGE);
  assert.ok(back >= 0, "what was drawn of the stopped reply was not taken back");
  const after = seen.slice(back + 1);
  assert.ok(after.filter((text) => text !== ROOMY_LISTED).length >= 3, "the whole thought was not drawn early");
  for (const text of after) assert.ok(text.includes("p-12") && parses(text), `after the reply was stopped the file held this:\n${text}`);
  assert.deepEqual(notices(pi.records).filter((line) => /Changed|Stopped|Nothing/.test(line)), ["Changed app/page.tsx."]);
  assert.deepEqual(beside(cwd), []);
  // One thought, one step.
  await pi.prompt("/undo");
  assert.equal(readFileSync(file, "utf8"), PAGE);
});

test("words heard once the change is typed and its edit is being made stop nothing: the change is made, and they are answered next", { skip }, async () => {
  const script = [{ says: "more room", then: [{ edit: { path: "app/page.tsx", oldText: "p-8", newText: "p-12" } }, { text: "" }] }, ...adds];
  // The model goes quiet once the change is typed: the reply is not over, and the whole change is on the page.
  const { pi, file } = await project(script, { typing: 5, quiet: 1_500, env: { TALKMAN_VOICE_TAKE_BACK_MS: "300" } });
  await pi.prompt("/talkman");
  const heard = await door(pi);
  const settled = pi.until((record) => record.type === "agent_settled");
  await heard("add a list");
  assert.ok(await eventually(() => readFileSync(file, "utf8") === LISTED), "the whole change was drawn early");
  await new Promise((done) => setTimeout(done, 400));
  const stop = watch(file);
  assert.notEqual((await (await heard("more room")).json()).given, "stopped");
  await settled;
  await eventually(() => readFileSync(file, "utf8") === ROOMY_LISTED);
  assert.equal(readFileSync(file, "utf8"), ROOMY_LISTED);
  assert.ok(!stop().includes(PAGE), "the change that was drawn was taken back");
});

// Each ask sent to a model of its size (route/), with the race: the fast model is started at once, and when
// the judge says in time that the ask is for a larger one, that run is stopped before it has written anything
// and started again there. The run that takes its place is drawn as any other is.
const SIZES = ["small", "middle", "large"];

test("a run moved up to a larger model is drawn while that model types it, and nothing is said or left of the run that was stopped", { skip }, async () => {
  const kept = mkdtempSync(join(tmpdir(), "talkman-tiers-"));
  open.push(async () => rmSync(kept, { recursive: true, force: true }));
  const settings = join(kept, "tiers.json");
  // The test's judge takes 50 ms and sends anything that is to be added to the middle model, which takes 600 ms to begin.
  writeFileSync(settings, JSON.stringify({
    fast: { provider: "standin", model: "small", effort: "low" },
    standard: { provider: "standin", model: "middle" },
    deep: { provider: "standin", model: "large", effort: "high" },
    judge: { module: join(PACKAGE, "test", "slow-judge.mjs"), within: 2000 },
  }));
  const { pi, cwd, file } = await project(adds, { models: SIZES, model: ["talkman", "auto"], args: ["--talkman"], delay: 600, env: { TALKMAN_TIERS: settings, JUDGE_MS: "50" } });
  const from = pi.records.length;
  const stop = watch(file);
  // pi settles once when the first run is stopped, and again when the change is made.
  await pi.prompt("add a list");
  await pi.until((record) => record.type === "agent_settled");
  const seen = stop();
  assert.deepEqual(pi.requests().map((request) => request.model), ["small", "middle"], pi.errors());
  assert.equal(readFileSync(file, "utf8"), LISTED);
  const between = seen.filter((text) => text !== PAGE && text !== LISTED);
  assert.ok(between.length >= 3, `the file was seen in ${between.length} states on the way`);
  for (const text of between) assert.ok(parses(text), `a state on the way does not parse:\n${text}`);
  assert.ok(whole(seen), "a write was made over the file that was there");
  assert.deepEqual(notices(pi.records.slice(from)).filter((line) => /Changed|Stopped|Nothing/.test(line)), ["Changed app/page.tsx."]);
  assert.deepEqual(beside(cwd), [], "nothing is left of the writes beside");
  // One thing asked, one step.
  await pi.prompt("/undo");
  assert.equal(readFileSync(file, "utf8"), PAGE);
});

const LAUNCHER = join(PACKAGE, "..", "talkman");
/** The launcher starts the `pi` that is on the PATH. */
const noPi = (process.env.PATH ?? "").split(delimiter).some((folder) => folder && existsSync(join(folder, "pi"))) ? false : "there is no pi on the PATH for the launcher to start";

test("the talkman command starts pi in the mode with changes drawn early: nothing else is asked of whoever starts it", { skip: skip || noPi }, async () => {
  const { pi, page, file } = await project(adds, { bin: LAUNCHER, extension: null });
  // The command switches the mode on itself, and the page finds pi once it is there.
  assert.ok(await page.joined());
  const stop = watch(file);
  const { records } = await pi.prompt("add a list");
  assert.ok(stop().filter((text) => text !== PAGE && text !== LISTED).length >= 3, "the edit was not drawn early");
  assert.equal(readFileSync(file, "utf8"), LISTED);
  assert.deepEqual(notices(records).slice(-1), ["Changed app/page.tsx."]);
  assert.ok(pi.requests()[0].tools.includes("undo"), "the mode is on");
  assert.equal(await eventually(() => status(pi.records, "voice")), "voice · listening", "and it is listening");
});
