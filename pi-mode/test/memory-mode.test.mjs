// The design memory, run through pi itself: decisions made in the mode, the pattern agent as a second pi, and
// what is kept in the prompt. Both pis are answered by the scripted stand-in.
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { freePort } from "./listen.mjs";
import { notices, start } from "./rpc.mjs";

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

const BEFORE = { id: "0a1b2c3d", at: "2030-01-02T03:04:05.000Z", app: "/other", session: "s1", kind: "change", asked: "the border is too loud", changes: [{ file: "a.css", diff: "- 2\n+ 1" }] };
const page = (id, solution = "Take weight away before adding any.") => `# Quiet first\nEmphasis comes from removing.\n\nHunch: it is new.\n\n## When\nOne thing has to lead.\n\n## Problem\nEverything asks to be looked at.\n\n## Solution\n${solution}\n\n## Why\nThe eye goes to what differs.\n\n## Seen in\n- \`${id}\` The border went.\n`;
const write = (path, content) => ({ name: "write", arguments: { path, content } });
const TO_AGENT = "Bring the book up to date";
const systemOf = (request) => request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");
const asksOf = (request) => request.messages.filter((message) => message.role === "user").map((message) => (typeof message.content === "string" ? message.content : message.content.map((part) => part.text ?? "").join("\n")));

async function project(script, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), "talkman-memory-app-"));
  const [cwd, memory] = [join(dir, "app"), join(dir, "memory")];
  mkdirSync(cwd);
  mkdirSync(memory);
  writeFileSync(join(cwd, "card.css"), "a {\n  border: 2px;\n}\n");
  appendFileSync(join(memory, "decisions.jsonl"), `${JSON.stringify(BEFORE)}\n`);
  const pi = await start({ cwd, script, args: ["--talkman"], env: { TALKMAN_MEMORY: memory, TALKMAN_PATTERNS_BATCH: "2", TALKMAN_PATTERNS_WAIT: "200", ...env } });
  open.push(async () => {
    await pi.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const decisions = () => readFileSync(join(memory, "decisions.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line)).slice(1);
  return { pi, memory, cwd, decisions };
}
const thinner = { says: "thinner", then: [{ edit: { path: "card.css", oldText: "2px", newText: "1px" } }] };
const said = (pi, words) => pi.until((record) => record.type === "extension_ui_request" && record.method === "notify" && words.test(record.message));

test("what is asked and what is taken back are written down, and words that changed nothing are not", async () => {
  const { pi, decisions } = await project([thinner, { says: "weather", then: [{ text: "ok" }] }], { TALKMAN_PATTERNS_WAIT: "60000" });
  await pi.prompt("how is the weather");
  await pi.prompt("make it thinner");
  await pi.prompt("/undo");
  await pi.prompt("/redo");
  const all = decisions();
  assert.deepEqual(all.map((one) => one.kind), ["change", "undo", "redo"]);
  assert.equal(all[0].asked, "make it thinner");
  assert.equal(all[0].changes[0].file, "card.css");
  assert.match(all[0].changes[0].diff, /-   border: 2px;\n\+   border: 1px;/);
});

test("what was pointed at is written down with the change it led to", async () => {
  const port = await freePort();
  const { pi, decisions } = await project([thinner], { TALKMAN_PATTERNS_WAIT: "60000", TALKMAN_PAGE_PORT: String(port) });
  await pi.prompt("/point on");
  await fetch(`http://127.0.0.1:${port}/say`, { method: "POST", headers: { Origin: "http://localhost:3400" }, body: JSON.stringify({ type: "pointed", tag: "button", text: "Start", component: "Button", file: "src/button.jsx", line: 1 }) });
  await pi.prompt("make it thinner");
  assert.deepEqual([decisions()[0].asked, decisions()[0].pointed], ["make it thinner", 'Pointed at: <button> "Start" in Button (src/button.jsx:1)']);
});

test("the pattern agent writes a page from the decisions, and it is in the prompt once it is used", async () => {
  const { pi, memory } = await project([{ says: TO_AGENT, then: [{ calls: [write("patterns/quiet-first.md", page(BEFORE.id)), write("index.md", "mine"), write("../outside.md", "x")] }, { text: "Done" }] }, thinner, { says: "hello", then: [{ text: "hi" }] }]);
  const found = said(pi, /1 new pattern/);
  await pi.prompt("make it thinner");
  await found;
  const file = join(memory, "design-taste", "patterns", "quiet-first.md");
  assert.match(readFileSync(file, "utf8"), /status: draft\n[\s\S]*# Quiet first/);
  assert.doesNotMatch(readFileSync(join(memory, "design-taste", "index.md"), "utf8"), /mine/);

  const [agent] = pi.requests().filter((request) => asksOf(request).some((ask) => ask.includes(TO_AGENT)));
  assert.match(systemOf(agent), /You keep a designer's book of patterns/);
  assert.deepEqual([...agent.tools].sort(), ["edit", "find", "grep", "ls", "read", "write"]);
  assert.match(asksOf(agent).join("\n"), /the border is too loud[\s\S]*Said: make it thinner[\s\S]*border: 1px/);

  await pi.prompt("hello");
  assert.doesNotMatch(systemOf(pi.requests().at(-1)), /Take weight away/);
  assert.match(notices((await pi.prompt("/patterns use quiet-first")).records).join("\n"), /In use: Quiet first/);
  await pi.prompt("hello");
  assert.match(systemOf(pi.requests().at(-1)), /only when its problem is truly there[\s\S]*Take weight away/);
  await pi.prompt("make it thinner");
});

test("a page that names a decision that was never made is sent back, and left out when it stays so", async () => {
  const { pi, memory } = await project([{ says: "not decisions in the record", then: [{ calls: [write("patterns/true-one.md", page(BEFORE.id))] }, { text: "Done" }] }, { says: TO_AGENT, then: [{ calls: [write("patterns/made-up.md", page("ffffffff"))] }, { text: "Done" }] }, thinner]);
  const found = said(pi, /1 new pattern/);
  await pi.prompt("make it thinner");
  await found;
  assert.deepEqual(readdirSync(join(memory, "design-taste", "patterns")), ["true-one.md"]);
});

test("a model that cannot be asked loses nothing: the record is as it was and is read the next time", async () => {
  const { pi, memory } = await project([{ says: TO_AGENT, then: [{ fail: "no credit" }] }, thinner]);
  const failed = said(pi, /pattern agent could not/);
  await pi.prompt("make it thinner");
  await failed;
  assert.equal(existsSync(join(memory, "design-taste")), false);
  assert.equal(existsSync(join(memory, "state.json")), false);
  assert.equal(existsSync(join(memory, "reading.lock")), false);
});
