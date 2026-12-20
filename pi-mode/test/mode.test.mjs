// The mode, run through pi itself: pi in its RPC mode, in a temporary folder, with the scripted stand-in.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { notices, start, status } from "./rpc.mjs";

const PAGE = 'import { Button } from "./button";\n\nexport default function Page() {\n  return <main><h1>Welcome</h1><Button /></main>;\n}\n';
const BUTTON = 'export function Button() {\n  return <button className="plain">Start</button>;\n}\n';

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

/** A small project in a temporary folder, and pi started in it. */
async function project(script, options = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-pi-app-"));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/page.jsx"), PAGE);
  writeFileSync(join(cwd, "src/button.jsx"), BUTTON);
  const pi = await start({ cwd, script, ...options });
  open.push(async () => {
    await pi.stop();
    rmSync(cwd, { recursive: true, force: true });
  });
  const read = (path) => readFileSync(join(cwd, path), "utf8");
  return { cwd, pi, read };
}

const edit = (path, oldText, newText) => ({ name: "edit", arguments: { path, edits: [{ oldText, newText }] } });
const both = { calls: [edit("src/page.jsx", "Welcome", "Hello"), edit("./src/button.jsx", "Start", "Begin")] };
const systemOf = (request) => request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");
/** The latest the model was told about how to work: the last system message of a request. */
const latestSystemOf = (request) => request.messages.filter((message) => message.role === "system").at(-1)?.content ?? "";
/** How Talkman's role opens, and words that are only in pi's own prompt. */
const ROLE = /You are in Talkman mode/;
const PIS_OWN = /coding assistant/;
const wordsOf = (message) => (typeof message.content === "string" ? message.content : (message.content ?? []).map((part) => part.text ?? "").join("\n"));

test("with the mode off, pi is as it was: its own tools and no rules", async () => {
  const { pi } = await project([{ says: "hello", then: [{ text: "hi" }] }]);
  await pi.prompt("hello");
  const [request] = pi.requests();
  assert.ok(request.tools.includes("bash"));
  assert.ok(!request.tools.includes("undo"));
  assert.doesNotMatch(systemOf(request), ROLE);
  assert.match(systemOf(request), PIS_OWN);
});

test("/talkman gives the model the role and only tools that read and edit", async () => {
  const { pi } = await project([{ says: "hello", then: [{ text: "hi" }] }]);
  const turned = await pi.prompt("/talkman");
  assert.match(notices(turned.records).join("\n"), /Talkman mode is on/);
  assert.equal(status(turned.records), "talkman");
  await pi.prompt("hello");
  const [request] = pi.requests();
  assert.deepEqual([...request.tools].sort(), ["edit", "find", "grep", "read", "redo", "reset", "undo", "write"]);
  assert.match(systemOf(request), ROLE);
  assert.match(systemOf(request), /You are not being spoken to/);
});

test("in the mode the role stands in place of pi's own words: nothing tells the model to reply, or to name files", async () => {
  const { pi } = await project([{ says: "hello", then: [{ text: "hi" }] }], { args: ["--talkman"] });
  await pi.prompt("hello");
  const system = systemOf(pi.requests()[0]);
  assert.match(system, ROLE);
  assert.doesNotMatch(system, PIS_OWN);
  assert.doesNotMatch(system, /concise in your responses/i);
  assert.doesNotMatch(system, /Show file paths/i);
  assert.doesNotMatch(system, /Pi documentation/i);
  assert.doesNotMatch(system, /<talkman>/, "the role is the opening of the prompt, not a section added to pi's");
});

test("in the mode pi's own guidance for the tools the model has is kept", async () => {
  const { pi } = await project([{ says: "hello", then: [{ text: "hi" }] }], { args: ["--talkman"] });
  await pi.prompt("hello");
  assert.match(systemOf(pi.requests()[0]), /<editing>[\s\S]*oldText[\s\S]*<\/editing>/);
});

test("the mode switched on part way: the model is told the role, and that pi's own words no longer hold", async () => {
  const { pi } = await project([{ says: "hello", then: [{ text: "hi" }] }, { says: "again", then: [{ text: "hi" }] }]);
  await pi.prompt("hello");
  await pi.prompt("/talkman");
  await pi.prompt("again");
  const latest = latestSystemOf(pi.requests().at(-1));
  assert.match(latest, ROLE);
  assert.match(latest, /<editing>/);
  assert.doesNotMatch(latest, /concise in your responses/i);
});

test("the mode switched off part way: the model is given pi's own words back", async () => {
  const { pi } = await project([{ says: "hello", then: [{ text: "hi" }] }, { says: "again", then: [{ text: "hi" }] }], { args: ["--talkman"] });
  await pi.prompt("hello");
  await pi.prompt("/talkman");
  await pi.prompt("again");
  const latest = latestSystemOf(pi.requests().at(-1));
  assert.match(latest, PIS_OWN);
  assert.match(latest, /concise in your responses/i);
  assert.doesNotMatch(latest, ROLE);
});

test("/talkman again gives pi's own tools back and takes the rules away", async () => {
  const { pi } = await project([{ says: "hello", then: [{ text: "hi" }] }]);
  await pi.prompt("/talkman");
  const turned = await pi.prompt("/talkman");
  assert.match(notices(turned.records).join("\n"), /Talkman mode is off/);
  await pi.prompt("hello");
  const [request] = pi.requests();
  assert.ok(request.tools.includes("bash"));
  assert.ok(!request.tools.includes("undo"));
  assert.doesNotMatch(systemOf(request), ROLE);
  assert.match(systemOf(request), PIS_OWN);
});

test("a run that edits two files is one step: one line names both, and one undo puts both back", async () => {
  const { pi, read } = await project([{ says: "say hello and begin", then: [both, { text: "" }] }]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("say hello and begin");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/button.jsx"), /Begin/);
  assert.deepEqual(notices(ran.records), ["Changed src/page.jsx and src/button.jsx."]);
  assert.equal(status(ran.records), "talkman · Changed src/page.jsx and src/button.jsx.");

  const undone = await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
  assert.equal(read("src/button.jsx"), BUTTON);
  assert.deepEqual(notices(undone.records), ["Took back the last change: src/page.jsx and src/button.jsx."]);
  assert.equal(pi.requests().length, 1, "undo does not ask the model");

  const redone = await pi.prompt("/redo");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/button.jsx"), /Begin/);
  assert.deepEqual(notices(redone.records), ["Put the change back: src/page.jsx and src/button.jsx."]);
});

test("after an undo, the model is told at its next turn, once", async () => {
  const { pi } = await project([
    { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
    { says: "what now", then: [{ text: "nothing" }] },
    { says: "and again", then: [{ text: "nothing" }] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  await pi.prompt("/undo");
  await pi.prompt("what now");
  await pi.prompt("and again");
  const requests = pi.requests();
  const told = (request) => request.messages.filter((message) => message.role === "user").map(wordsOf).filter((words) => /took back your last change/.test(words));
  assert.equal(told(requests[1]).length, 1);
  assert.match(told(requests[1])[0], /as they were before it: src\/page\.jsx\./);
  assert.equal(told(requests[2]).length, 1, "the note is not given a second time");
});

test("when the edit fails and nothing changes, it says so whatever the model said", async () => {
  const { pi, read } = await project([{ says: "make it bold", then: [{ edit: { path: "src/page.jsx", oldText: "not in the file", newText: "x" } }, { text: "Done, the heading is bold now." }] }]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("make it bold");
  assert.equal(read("src/page.jsx"), PAGE);
  assert.deepEqual(notices(ran.records), ["Nothing changed. An edit to src/page.jsx could not be made."]);
});

test("when the model only answers, nothing is announced, and the status says nothing changed", async () => {
  const { pi } = await project([{ says: "is it centred", then: [{ text: "No, it is on the left." }] }]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("is it centred");
  assert.deepEqual(notices(ran.records), []);
  assert.equal(status(ran.records), "talkman · Nothing changed.");
});

test("/undo leaves alone a file changed by something else since, and says so", async () => {
  const { cwd, pi, read } = await project([{ says: "say hello and begin", then: [both, { text: "" }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello and begin");
  writeFileSync(join(cwd, "src/button.jsx"), "changed by hand\n");
  const undone = await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
  assert.equal(read("src/button.jsx"), "changed by hand\n");
  assert.deepEqual(notices(undone.records), ["Took back the last change: src/page.jsx. Left src/button.jsx alone: it was changed since."]);
});

test("undo removes a file the step made, in a folder the step made", async () => {
  const { cwd, pi } = await project([{ says: "add a card", then: [{ write: { path: "src/parts/card.jsx", content: "export const Card = () => <div />;\n" } }, { text: "" }] }]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("add a card");
  assert.deepEqual(notices(ran.records), ["Made src/parts/card.jsx."]);
  assert.ok(existsSync(join(cwd, "src/parts/card.jsx")));
  await pi.prompt("/undo");
  assert.ok(!existsSync(join(cwd, "src/parts/card.jsx")));
});

test("with nothing to undo or redo, it says so", async () => {
  const { pi } = await project([]);
  assert.deepEqual(notices((await pi.prompt("/undo")).records), ["Nothing to undo."]);
  assert.deepEqual(notices((await pi.prompt("/redo")).records), ["Nothing to redo."]);
});

test("the model takes the last change back with the undo tool, as one undo and not an edit", async () => {
  const { pi, read } = await project([
    { says: "say hello and begin", then: [both, { text: "" }] },
    { says: "go back", then: [{ calls: [{ name: "undo", arguments: {} }] }, { text: "" }] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello and begin");
  const back = await pi.prompt("go back");
  assert.equal(read("src/page.jsx"), PAGE);
  assert.equal(read("src/button.jsx"), BUTTON);
  assert.deepEqual(notices(back.records), ["Took back the last change: src/page.jsx and src/button.jsx."]);
  const redone = await pi.prompt("/redo");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.deepEqual(notices(redone.records), ["Put the change back: src/page.jsx and src/button.jsx."]);
});

test("--talkman starts with the mode on", async () => {
  const { pi } = await project([{ says: "hello", then: [{ text: "hi" }] }], { args: ["--talkman"] });
  await pi.prompt("hello");
  const [request] = pi.requests();
  assert.ok(!request.tools.includes("bash"));
  assert.match(systemOf(request), ROLE);
});

test("steps are only kept while the mode is on", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] }]);
  const ran = await pi.prompt("say hello");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.deepEqual(notices(ran.records), []);
  assert.deepEqual(notices((await pi.prompt("/undo")).records), ["Nothing to undo."]);
});

test("/undo while a run is under way stops it and takes back what it had written", async () => {
  // The reply that edits also looks at a file, so the run goes on after the edit and is still under way.
  const { pi, read } = await project(
    [{ says: "say hello", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello"), { name: "read", arguments: { path: "src/button.jsx" } }] }, { edit: { path: "src/button.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] }],
    { delay: 400 },
  );
  await pi.prompt("/talkman");
  const wrote = pi.until((record) => record.type === "tool_execution_end" && record.toolName === "edit");
  const running = pi.prompt("say hello");
  await wrote;
  assert.match(read("src/page.jsx"), /Hello/);
  const undone = await pi.prompt("/undo");
  await running;
  assert.equal(read("src/page.jsx"), PAGE);
  assert.equal(read("src/button.jsx"), BUTTON);
  assert.deepEqual(notices(undone.records).slice(-1), ["Took back the last change: src/page.jsx."]);
  assert.ok(notices(pi.records).includes("Stopped. Changed src/page.jsx."));
});

test("the model cannot go back with the undo tool once it has edited in the same reply", async () => {
  const { pi, read } = await project([
    { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
    { says: "begin, then go back", then: [{ calls: [edit("src/button.jsx", "Start", "Begin"), { name: "undo", arguments: {} }] }, { text: "" }] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  const ran = await pi.prompt("begin, then go back");
  assert.match(read("src/page.jsx"), /Hello/, "the earlier step stays");
  assert.match(read("src/button.jsx"), /Begin/);
  assert.deepEqual(notices(ran.records), ["Changed src/button.jsx."]);
  const refused = pi.requests().at(-1).messages.filter((message) => message.role === "tool").map(wordsOf).at(-1);
  assert.match(refused, /already edited files in this reply/);
});

test("an edit that fails and is then put right is a change, with no failure said", async () => {
  const { pi, read } = await project([
    { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "not there", newText: "x" } }, { edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
  ]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("say hello");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.deepEqual(notices(ran.records), ["Changed src/page.jsx."]);
});

test("a session carried on keeps the mode and the steps", async () => {
  const home = mkdtempSync(join(tmpdir(), "talkman-pi-kept-"));
  const script = [{ says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] }, { says: "hi", then: [{ text: "hi" }] }];
  const first = await project(script, { home, session: true });
  open.push(() => rmSync(home, { recursive: true, force: true }));
  await first.pi.prompt("/talkman");
  await first.pi.prompt("say hello");
  await first.pi.stop();

  const again = await start({ cwd: first.cwd, script, home, session: true, args: ["--continue"] });
  open.push(() => again.stop());
  await again.prompt("hi");
  assert.match(systemOf(again.requests().at(-1)), ROLE, "the mode is still on");
  assert.ok(!again.requests().at(-1).tools.includes("bash"));
  const undone = await again.prompt("/undo");
  assert.deepEqual(notices(undone.records), ["Took back the last change: src/page.jsx."]);
  assert.equal(first.read("src/page.jsx"), PAGE);
});

test("a file the model names in pi's other ways is still the file that is kept", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [{ edit: { path: "@src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] }]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("say hello");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.deepEqual(notices(ran.records), ["Changed src/page.jsx."]);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
});

// What follows was added after a review found the mode's state wrong in these cases.

const tools = (request) => [...request.tools].sort();
const hello = [{ says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] }, { says: "hi", then: [{ text: "hi" }] }];

/** A project whose session is kept, so pi can be stopped and carried on. */
async function kept(script, args = []) {
  const home = mkdtempSync(join(tmpdir(), "talkman-pi-kept-"));
  open.push(() => rmSync(home, { recursive: true, force: true }));
  const first = await project(script, { home, session: true, args });
  const carryOn = async (more = []) => {
    const pi = await start({ cwd: first.cwd, script, home, session: true, args: ["--continue", ...more] });
    open.push(() => pi.stop());
    return pi;
  };
  return { ...first, carryOn };
}

test("leaving the mode gives back the tools pi had, whatever they were", async () => {
  const { pi } = await project(hello, { args: ["--tools", "read,bash,grep"] });
  await pi.prompt("/talkman");
  await pi.prompt("/talkman");
  await pi.prompt("hi");
  assert.deepEqual(tools(pi.requests().at(-1)), ["bash", "grep", "read"]);
});

test("a session started with --talkman and carried on is still in the mode, and leaving it gives pi's tools back", async () => {
  const { pi, carryOn } = await kept(hello, ["--talkman"]);
  await pi.prompt("hi");
  await pi.stop();
  const again = await carryOn();
  await again.prompt("hi");
  assert.match(systemOf(again.requests().at(-1)), ROLE);
  await again.prompt("/talkman");
  await again.prompt("hi");
  assert.deepEqual(tools(again.requests().at(-1)), ["bash", "edit", "read", "write"]);
  assert.doesNotMatch(systemOf(again.requests().at(-1)), ROLE);
});

test("the mode left off stays off when the session is carried on, with pi's own tools", async () => {
  const { pi, carryOn } = await kept(hello);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  await pi.prompt("/talkman");
  await pi.stop();
  const again = await carryOn();
  await again.prompt("hi");
  assert.deepEqual(tools(again.requests().at(-1)), ["bash", "edit", "read", "write"]);
  assert.doesNotMatch(systemOf(again.requests().at(-1)), ROLE);
});

test("--talkman on a session carried on switches the mode on, though it was left off", async () => {
  const { pi, carryOn } = await kept(hello);
  await pi.prompt("/talkman");
  await pi.prompt("hi");
  await pi.prompt("/talkman");
  await pi.stop();
  const again = await carryOn(["--talkman"]);
  await again.prompt("hi");
  assert.match(systemOf(again.requests().at(-1)), ROLE);
  assert.ok(!again.requests().at(-1).tools.includes("bash"));
});

test("something asked while a run is under way is a step of its own", async () => {
  const { pi, read } = await project(
    [
      { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
      { says: "and begin", then: [{ edit: { path: "src/button.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] },
    ],
    { delay: 300 },
  );
  await pi.prompt("/talkman");
  // Asked while the model is still answering the first: once its edit is made the run would be over.
  const started = pi.until((record) => record.type === "agent_start");
  const first = pi.prompt("say hello");
  await started;
  await pi.prompt("and begin", { streamingBehavior: "followUp" });
  await first;
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/button.jsx"), /Begin/);
  const said = notices(pi.records);
  assert.ok(said.includes("Changed src/page.jsx."), said.join(" | "));
  assert.ok(said.includes("Changed src/button.jsx."), said.join(" | "));
  await pi.prompt("/undo");
  assert.match(read("src/page.jsx"), /Hello/, "only what was asked last is taken back");
  assert.equal(read("src/button.jsx"), BUTTON);
});

test("an edit that fails after another to the same file was made is said", async () => {
  const { pi } = await project([
    { says: "say hello", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello"), edit("src/page.jsx", "not there", "x")] }, { text: "Both done." }] },
  ]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("say hello");
  assert.deepEqual(notices(ran.records), ["Changed src/page.jsx. An edit to src/page.jsx could not be made."]);
});

test("an edit pi refuses before it runs is said, whatever the model said", async () => {
  const { pi } = await project([{ says: "make it bold", then: [{ calls: [{ name: "edit", arguments: {} }] }, { text: "Done, it is bold." }] }]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("make it bold");
  assert.deepEqual(notices(ran.records), ["Nothing changed. An edit could not be made."]);
});

test("/undo while a run has written nothing stops it, and leaves the change before it alone", async () => {
  const { pi, read } = await project(
    [
      { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
      { says: "and begin", then: [{ edit: { path: "src/button.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] },
    ],
    { delay: 300 },
  );
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  const began = pi.until((record) => record.type === "agent_start");
  const running = pi.prompt("and begin");
  await began;
  const undone = await pi.prompt("/undo");
  await running;
  assert.deepEqual(notices(undone.records).slice(-1), ["Stopped before it changed anything."]);
  assert.match(read("src/page.jsx"), /Hello/);
  assert.equal(read("src/button.jsx"), BUTTON);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
});

test("/reset puts every file back as it was at the start in one step, without asking the model, and one /undo brings it all back", async () => {
  const { cwd, pi, read } = await project([
    { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
    { says: "begin, with a card", then: [{ calls: [edit("src/button.jsx", "Start", "Begin"), { name: "write", arguments: { path: "src/card.jsx", content: "export const Card = () => <div />;\n" } }] }, { text: "" }] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  await pi.prompt("begin, with a card");
  const reset = await pi.prompt("/reset");
  assert.equal(read("src/page.jsx"), PAGE);
  assert.equal(read("src/button.jsx"), BUTTON);
  assert.ok(!existsSync(join(cwd, "src/card.jsx")));
  assert.deepEqual(notices(reset.records), ["Put everything back as it was at the start: src/page.jsx, src/button.jsx and src/card.jsx."]);
  assert.equal(pi.requests().length, 2, "reset does not ask the model");

  const undone = await pi.prompt("/undo");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/button.jsx"), /Begin/);
  assert.ok(existsSync(join(cwd, "src/card.jsx")));
  assert.deepEqual(notices(undone.records), ["Took back the last change: src/page.jsx, src/button.jsx and src/card.jsx."]);
  await pi.prompt("/redo");
  assert.equal(read("src/page.jsx"), PAGE);
  assert.deepEqual(notices((await pi.prompt("/reset")).records), ["Nothing to reset."]);
});

test("/reset leaves alone a file changed by something else since, and says so", async () => {
  const { cwd, pi, read } = await project([{ says: "say hello and begin", then: [both, { text: "" }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello and begin");
  writeFileSync(join(cwd, "src/button.jsx"), "changed by hand\n");
  const reset = await pi.prompt("/reset");
  assert.equal(read("src/page.jsx"), PAGE);
  assert.equal(read("src/button.jsx"), "changed by hand\n");
  assert.deepEqual(notices(reset.records), ["Put everything back as it was at the start: src/page.jsx. Left src/button.jsx alone: it was changed since."]);
});

test("after a reset, the model is told at its next turn that every change went back", async () => {
  const { pi } = await project([
    { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
    { says: "what now", then: [{ text: "nothing" }] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  await pi.prompt("/reset");
  await pi.prompt("what now");
  const told = pi.requests()[1].messages.filter((message) => message.role === "user").map(wordsOf).filter((words) => /took back every change you made/.test(words));
  assert.equal(told.length, 1);
  assert.match(told[0], /as they were at the start: src\/page\.jsx\./);
});

test("/reset while a run is under way stops it, and puts back what it wrote with every change before it", async () => {
  const { pi, read } = await project(
    [
      { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
      { says: "and begin", then: [{ calls: [edit("src/button.jsx", "Start", "Begin"), { name: "read", arguments: { path: "src/page.jsx" } }] }, { edit: { path: "src/page.jsx", oldText: "Hello", newText: "Hi" } }, { text: "" }] },
    ],
    { delay: 400 },
  );
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  const wrote = pi.until((record) => record.type === "tool_execution_end" && record.toolName === "edit");
  const running = pi.prompt("and begin");
  await wrote;
  assert.match(read("src/button.jsx"), /Begin/);
  const reset = await pi.prompt("/reset");
  await running;
  assert.equal(read("src/page.jsx"), PAGE);
  assert.equal(read("src/button.jsx"), BUTTON);
  assert.deepEqual(notices(reset.records).slice(-1), ["Put everything back as it was at the start: src/page.jsx and src/button.jsx."]);
});

test("/reset while a run has written nothing stops it, and still puts back the changes before it", async () => {
  const { pi, read } = await project(
    [
      { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
      { says: "and begin", then: [{ edit: { path: "src/button.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] },
    ],
    { delay: 300 },
  );
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  const began = pi.until((record) => record.type === "agent_start");
  const running = pi.prompt("and begin");
  await began;
  const reset = await pi.prompt("/reset");
  await running;
  assert.deepEqual(notices(reset.records).slice(-1), ["Put everything back as it was at the start: src/page.jsx."]);
  assert.equal(read("src/page.jsx"), PAGE);
  assert.equal(read("src/button.jsx"), BUTTON);
});

test("the model resets with the reset tool when asked to start over, and one /undo brings it back", async () => {
  const { pi, read } = await project([
    { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
    { says: "and begin", then: [{ edit: { path: "src/button.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] },
    { says: "start over", then: [{ calls: [{ name: "reset", arguments: {} }] }, { text: "" }] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  await pi.prompt("and begin");
  const back = await pi.prompt("start over");
  assert.equal(read("src/page.jsx"), PAGE);
  assert.equal(read("src/button.jsx"), BUTTON);
  assert.deepEqual(notices(back.records), ["Put everything back as it was at the start: src/page.jsx and src/button.jsx."]);
  await pi.prompt("/undo");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/button.jsx"), /Begin/);
});

test("a file named with another kind of space is the file that is kept", async () => {
  const { cwd, pi, read } = await project([{ says: "say hello", then: [{ edit: { path: "src/my\u00A0card.jsx", oldText: "Card", newText: "Hello" } }, { text: "" }] }]);
  writeFileSync(join(cwd, "src/my card.jsx"), "Card\n");
  await pi.prompt("/talkman");
  const ran = await pi.prompt("say hello");
  assert.equal(read("src/my card.jsx"), "Hello\n");
  assert.deepEqual(notices(ran.records), ["Changed src/my card.jsx."]);
  await pi.prompt("/undo");
  assert.equal(read("src/my card.jsx"), "Card\n");
});

test("the mode cannot be switched while a run is under way, so a step is never cut in two", async () => {
  const { pi } = await project([{ says: "say hello and begin", then: [both, { text: "" }] }], { delay: 300 });
  await pi.prompt("/talkman");
  const started = pi.until((record) => record.type === "agent_start");
  const running = pi.prompt("say hello and begin");
  await started;
  const switched = await pi.prompt("/talkman");
  assert.match(notices(switched.records).join("\n"), /when pi has finished/);
  const ran = await running;
  assert.deepEqual(notices(ran.records).slice(-1), ["Changed src/page.jsx and src/button.jsx."]);
});

test("with the mode off, /undo does not stop what pi is doing", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] }], { delay: 300 });
  const began = pi.until((record) => record.type === "agent_start");
  const running = pi.prompt("say hello");
  await began;
  const undone = await pi.prompt("/undo");
  assert.match(notices(undone.records).join("\n"), /pi is working/);
  const ran = await running;
  assert.match(read("src/page.jsx"), /Hello/);
  assert.equal(ran.records.find((entry) => entry.record.type === "agent_settled").record.aborted, false);
});

test("the model is still told of an undo when pi was closed before it was next asked", async () => {
  const { pi, carryOn } = await kept(hello);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  await pi.prompt("/undo");
  await pi.stop();
  const again = await carryOn();
  await again.prompt("hi");
  const told = again.requests().at(-1).messages.filter((message) => message.role === "user").map(wordsOf);
  assert.ok(told.some((words) => /took back your last change/.test(words)));
});

// A run that is over when its edits are made. pi would ask the model once more after every edit, and the
// model would answer in words: a second wait, and a reply the designer was never to get.

test("in the mode a run is over when its edit is made: the model is not asked again", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "I changed the heading." }] }]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("say hello");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.equal(pi.requests().length, 1, "the model was asked once");
  assert.deepEqual(notices(ran.records), ["Changed src/page.jsx."]);
});

test("several edits made in one reply end the run together", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [both, { text: "Both done." }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/button.jsx"), /Begin/);
  assert.equal(pi.requests().length, 1);
});

test("an edit that could not be made does not end the run: the model is asked again, and puts it right", async () => {
  const { pi, read } = await project([
    { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "not there", newText: "x" } }, { edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "Done." }] },
  ]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("say hello");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.equal(pi.requests().length, 2, "asked again after the edit that failed, and not after the one that was made");
  assert.deepEqual(notices(ran.records), ["Changed src/page.jsx."]);
});

test("one edit of several that could not be made does not end the run", async () => {
  const { pi, read } = await project([
    { says: "say hello", then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello"), edit("src/button.jsx", "not there", "x")] }, { edit: { path: "src/button.jsx", oldText: "Start", newText: "Begin" } }, { text: "Done." }] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/button.jsx"), /Begin/);
  assert.equal(pi.requests().length, 2);
});

test("a reply that looks at a file as well as editing is carried on, and the run ends at the edit that follows", async () => {
  const { pi, read } = await project([
    {
      says: "say hello",
      then: [{ calls: [edit("src/page.jsx", "Welcome", "Hello"), { name: "read", arguments: { path: "src/button.jsx" } }] }, { edit: { path: "src/button.jsx", oldText: "Start", newText: "Begin" } }, { text: "Done." }],
    },
  ]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("say hello");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/button.jsx"), /Begin/);
  assert.equal(pi.requests().length, 2, "asked again after the look, and not after the last edit");
  assert.deepEqual(notices(ran.records), ["Changed src/page.jsx and src/button.jsx."]);
});

test("with the mode off, pi asks the model again after an edit, as it always did", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "Done." }] }]);
  await pi.prompt("say hello");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.equal(pi.requests().length, 2);
  const again = pi.requests()[1];
  assert.match(systemOf(again), PIS_OWN);
});

test("the role says the run ends with its edits, so everything a change needs goes in one reply", async () => {
  const { pi } = await project([{ says: "hello", then: [{ text: "" }] }]);
  await pi.prompt("/talkman");
  await pi.prompt("hello");
  assert.match(systemOf(pi.requests()[0]), /you are not asked again/);
});

// Words that reach pi at the very end of a run. With the run over at its edit, the last thing in it is a tool's
// result and not a reply, so this is the one place where what pi does with words still waiting is new.
const LATE = (when) => `export default function (pi) {
  let sent = false;
  pi.on("${when}", async () => {
    if (sent) return;
    sent = true;
    pi.sendUserMessage("and begin", { deliverAs: "steer" });
  });
}
`;

for (const [when, name] of [
  ["turn_end", "words that arrive as the edit is made are taken up, as a step of their own"],
  ["agent_end", "words that arrive as the run ends are taken up, as a step of their own"],
]) {
  test(name, async () => {
    const helper = join(mkdtempSync(join(tmpdir(), "talkman-pi-late-")), "late.ts");
    writeFileSync(helper, LATE(when));
    open.push(async () => rmSync(dirname(helper), { recursive: true, force: true }));
    const { pi, read } = await project(
      [
        { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
        { says: "and begin", then: [{ edit: { path: "src/button.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] },
      ],
      { args: ["-e", helper] },
    );
    await pi.prompt("/talkman");
    const ran = await pi.prompt("say hello");
    assert.match(read("src/page.jsx"), /Hello/);
    assert.match(read("src/button.jsx"), /Begin/, "the words that came late were acted on");
    assert.equal(pi.requests().length, 2, "one request for each thing said, and none between");
    assert.deepEqual(notices(ran.records), ["Changed src/page.jsx.", "Changed src/button.jsx."]);
    await pi.prompt("/undo");
    assert.match(read("src/page.jsx"), /Hello/, "only what was said last is taken back");
    assert.equal(read("src/button.jsx"), BUTTON);
  });
}

// What the model is shown after an edit. pi's own tool says only that a block was replaced, so the model never
// sees the file after its own changes, and reads it again before the next one: a whole reply spent looking.
const shownOf = (request) => request.messages.filter((message) => message.role === "tool").map(wordsOf);
const numbered = (count) => Array.from({ length: count }, (_, i) => `line ${i + 1}`).join("\n") + "\n";

test("after an edit in the mode, the model is shown the file as it now is", async () => {
  const { pi, read } = await project([
    { says: "and begin", then: [{ edit: { path: "src/button.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] },
    { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
  ]);
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  assert.equal(pi.requests().length, 1, "the run still ends at its edit");
  await pi.prompt("and begin");
  const shown = shownOf(pi.requests().at(-1)).at(-1);
  assert.match(shown, /^Successfully replaced 1 block/, "pi's own line comes first");
  assert.ok(shown.includes(read("src/page.jsx")), `the whole file, as it is after the edit, is in: ${shown}`);
  assert.match(shown, /Hello/);
});

test("after an edit that could not be made, the model is shown pi's reason and the file as it is", async () => {
  const { pi } = await project([
    { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "not there", newText: "x" } }, { edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
  ]);
  await pi.prompt("/talkman");
  const ran = await pi.prompt("say hello");
  const shown = shownOf(pi.requests()[1]).at(-1);
  assert.match(shown, /Could not/, "pi's own reason is kept");
  assert.ok(shown.includes(PAGE), `the file, which the edit did not change, is in: ${shown}`);
  assert.deepEqual(notices(ran.records), ["Changed src/page.jsx."], "and the failure is still counted as before");
});

test("after an edit to a long file, the model is shown the part around the change, and told which lines", async () => {
  const { cwd, pi } = await project([
    { says: "and begin", then: [{ edit: { path: "src/button.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] },
    { says: "say hello", then: [{ edit: { path: "src/long.txt", oldText: "line 200\n", newText: "line two hundred\n" } }, { text: "" }] },
  ]);
  writeFileSync(join(cwd, "src/long.txt"), numbered(400));
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  await pi.prompt("and begin");
  const shown = shownOf(pi.requests().at(-1)).at(-1);
  assert.match(shown, /Lines 160 to 240 of 400/);
  assert.match(shown, /line two hundred/);
  assert.match(shown, /line 160\n/);
  assert.match(shown, /line 240(\n|$)/);
  assert.doesNotMatch(shown, /line 159\n/, "nothing before the part around the change");
  assert.doesNotMatch(shown, /line 241/, "and nothing after it");
});

test("edits far apart in a long file do not bring the whole file back", async () => {
  const { cwd, pi } = await project([
    { says: "and begin", then: [{ edit: { path: "src/button.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] },
    { says: "say hello", then: [{ calls: [{ name: "edit", arguments: { path: "src/long.txt", edits: [{ oldText: "line 100\n", newText: "line one hundred\n" }, { oldText: "line 900\n", newText: "line nine hundred\n" }] } }] }, { text: "" }] },
  ]);
  writeFileSync(join(cwd, "src/long.txt"), numbered(1000));
  await pi.prompt("/talkman");
  await pi.prompt("say hello");
  await pi.prompt("and begin");
  const shown = shownOf(pi.requests().at(-1)).at(-1);
  assert.match(shown, /line one hundred/);
  assert.match(shown, /Lines 60 to 359 of 1000/, "it is told which lines it has, so it knows what it has not");
  assert.ok(shown.split("\n").length < 320, `no more than a long file's worth of lines: ${shown.split("\n").length}`);
});

test("with the mode off, what the model is shown after an edit is pi's own, unchanged", async () => {
  const { pi } = await project([{ says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "Done." }] }]);
  await pi.prompt("say hello");
  assert.deepEqual(shownOf(pi.requests()[1]), ["Successfully replaced 1 block(s) in src/page.jsx."]);
});

test("the role says the file is shown after an edit, so the model has no reason to read it again", async () => {
  const { pi } = await project([]);
  await pi.prompt("/talkman");
  await pi.prompt("anything");
  assert.match(systemOf(pi.requests()[0]), /shown the file as it now is/);
});
