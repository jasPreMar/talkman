// The channel between pi and the page, by itself: no pi, no model, no browser.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import type { Pattern } from "../said.ts";
import { Channel } from "../page.ts";
import { listen } from "./listen.mjs";

const PAGE = "http://localhost:3400";

const open: Channel[] = [];
afterEach(() => {
  for (const channel of open.splice(0)) channel.close();
});

/** A channel on any free port, with what the page said and how many pages are listening. */
async function channel() {
  const heard: unknown[] = [];
  const pages: number[] = [];
  const made = new Channel({ heard: (said) => heard.push(said), pages: (count) => pages.push(count) });
  open.push(made);
  const port = await made.open(0);
  return { made, heard, pages, at: `http://127.0.0.1:${port}` };
}

test("the page's script is served, to be put in a page with one tag", async () => {
  const { at } = await channel();
  const script = await fetch(`${at}/talkman.js`);
  // An app that still has the tag of the old name is given the same script.
  assert.equal(await (await fetch(`${at}/pablo.js`)).text(), await (await fetch(`${at}/talkman.js`)).text());
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type") ?? "", /javascript/);
  assert.match(await script.text(), /EventSource/);
});

test("a page that starts listening is told how things stand at once", async () => {
  const { made, at } = await channel();
  made.tell({ working: true, file: "src/page.jsx" });
  const page = await listen(`${at}/events`, PAGE);
  assert.deepEqual(await page.next(), { working: true, file: "src/page.jsx", line: null, at: null, tool: "point" });
  page.close();
});

test("every page listening is told each change, whole", async () => {
  const { made, at } = await channel();
  const one = await listen(`${at}/events`, PAGE);
  const two = await listen(`${at}/events`, "http://127.0.0.1:5173");
  await one.next();
  await two.next();
  made.tell({ working: true });
  made.tell({ file: "src/button.jsx" });
  made.tell({ working: false, file: null, line: "Changed src/button.jsx." });
  for (const page of [one, two]) {
    assert.deepEqual(await page.next(), { working: true, file: null, line: null, at: null, tool: "point" });
    assert.deepEqual(await page.next(), { working: true, file: "src/button.jsx", line: null, at: null, tool: "point" });
    assert.deepEqual(await page.next(), { working: false, file: null, line: "Changed src/button.jsx.", at: null, tool: "point" });
    page.close();
  }
});

test("telling what is already so tells nothing", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  made.tell({ working: false });
  made.tell({ working: true });
  assert.deepEqual(await page.next(), { working: true, file: null, line: null, at: null, tool: "point" });
  page.close();
});

test("how many pages are listening is reported as they come and go", async () => {
  const { pages, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  assert.deepEqual(pages, [1]);
  page.close();
  for (let tries = 0; tries < 50 && pages.length < 2; tries += 1) await new Promise((done) => setTimeout(done, 20));
  assert.deepEqual(pages, [1, 0]);
});

test("what a page says reaches pi", async () => {
  const { heard, at } = await channel();
  const said = await fetch(`${at}/say`, { method: "POST", headers: { Origin: PAGE, "Content-Type": "text/plain" }, body: JSON.stringify({ type: "hello", url: `${PAGE}/` }) });
  assert.equal(said.status, 200);
  assert.equal(said.headers.get("access-control-allow-origin"), PAGE);
  assert.deepEqual(heard, [{ type: "hello", url: `${PAGE}/` }]);
});

test("what a page says must be an object with a type", async () => {
  const { heard, at } = await channel();
  for (const body of ["not json", JSON.stringify("words"), JSON.stringify({ url: "x" }), "x".repeat(200_000)]) {
    const said = await fetch(`${at}/say`, { method: "POST", headers: { Origin: PAGE }, body });
    assert.equal(said.status, 400);
  }
  assert.deepEqual(heard, []);
});

test("a kind nobody knows is refused, and the status panel says which", async () => {
  const { heard, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  const said = await post(`${at}/say`, { type: "nonsense" });
  assert.equal(said.status, 400);
  assert.deepEqual(heard, []);
  await eventually(() => page.lines.length === 1);
  assert.equal(page.lines[0].kind, "trouble");
  assert.match(page.lines[0].text, /"nonsense"/);
  page.close();
});

test("a kind said with what goes with it missing or wrong is refused, and the status panel says so", async () => {
  const { heard, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  assert.equal((await post(`${at}/say`, { type: "ask", text: 7 })).status, 400);
  // What the channel says for itself is not to be said by a page.
  assert.equal((await post(`${at}/say`, { type: "drawing", shapes: [] })).status, 400);
  assert.deepEqual(heard, []);
  await eventually(() => page.lines.length === 2);
  assert.deepEqual(page.lines.map((line) => line.kind), ["trouble", "trouble"]);
  assert.match(page.lines[0].text, /"ask"/);
  assert.match(page.lines[1].text, /"drawing"/);
  page.close();
});

test("a page that is not on this machine is told nothing and cannot speak", async () => {
  const { heard, at } = await channel();
  const elsewhere = "https://example.com";
  const events = await fetch(`${at}/events`, { headers: { Origin: elsewhere } });
  assert.equal(events.status, 403);
  const said = await fetch(`${at}/say`, { method: "POST", headers: { Origin: elsewhere }, body: JSON.stringify({ type: "hello" }) });
  assert.equal(said.status, 403);
  assert.deepEqual(heard, []);
});

test("a closed channel no longer answers, and can be opened again", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  made.close();
  await assert.rejects(fetch(`${at}/talkman.js`));
  const port = await made.open(0);
  assert.equal((await fetch(`http://127.0.0.1:${port}/talkman.js`)).status, 200);
});

test("a port something else has is said to be busy", async () => {
  const { at } = await channel();
  const second = new Channel({ heard: () => {}, pages: () => {} });
  open.push(second);
  await assert.rejects(second.open(Number(new URL(at).port)), { code: "EADDRINUSE" });
});

test("a page is told where in the file the edit is, and again when only that changes", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  made.tell({ working: true, file: "src/page.jsx", at: { path: "/app/src/page.jsx", lines: [[4, 5]], written: false } });
  assert.deepEqual(await page.next(), { tool: "point", working: true, file: "src/page.jsx", line: null, at: { path: "/app/src/page.jsx", lines: [[4, 5]], written: false } });
  made.tell({ at: { path: "/app/src/page.jsx", lines: [[4, 5]], written: false } });
  made.tell({ at: { path: "/app/src/page.jsx", lines: [[4, 6]], written: true } });
  assert.deepEqual(await page.next(), { tool: "point", working: true, file: "src/page.jsx", line: null, at: { path: "/app/src/page.jsx", lines: [[4, 6]], written: true } });
  page.close();
});

test("what finds an element's place in the code is served beside the page's script", async () => {
  const { at } = await channel();
  const script = await fetch(`${at}/source.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type") ?? "", /javascript/);
  assert.match(await script.text(), /__talkmanSource/);
});

const post = (url: string, body?: unknown, origin = PAGE) => fetch(url, { method: "POST", headers: { Origin: origin }, body: body === undefined ? undefined : JSON.stringify(body) });

test("pointing is switched on and off with a plain request, and every page is told", async () => {
  const { made, heard, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  // With nothing said, it is switched over.
  assert.deepEqual(await (await post(`${at}/point`)).json(), { pointing: true });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "inspect" });
  assert.equal(made.pointing, true);
  // Said what it is to be, it is that, and saying what is already so changes nothing.
  assert.deepEqual(await (await post(`${at}/point`, { on: true })).json(), { pointing: true });
  assert.deepEqual(await (await post(`${at}/point`, { on: false })).json(), { pointing: false });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  // Something that is not a page of a browser, a tool or another harness, may switch it too.
  assert.deepEqual(await (await fetch(`${at}/point`, { method: "POST" })).json(), { pointing: true });
  assert.deepEqual(heard, [{ type: "point", on: true }, { type: "point", on: false }, { type: "point", on: true }]);
  page.close();
});

test("a page from elsewhere cannot switch pointing", async () => {
  const { made, at } = await channel();
  assert.equal((await post(`${at}/point`, { on: true }, "https://example.com")).status, 403);
  assert.equal(made.pointing, false);
});

test("what a page points at is kept, and given to anything that asks, with the lines a model is told", async () => {
  const { made, at } = await channel();
  assert.deepEqual(await (await fetch(`${at}/pointed`)).json(), { pointing: false, pointed: [], line: null });
  made.point(true);
  // One thing, said by itself.
  await post(`${at}/say`, { type: "pointed", tag: "button", text: "Choose", component: "Plan", file: "app/page.tsx", line: 14, nth: 2, of: 3, box: [10, 20, 90, 40] });
  const pointed = { tag: "button", text: "Choose", component: "Plan", file: "app/page.tsx", line: 14, nth: 2, of: 3, box: [10, 20, 90, 40] };
  assert.deepEqual(made.pointed, [pointed]);
  assert.deepEqual(await (await fetch(`${at}/pointed`)).json(), { pointing: true, pointed: [pointed], line: 'Pointed at: <button> "Choose" in Plan (app/page.tsx:14, 2nd of 3 drawn from this line)' });
  // Several: those locked, and what the pointer is over. What is no element is left out.
  await post(`${at}/say`, { type: "pointed", all: [{ tag: "button", text: "Choose" }, { tag: "h1", text: "Plans" }, { nonsense: 1 }, "x", { tag: "p", hover: true }] });
  assert.deepEqual(made.pointed, [{ tag: "button", text: "Choose" }, { tag: "h1", text: "Plans" }, { tag: "p", hover: true }]);
  assert.equal(made.told(), 'Pointed at: <button> "Choose"\nPointed at: <h1> "Plans"\nUnder the pointer: <p>');
  // Pointing at nothing, and pointing switched off, both let go of it.
  await post(`${at}/say`, { type: "pointed", none: true });
  assert.deepEqual(made.pointed, []);
  assert.equal(made.told(), null);
  await post(`${at}/say`, { type: "pointed", tag: "h1" });
  assert.deepEqual(made.pointed, [{ tag: "h1" }]);
  made.point(false);
  assert.deepEqual(made.pointed, []);
  assert.equal(made.told(), null);
});

test("with pointing off, what a page says it points at is not kept", async () => {
  const { made, at } = await channel();
  await post(`${at}/say`, { type: "pointed", tag: "button" });
  assert.deepEqual(made.pointed, []);
});

test("when a page switches pointing off, what was pointed at is still told for a short while, and then no more", async () => {
  const made = new Channel({ heard: () => {}, pages: () => {} }, { linger: 150 });
  open.push(made);
  const at = `http://127.0.0.1:${await made.open(0)}`;
  made.point(true);
  await post(`${at}/say`, { type: "pointed", all: [{ tag: "button", text: "Choose" }, { tag: "h1", hover: true }] });
  // The key is let go on the page.
  await post(`${at}/point`, { on: false });
  assert.equal(made.pointing, false);
  assert.deepEqual(made.pointed, []);
  assert.equal(made.told(), 'Pointed at: <button> "Choose"\nUnder the pointer: <h1>');
  assert.equal(((await (await fetch(`${at}/pointed`)).json()) as { line: string }).line, 'Pointed at: <button> "Choose"\nUnder the pointer: <h1>');
  await new Promise((done) => setTimeout(done, 250));
  assert.equal(made.told(), null);
  // Pointing begun again starts with nothing, at once.
  made.point(true);
  await post(`${at}/say`, { type: "pointed", tag: "p" });
  await post(`${at}/point`, { on: false });
  made.point(true);
  assert.equal(made.told(), null);
});

test("a channel closed and opened again is not pointing", async () => {
  const { made } = await channel();
  made.point(true);
  made.close();
  await made.open(0);
  assert.equal(made.pointing, false);
});

test("the keys held to point are given to a page that asks, and are the left Option key until others are saved", async () => {
  const { at } = await channel();
  assert.deepEqual(await (await fetch(`${at}/keys`, { headers: { Origin: PAGE } })).json(), { keys: [["AltLeft"]] });
});

test("keys a page saves are kept in the settings file, and every page is told they changed", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "talkman-keys-")), "settings.json");
  const heard: unknown[] = [];
  const made = new Channel({ heard: (said) => heard.push(said), pages: () => {} }, { keysFile: file });
  open.push(made);
  const at = `http://127.0.0.1:${await made.open(0)}`;
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  const saved = await post(`${at}/keys`, { keys: [["AltLeft"], ["ControlLeft", "KeyD"], ["<bad>"]] });
  assert.deepEqual(await saved.json(), { keys: [["AltLeft"], ["ControlLeft", "KeyD"]] });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")).pointKeys, [["AltLeft"], ["ControlLeft", "KeyD"]]);
  assert.deepEqual(await page.next(), { tool: "point", working: false, file: null, line: null, at: null, keysSaved: 1 });
  assert.deepEqual(heard, [{ type: "keys", keys: [["AltLeft"], ["ControlLeft", "KeyD"]] }]);
  // A channel opened later on the same file has them.
  const later = new Channel({ heard: () => {}, pages: () => {} }, { keysFile: file });
  open.push(later);
  assert.deepEqual(later.keys, [["AltLeft"], ["ControlLeft", "KeyD"]]);
  page.close();
});

test("saving no keys at all is refused, and the keys stay as they were", async () => {
  const { made, at } = await channel();
  assert.equal((await post(`${at}/keys`, { keys: [] })).status, 400);
  assert.equal((await post(`${at}/keys`, { keys: [["AltRight"]] }, "https://example.com")).status, 403);
  assert.deepEqual(made.keys, [["AltLeft"]]);
});

test("the recorder of keys is opened and closed for every page, and closing the channel closes it", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  made.record(true);
  assert.deepEqual(await page.next(), { tool: "point", working: false, file: null, line: null, at: null, recording: true });
  // A page closes it when the keys are saved or given up.
  assert.deepEqual(await (await post(`${at}/record`, { on: false })).json(), { recording: false });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  made.record(true);
  made.close();
  await made.open(0);
  assert.equal(made.recording, false);
  page.close();
});

test("a channel that is the only one says it is every page's own, and says so only to a page", async () => {
  const { at } = await channel();
  const port = Number(new URL(at).port);
  const asked = await fetch(`${at}/mine`, { headers: { Origin: PAGE } });
  assert.equal(asked.headers.get("access-control-allow-origin"), PAGE);
  assert.deepEqual(await asked.json(), { port });
  // Without a page's address there is no app to find a pi for.
  assert.deepEqual(await (await fetch(`${at}/mine`)).json(), { port: null });
  assert.equal((await fetch(`${at}/mine`, { headers: { Origin: "https://example.com" } })).status, 403);
});

test("a channel that finds the tag's port taken opens on its own, keeps a record of itself, and answers at the tag's port once it is free", async () => {
  const { made: first, at } = await channel();
  const door = Number(new URL(at).port);
  const dir = join(mkdtempSync(join(tmpdir(), "talkman-running-")), "running");
  const second = new Channel({ heard: () => {}, pages: () => {} }, { running: { dir, cwd: "/work/app" } });
  open.push(second);
  const port = await second.join(door);
  assert.notEqual(port, door);
  const kept = JSON.parse(readFileSync(join(dir, `${process.pid}.json`), "utf8"));
  assert.deepEqual({ pid: kept.pid, cwd: kept.cwd, port: kept.port }, { pid: process.pid, cwd: "/work/app", port });
  first.close();
  const until = Date.now() + 5000;
  let answered = false;
  while (!answered && Date.now() < until) {
    answered = await fetch(`http://127.0.0.1:${door}/talkman.js`).then((response) => response.status === 200, () => false);
    if (!answered) await new Promise((done) => setTimeout(done, 50));
  }
  assert.equal(answered, true);
  // Closed, it answers at neither port, and its record is gone.
  second.close();
  await assert.rejects(fetch(`http://127.0.0.1:${door}/talkman.js`));
  await assert.rejects(fetch(`http://127.0.0.1:${port}/talkman.js`));
  assert.throws(() => readFileSync(join(dir, `${process.pid}.json`)));
});

test("the tool is switched with a plain request: Inspect is pointing, Point is not, and what is no tool is refused", async () => {
  const { made, heard, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  assert.equal(made.tool, "point");
  assert.deepEqual(await (await post(`${at}/tool`, { tool: "inspect" })).json(), { tool: "inspect" });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "inspect" });
  assert.equal(made.pointing, true);
  // Asked for what is already so, nothing is told.
  assert.deepEqual(await (await post(`${at}/tool`, { tool: "inspect" })).json(), { tool: "inspect" });
  assert.deepEqual(await (await post(`${at}/tool`, { tool: "point" })).json(), { tool: "point" });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  // The switch for pointing is the same switch.
  await post(`${at}/point`, { on: true });
  assert.equal(made.tool, "inspect");
  assert.equal(made.setTool("point"), "point");
  assert.equal(made.pointing, false);
  assert.equal((await post(`${at}/tool`, { tool: "hammer" })).status, 400);
  assert.equal((await post(`${at}/tool`)).status, 400);
  assert.equal((await post(`${at}/tool`, { tool: "inspect" }, "https://example.com")).status, 403);
  assert.equal(made.tool, "point");
  assert.deepEqual(heard, [{ type: "point", on: true }, { type: "point", on: false }, { type: "point", on: true }, { type: "point", on: false }]);
  page.close();
});

test("a page is told the one tool that is on, by its name, and nothing else of which is on", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  const tools = (state: Record<string, unknown>) => ({ tool: state.tool, old: ["pointing", "pencil", "text", "comment"].filter((key) => key in state) });
  assert.deepEqual(tools(await page.next()), { tool: "point", old: [] });
  for (const tool of ["inspect", "pencil", "text", "comment", "point"] as const) {
    await post(`${at}/tool`, { tool });
    assert.deepEqual(tools(await page.next()), { tool, old: [] });
  }
  await post(`${at}/point`, { on: true });
  assert.deepEqual(tools(await page.next()), { tool: "inspect", old: [] });
  made.rest();
  assert.deepEqual(tools(await page.next()), { tool: "point", old: [] });
  page.close();
});

test("what a page keeps locked after pointing is off is still what is pointed at, until the page says it is not", async () => {
  const { made, at } = await channel();
  await post(`${at}/tool`, { tool: "inspect" });
  await post(`${at}/say`, { type: "pointed", all: [{ tag: "h1", text: "Welcome" }, { tag: "p", hover: true }] });
  await post(`${at}/tool`, { tool: "pencil" });
  assert.deepEqual(made.pointed, []);
  // The page says again what it keeps: what was locked, and nothing the pointer was only over.
  await post(`${at}/say`, { type: "pointed", kept: true, all: [{ tag: "h1", text: "Welcome" }, { tag: "p", hover: true }] });
  assert.deepEqual(made.pointed, [{ tag: "h1", text: "Welcome" }]);
  assert.equal(made.told(), 'Pointed at: <h1> "Welcome"');
  assert.deepEqual(await (await fetch(`${at}/pointed`)).json(), { pointing: false, pointed: [{ tag: "h1", text: "Welcome" }], line: 'Pointed at: <h1> "Welcome"' });
  // It is told for as long as it is kept, not for a short while only.
  await new Promise((done) => setTimeout(done, 50));
  assert.equal(made.told(), 'Pointed at: <h1> "Welcome"');
  await post(`${at}/say`, { type: "pointed", kept: true, none: true });
  assert.deepEqual(made.pointed, []);
  // Closed, nothing is kept.
  await post(`${at}/say`, { type: "pointed", kept: true, all: [{ tag: "h1", text: "Welcome" }] });
  made.close();
  assert.deepEqual(made.pointed, []);
});

test("a page that leaves Inspect for another tool is still told of what was pointed at for a short while", async () => {
  const heard: unknown[] = [];
  const made = new Channel({ heard: (said) => heard.push(said), pages: () => {} }, { linger: 150 });
  open.push(made);
  const at = `http://127.0.0.1:${await made.open(0)}`;
  await post(`${at}/tool`, { tool: "inspect" });
  await post(`${at}/say`, { type: "pointed", all: [{ tag: "h1", text: "Welcome" }] });
  await post(`${at}/tool`, { tool: "point" });
  assert.equal(made.told(), 'Pointed at: <h1> "Welcome"');
  await new Promise((done) => setTimeout(done, 250));
  assert.equal(made.told(), null);
});

/** Waits until something is so. */
async function eventually(test: () => boolean, ms = 2000) {
  const until = Date.now() + ms;
  while (!test() && Date.now() < until) await new Promise((done) => setTimeout(done, 10));
  return test();
}
const short = (lines: { kind: string; text: string }[]) => lines.map((line) => `${line.kind}: ${line.text}`);

test("a line of what pi is doing is sent to every page, numbered and timed, apart from how things stand", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  const before = Date.now();
  made.log("asked", "make it blue");
  made.log("outcome", "Changed src/page.jsx.", { ok: true });
  made.log("notice", "Something is odd.", { level: "warning" });
  await eventually(() => page.lines.length === 3);
  assert.deepEqual(short(page.lines), ["asked: make it blue", "outcome: Changed src/page.jsx.", "notice: Something is odd."]);
  assert.deepEqual(page.lines.map((line: { n: number }) => line.n), [1, 2, 3]);
  assert.equal(page.lines[1].ok, true);
  assert.equal(page.lines[2].level, "warning");
  assert.equal(page.lines.every((line: { at: number }) => line.at >= before && line.at <= Date.now()), true);
  // Every line says which pi it is of, so a page can tell one it has from one it has not.
  assert.equal(typeof page.lines[0].run, "string");
  assert.equal(new Set(page.lines.map((line: { run: string }) => line.run)).size, 1);
  // How things stand was not told again.
  made.tell({ working: true });
  assert.deepEqual(await page.next(), { working: true, file: null, line: null, at: null, tool: "point" });
  page.close();
});

test("a page that joins late is sent the lines it missed, after how things stand; only the last 200 are kept, each cut short", async () => {
  const { made, at } = await channel();
  for (let n = 1; n <= 205; n++) made.log("doing", `step ${n}`);
  made.log("model", "x".repeat(1000));
  made.log("doing", "   ");
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  await eventually(() => page.lines.length === 200);
  assert.equal(page.lines.length, 200);
  assert.equal(page.lines[0].text, "step 7");
  assert.equal(page.lines[page.lines.length - 1].kind, "model");
  assert.equal(page.lines[page.lines.length - 1].text.length <= 401, true);
  assert.equal(page.lines[page.lines.length - 1].n, 206);
  // Words on several lines are one line here.
  made.log("asked", "one\ntwo");
  await eventually(() => page.lines.length === 201);
  assert.equal(page.lines[page.lines.length - 1].text, "one two");
  page.close();
});

test("the pencil is a tool: a page is told it is on, pointing is off while it is, and either takes the other's place", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  assert.deepEqual(await (await post(`${at}/tool`, { tool: "pencil" })).json(), { tool: "pencil" });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "pencil" });
  assert.equal(made.tool, "pencil");
  assert.equal(made.pointing, false);
  // Inspect takes its place in one telling: a page never sees both on.
  assert.deepEqual(await (await post(`${at}/tool`, { tool: "inspect" })).json(), { tool: "inspect" });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "inspect" });
  assert.deepEqual(await (await post(`${at}/tool`, { tool: "pencil" })).json(), { tool: "pencil" });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "pencil" });
  // The plain switch for pointing puts the pencil down too.
  await post(`${at}/point`, { on: true });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "inspect" });
  assert.equal(made.setTool("pencil"), "pencil");
  assert.equal(made.setTool("point"), "point");
  made.setTool("pencil");
  made.close();
  await made.open(0);
  assert.equal(made.tool, "point");
  page.close();
});

test("text is a tool as the pencil is: a page is told it is on, and it, the pencil and pointing each take the others' place", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  assert.deepEqual(await (await post(`${at}/tool`, { tool: "text" })).json(), { tool: "text" });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "text" });
  assert.equal(made.tool, "text");
  assert.equal(made.pointing, false);
  assert.deepEqual(await (await post(`${at}/tool`, { tool: "pencil" })).json(), { tool: "pencil" });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "pencil" });
  assert.deepEqual(await (await post(`${at}/tool`, { tool: "text" })).json(), { tool: "text" });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "text" });
  assert.deepEqual(await (await post(`${at}/tool`, { tool: "inspect" })).json(), { tool: "inspect" });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "inspect" });
  assert.equal(made.setTool("text"), "text");
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "text" });
  assert.equal(made.setTool("point"), "point");
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point" });
  made.setTool("text");
  made.close();
  await made.open(0);
  assert.equal(made.tool, "point");
  page.close();
});

const PICTURE = `data:image/jpeg;base64,${Buffer.from("not really a picture").toString("base64")}`;

test("a page with ink is asked for its drawing, and what it sends back is given to whoever asked and to no one else", async () => {
  const { made, heard, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  // With no ink on any page there is nothing to ask for.
  assert.equal(made.inked, false);
  assert.equal(await made.drawing(200), null);
  assert.equal(page.asks.length, 0);
  await post(`${at}/say`, { type: "ink", on: true });
  assert.equal(made.inked, true);
  const asked = made.drawing(2000);
  await eventually(() => page.asks.length === 1);
  const sent = await post(`${at}/draw`, { asked: page.asks[0].n, picture: PICTURE, marks: [{ how: "on", all: [{ tag: "h1", text: "Welcome" }] }] });
  assert.deepEqual(await sent.json(), { taken: true });
  assert.deepEqual(await asked, { picture: { data: Buffer.from("not really a picture").toString("base64"), mimeType: "image/jpeg" }, clean: null, ink: null, shapes: [], marks: [{ how: "on", all: [{ tag: "h1", text: "Welcome" }] }] });
  // It was no drawing sent by itself.
  assert.equal(heard.some((said) => (said as { type: string }).type === "drawing"), false);
  // A page that takes too long is not waited for, and what it sends late is not taken: its ink stays.
  const late = made.drawing(100);
  await eventually(() => page.asks.length === 2);
  assert.equal(await late, null);
  const after = await post(`${at}/draw`, { asked: page.asks[1].n, picture: PICTURE, marks: [] });
  assert.equal(after.status, 409);
  assert.equal(heard.some((said) => (said as { type: string }).type === "drawing"), false);
  // The page says when its ink is gone, and a channel closed has none.
  // A page that has just been loaded has no ink, whatever the page before it said.
  await post(`${at}/say`, { type: "hello", url: "http://localhost:3000/" });
  assert.equal(made.inked, false);
  await post(`${at}/say`, { type: "ink", on: true });
  await post(`${at}/say`, { type: "ink", on: false });
  assert.equal(made.inked, false);
  await post(`${at}/say`, { type: "ink", on: true });
  made.close();
  assert.equal(made.inked, false);
  page.close();
});

test("a drawing is taken from a page: the picture, and what each stroke was drawn round or on", async () => {
  const { heard, at } = await channel();
  const sent = await post(`${at}/draw`, {
    picture: PICTURE,
    marks: [
      { how: "around", all: [{ tag: "DIV", text: "A card", file: "app/page.tsx", line: 9, extra: "left out" }, { tag: "not a tag!" }] },
      { how: "on", all: [{ tag: "h1", text: "Welcome" }] },
      { how: "sideways", all: [{ tag: "p" }] },
      { how: "on", all: [] },
    ],
  });
  assert.equal(sent.status, 200);
  assert.deepEqual(await sent.json(), { taken: true });
  assert.deepEqual(heard, [
    {
      type: "drawing",
      picture: { data: Buffer.from("not really a picture").toString("base64"), mimeType: "image/jpeg" },
      clean: null,
      ink: null,
      shapes: [],
      marks: [
        { how: "around", all: [{ tag: "div", text: "A card", file: "app/page.tsx", line: 9 }] },
        { how: "on", all: [{ tag: "h1", text: "Welcome" }] },
      ],
    },
  ]);
});

test("a drawing with no picture, or with what is no picture, is taken without one, and no more than twelve things in all", async () => {
  const { heard, at } = await channel();
  const many = Array.from({ length: 9 }, (_, i) => ({ tag: "li", text: `Item ${i}` }));
  assert.equal((await post(`${at}/draw`, { picture: "data:text/html;base64,PGI+", marks: [{ how: "on", all: many }, { how: "around", all: many }] })).status, 200);
  const drawn = heard[0] as { picture: unknown; marks: { how: string; all: unknown[] }[] };
  assert.equal(drawn.picture, null);
  assert.deepEqual(drawn.marks.map((mark) => [mark.how, mark.all.length]), [["on", 9], ["around", 3]]);
  assert.equal((await post(`${at}/draw`, { picture: "data:image/png;base64,not base64 at all!", marks: [] })).status, 200);
  assert.equal((heard[1] as { picture: unknown }).picture, null);
});

test("a drawing is taken with the page without its notes, the notes alone, and where each stroke is; what is not so is left out", async () => {
  const { heard, at } = await channel();
  const other = `data:image/jpeg;base64,${Buffer.from("the page alone").toString("base64")}`;
  const sent = await post(`${at}/draw`, {
    picture: PICTURE,
    clean: other,
    ink: "data:text/html;base64,PGI+",
    marks: [],
    shapes: [
      { kind: "ring", colour: "white", points: [[10, 20], [30.4, 40.6], [10, 21]] },
      { kind: "line", colour: "black", points: [[1, 2], [3, 4]], note: "left out" },
      { kind: "note", colour: "black", points: [[40, 200], [180, 200]], note: `  make   this ${"bigger ".repeat(60)}` },
      { kind: "blob", colour: "white", points: [[1, 2], [3, 4]] },
      { kind: "line", colour: "pink", points: [[1, 2], [3, 4]] },
      { kind: "line", colour: "white", points: [[1, "2"], [3, 4]] },
      { kind: "line", colour: "white", points: [[1, Infinity], [3, 4]] },
      { kind: "line", colour: "white", points: [] },
      { kind: "line", colour: "white", points: Array.from({ length: 30 }, (_, i) => [i, i]) },
      { kind: "note", colour: "white", points: [[1, 2], [3, 4]], note: "   " },
      { kind: "note", colour: "white", points: [[1, 2], [3, 4]] },
      "a ring",
      null,
    ],
  });
  assert.equal(sent.status, 200);
  const drawn = heard[0] as Record<string, unknown> & { shapes: { kind: string; colour: string; points: number[][]; note?: string }[] };
  assert.deepEqual(drawn.clean, { data: Buffer.from("the page alone").toString("base64"), mimeType: "image/jpeg" });
  assert.equal(drawn.ink, null);
  assert.deepEqual(drawn.shapes.slice(0, 2), [
    { kind: "ring", colour: "white", points: [[10, 20], [30, 41], [10, 21]] },
    { kind: "line", colour: "black", points: [[1, 2], [3, 4]] },
  ]);
  assert.equal(drawn.shapes[2].kind, "note");
  assert.equal(drawn.shapes[2].note, `make this ${"bigger ".repeat(60)}`.trim().slice(0, 200));
  assert.equal(drawn.shapes[2].note?.length, 200);
  // A stroke of more places than are told is cut to as many as are.
  assert.deepEqual(drawn.shapes.slice(3).map((shape) => [shape.kind, shape.points.length]), [["line", 16]]);
  // No more than forty in all.
  assert.equal((await post(`${at}/draw`, { picture: null, marks: [], shapes: Array.from({ length: 50 }, () => ({ kind: "line", colour: "black", points: [[1, 2], [3, 4]] })) })).status, 200);
  assert.equal((heard[1] as { shapes: unknown[] }).shapes.length, 40);
  assert.equal((await post(`${at}/draw`, { picture: null, marks: [], shapes: "a ring" })).status, 200);
  assert.deepEqual((heard[2] as { shapes: unknown[] }).shapes, []);
});

test("a drawing may be far longer than anything else a page says, but not without end, and only a page here may send one", async () => {
  const { heard, at } = await channel();
  // It carries three pictures of the page: with the notes, without them, and the notes alone.
  const big = `data:image/jpeg;base64,${"A".repeat(2_500_000)}`;
  assert.equal((await post(`${at}/draw`, { picture: big, clean: big, ink: big, marks: [] })).status, 200);
  assert.equal((heard[0] as { picture: { data: string } }).picture.data.length, 2_500_000);
  assert.equal((heard[0] as { ink: { data: string } }).ink.data.length, 2_500_000);
  assert.equal((await post(`${at}/draw`, { picture: `data:image/jpeg;base64,${"A".repeat(8_100_000)}`, marks: [] })).status, 400);
  assert.equal((await post(`${at}/draw`, { picture: PICTURE, marks: [] }, "https://example.com")).status, 403);
  assert.equal((await fetch(`${at}/draw`, { method: "POST", body: "{", headers: { Origin: PAGE } })).status, 400);
  assert.equal(heard.length, 1);
});

test("comments sent from a page are heard, and what is not a comment is not", async () => {
  const made = await channel();
  const { at } = made;
  const heard = made.heard as Record<string, unknown>[];
  const send = (body: unknown) => fetch(`${at}/comment`, { method: "POST", headers: { Origin: "http://localhost:3000" }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const taken = await send({ comments: [{ notes: ["bigger"], all: [{ tag: "h1", text: "Welcome" }] }, { notes: [], all: [] }] });
  assert.equal(taken.status, 200);
  assert.deepEqual(heard.filter((said) => said.type === "comments"), [{ type: "comments", comments: [{ notes: ["bigger"], all: [{ tag: "h1", text: "Welcome" }] }] }]);
  assert.equal((await send({ comments: [] })).status, 400);
  assert.equal((await send("nonsense")).status, 400);
  assert.equal(heard.filter((said) => said.type === "comments").length, 1);
});

test("a channel that rests still answers its pages, with no tool on and nothing pointed at, until it is woken", async () => {
  const { made, at } = await channel();
  made.setTool("pencil");
  made.rest();
  assert.equal(made.state.resting, true);
  assert.equal(made.state.tool, "point");
  assert.equal(made.tool, "point");
  assert.equal(made.told(), null);
  assert.equal(made.isOpen, true);
  assert.equal((await fetch(`${at}/talkman.js`)).status, 200);
  made.wake();
  assert.equal(made.state.resting, undefined);
});

test("comment is a tool as the pencil and text are", async () => {
  const { made, at } = await channel();
  assert.equal((await post(`${at}/tool`, { tool: "comment" })).status, 200);
  assert.equal(made.tool, "comment");
  assert.equal(made.state.tool, "comment");
  await post(`${at}/tool`, { tool: "pencil" });
  assert.equal(made.state.tool, "pencil");
  made.setTool("comment");
  made.point(true);
  assert.equal(made.state.tool, "inspect");
});

test("a page is told how the dials stand: making, on, or none and why, and the values to put back", async () => {
  const { made, at } = await channel();
  const page = await listen(`${at}/events`, PAGE);
  await page.next();
  made.tell({ dials: "making" });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point", dials: "making" });
  made.tell({ dials: "on", dialSet: { "talkman:card": { radius: 12, "shadow.blur": 4 } } });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point", dials: "on", dialSet: { "talkman:card": { radius: 12, "shadow.blur": 4 } } });
  made.tell({ dials: "none", dialsWhy: "DialKit needs React", dialSet: undefined });
  assert.deepEqual(await page.next(), { working: false, file: null, line: null, at: null, tool: "point", dials: "none", dialsWhy: "DialKit needs React" });
  page.close();
});

test("resting and closing put the dials away", async () => {
  const { made } = await channel();
  const all = { dials: "none", dialsWhy: "no React", dialSet: { "talkman:x": { a: 1 } } } as const;
  made.tell(all);
  made.rest();
  assert.equal(made.state.dials, undefined);
  assert.equal(made.state.dialsWhy, undefined);
  assert.equal(made.state.dialSet, undefined);
  made.wake();
  made.tell(all);
  made.close();
  assert.equal(made.state.dials, undefined);
  assert.equal(made.state.dialsWhy, undefined);
  assert.equal(made.state.dialSet, undefined);
});

test("the values a page's dials are at are heard, by panel and then by path", async () => {
  const { heard, at } = await channel();
  const values = { "talkman:card": { radius: 16, "shadow.blur": 8, tint: "#ff0000", on: true, spring: { type: "spring", visualDuration: 0.3, bounce: 0.2 } } };
  const sent = await post(`${at}/dials`, { values });
  assert.equal(sent.status, 200);
  assert.equal(sent.headers.get("access-control-allow-origin"), PAGE);
  assert.deepEqual(heard, [{ type: "dialValues", values }]);
});

test("what is not values for dials is refused, and nothing is heard", async () => {
  const { heard, at } = await channel();
  for (const body of ["not json", JSON.stringify(null), JSON.stringify({}), JSON.stringify({ values: "x" }), JSON.stringify({ values: [] }), JSON.stringify({ values: null }), JSON.stringify({ values: { "talkman:x": 3 } }), JSON.stringify({ values: { "talkman:x": [1] } }), JSON.stringify({ values: { a: { b: "x".repeat(200_000) } } })]) {
    const sent = await fetch(`${at}/dials`, { method: "POST", headers: { Origin: PAGE }, body });
    assert.equal(sent.status, 400, body.slice(0, 60));
  }
  assert.deepEqual(heard, []);
});

test("a page from elsewhere cannot tell the dials' values", async () => {
  const { heard, at } = await channel();
  assert.equal((await post(`${at}/dials`, { values: { "talkman:x": { a: 1 } } }, "https://example.com")).status, 403);
  assert.deepEqual(heard, []);
});

test("a page switches the dials with what it says, as anything else it says", async () => {
  const { heard, at } = await channel();
  assert.equal((await post(`${at}/say`, { type: "dials" })).status, 200);
  assert.deepEqual(heard, [{ type: "dials" }]);
});

test("the handoff is given as plain text to this machine's pages, and is not there when pi has none", async () => {
  let text: string | null = "Talkman's handoff.";
  const made = new Channel({ heard: () => {}, pages: () => {}, handoff: () => text });
  open.push(made);
  const at = `http://127.0.0.1:${await made.open(0)}`;
  const given = await fetch(`${at}/handoff`, { headers: { Origin: PAGE } });
  assert.equal(given.status, 200);
  assert.match(given.headers.get("content-type") ?? "", /text\/plain/);
  assert.equal(await given.text(), "Talkman's handoff.");
  assert.equal((await fetch(`${at}/handoff`, { headers: { Origin: "https://example.com" } })).status, 403);
  text = null;
  assert.equal((await fetch(`${at}/handoff`, { headers: { Origin: PAGE } })).status, 404);
});

test("the patterns are listed to this machine's pages, read anew each time, and are not there when pi has none to list", async () => {
  let patterns: Pattern[] | null = [{ name: "quiet-first", title: "Quiet first", about: "Emphasis comes from removing.", when: "", problem: "Everything asks to be looked at.", solution: "Take weight away.", why: "", larger: [], parts: [], standing: "used" }];
  const made = new Channel({ heard: () => {}, pages: () => {}, patterns: () => patterns });
  open.push(made);
  const at = `http://127.0.0.1:${await made.open(0)}`;
  const given = await fetch(`${at}/patterns`, { headers: { Origin: PAGE } });
  assert.equal(given.status, 200);
  assert.deepEqual(await given.json(), { patterns });
  patterns = [];
  assert.deepEqual(await (await fetch(`${at}/patterns`, { headers: { Origin: PAGE } })).json(), { patterns: [] });
  assert.equal((await fetch(`${at}/patterns`, { headers: { Origin: "https://example.com" } })).status, 403);
  patterns = null;
  assert.equal((await fetch(`${at}/patterns`, { headers: { Origin: PAGE } })).status, 404);
  const without = new Channel({ heard: () => {}, pages: () => {} });
  open.push(without);
  assert.equal((await fetch(`http://127.0.0.1:${await without.open(0)}/patterns`, { headers: { Origin: PAGE } })).status, 404);
});
