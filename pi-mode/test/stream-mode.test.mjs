// A change is written to the file while the model is still typing it (PABLO_STREAM=1), run through pi itself
// with the scripted stand-in typing its tool calls a few characters at a time.
import assert from "node:assert/strict";
import { closeSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { freePort, listen } from "./listen.mjs";
import { notices, start } from "./rpc.mjs";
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
 * An app with TypeScript in it, and pi started there with early writing switched on. `stream: false` leaves
 * the switch out. The stand-in types slowly enough for several early writes.
 */
async function project(script, { stream = true, files = {}, typescript = true, env = {}, ...options } = {}) {
  const port = await freePort();
  const cwd = app({ "app/page.tsx": PAGE, ...files }, { typescript });
  const pi = await start({ cwd, script, typing: 30, env: { PABLO_PAGE_PORT: String(port), PABLO_STREAM: stream ? "1" : undefined, PABLO_EDIT: undefined, ...env }, ...options });
  open.push(async () => {
    await pi.stop();
    rmSync(cwd, { recursive: true, force: true });
  });
  const read = (path) => (existsSync(join(cwd, path)) ? readFileSync(join(cwd, path), "utf8") : null);
  return { pi, cwd, read, file: join(cwd, "app/page.tsx"), at: `http://127.0.0.1:${port}` };
}

/**
 * Reads a file every few milliseconds until told to stop, and gives each thing it held, in order. Null is
 * "not there". `seen.files` says for each which file on the disk held it: a file put in place whole is
 * another file under the same name, and one written over is the same file.
 */
function watch(file) {
  const seen = Object.assign([], { files: [] });
  const look = () => {
    let text = null;
    let which = null;
    try {
      const open = openSync(file, "r");
      try {
        which = fstatSync(open).ino;
        text = readFileSync(open, "utf8");
      } finally {
        closeSync(open);
      }
    } catch {
      // Not there.
    }
    if (seen.length && seen[seen.length - 1] === text) return;
    seen.push(text);
    seen.files.push(which);
  };
  look();
  const timer = setInterval(look, 3);
  return () => {
    clearInterval(timer);
    // One last look: the reply can be over before the timer next fires.
    look();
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

/** What was left in the folder early writes are made beside in. */
const beside = (cwd) => (existsSync(join(cwd, "node_modules/.cache/pablo")) ? readdirSync(join(cwd, "node_modules/.cache/pablo")) : null);

test("while the model types an edit the file grows, every state of it parses, and it ends as pi's own edit leaves it", { skip }, async () => {
  const { pi, cwd, file } = await project(adds);
  await pi.prompt("/pablo");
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

test("without PABLO_STREAM nothing is written before pi's own edit", { skip }, async () => {
  const { pi, cwd, file } = await project(adds, { stream: false });
  await pi.prompt("/pablo");
  const stop = watch(file);
  await pi.prompt("add a list");
  // pi's own write empties the file before it fills it, so a reader can catch it empty for a moment:
  // that is how it is without this, and not what this test is about.
  assert.deepEqual([...new Set(stop().filter((text) => text !== ""))], [PAGE, LISTED]);
  assert.equal(beside(cwd), null);
});

test("with the mode switched off again nothing is written early, though the switch is on: the tools are pi's own", { skip }, async () => {
  const { pi, cwd, file } = await project(adds);
  await pi.prompt("/pablo");
  await pi.prompt("/pablo");
  const stop = watch(file);
  await pi.prompt("add a list");
  assert.deepEqual([...new Set(stop().filter((text) => text !== ""))], [PAGE, LISTED]);
  assert.equal(beside(cwd), null);
});

test("it does not go with the edit by line: with both switched on nothing is written early, and it says so once", { skip }, async () => {
  const { pi, file } = await project([], { env: { PABLO_EDIT: "lines" } });
  await pi.prompt("/pablo");
  await pi.prompt("/pablo");
  await pi.prompt("/pablo");
  assert.equal(notices(pi.records).filter((line) => /PABLO_STREAM/.test(line)).length, 1);
  assert.equal(readFileSync(file, "utf8"), PAGE);
});

test("started in the mode, a change is drawn early from the first one", { skip }, async () => {
  const { pi, file } = await project(adds, { args: ["--pablo"] });
  const stop = watch(file);
  await pi.prompt("add a list");
  assert.ok(stop().filter((text) => text !== PAGE && text !== LISTED).length >= 3, "the edit was not drawn early");
});

test("undo takes back the whole change, to the file as it was before anything was written early", { skip }, async () => {
  const { pi, file } = await project(adds);
  await pi.prompt("/pablo");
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
  await pi.prompt("/pablo");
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
  await pi.prompt("/pablo");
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
  await pi.prompt("/pablo");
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
  await pi.prompt("/pablo");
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
  await pi.prompt("/pablo");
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
  await pi.prompt("/pablo");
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
  await pi.prompt("/pablo");
  const running = pi.prompt("add a line");
  assert.ok(await eventually(() => readFileSync(file, "utf8") !== PAGE, 2_000), "nothing was drawn while the model was quiet");
  await pi.prompt("/undo");
  await running;
  assert.equal(readFileSync(file, "utf8"), PAGE);
});

test("pi closed while an edit is being typed leaves the file as it was", { skip }, async () => {
  const { pi, cwd, file } = await project(adds, { typing: 60, wait: 5_000 });
  await pi.prompt("/pablo");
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
  await pi.prompt("/pablo");
  const running = pi.prompt("add a list");
  assert.ok(await eventually(() => readFileSync(file, "utf8") !== PAGE), "something was written early");
  const theirs = PAGE.replace("p-8", "p-12");
  writeFileSync(file, theirs);
  await running;
  assert.equal(readFileSync(file, "utf8"), theirs.replace(OLD, NEW));
});

test("the page is told the lines drawn so far while the edit is typed, and at the end the lines that changed", { skip }, async () => {
  const { pi, at } = await project(adds);
  await pi.prompt("/pablo");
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
  await pi.prompt("/pablo");
  const states = await told(at, () => pi.prompt("fewer"));
  const places = states.filter((state) => state.at).map((state) => state.at);
  const early = places.filter((place) => place.early);
  assert.equal(early.length, 1, "the page was told of one early write: the whole change");
  assert.ok(places.indexOf(early[0]) < places.findIndex((place) => place.written), "and that before the edit was made");
});

test("when the page says something went wrong while a change is drawn early, the change is taken back until it is made", { skip }, async () => {
  const { pi, file, at } = await project(adds, { typing: 80 });
  await pi.prompt("/pablo");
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

test("an error the page reports when nothing is drawn early changes nothing", { skip }, async () => {
  const { pi, file, at } = await project(adds);
  await pi.prompt("/pablo");
  await fetch(`${at}/say`, { method: "POST", headers: { Origin: ORIGIN }, body: JSON.stringify({ type: "error", message: "Something of the app's own" }) });
  const stop = watch(file);
  await pi.prompt("add a list");
  assert.ok(stop().filter((text) => text !== PAGE && text !== LISTED).length >= 3, "the next change is still drawn early");
});

test("a new file whose making something else refuses: what was drawn of it is not there for the edit after it, and is gone in the end", { skip }, async () => {
  const then = { name: "edit", arguments: { path: "parts/card.tsx", edits: [{ oldText: "Today", newText: "Tomorrow" }] } };
  const { pi, cwd, read } = await project([{ says: "add a card", then: [{ calls: [card, then] }, { text: "" }] }], { args: ["-e", join(import.meta.dirname, "refuses.ts")] });
  await pi.prompt("/pablo");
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
    await pi.prompt("/pablo");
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

test("in an app without TypeScript the mode works as it always did, and says once why nothing is drawn early", async () => {
  const { pi, file } = await project(adds, { typescript: false });
  const switched = await pi.prompt("/pablo");
  const stop = watch(file);
  const first = await pi.prompt("add a list");
  assert.deepEqual([...new Set(stop().filter((text) => text !== ""))], [PAGE, LISTED]);
  await pi.prompt("/undo");
  await pi.prompt("/pablo");
  await pi.prompt("/pablo");
  await pi.prompt("add a list");
  assert.equal(notices(switched.records).filter((line) => /TypeScript/.test(line)).length, 1, "it says so when the mode is switched on");
  assert.equal(notices(pi.records).filter((line) => /TypeScript/.test(line)).length, 1, "and only once");
  assert.ok(first.records.length);
});
