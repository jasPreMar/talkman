// What pi does with words once they are heard, run through pi itself with the scripted stand-in: when they start
// a run, when they stop a reply, when they wait. The words are posted at the door kept for that
// (TALKMAN_VOICE_PORT), so each arrives exactly when the test says. Hearing itself is in hearing.test.mjs.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { notices, start, status } from "../../pi-mode/test/rpc.mjs";

// Any free port, so a test never meets a pi that is really listening.
process.env.TALKMAN_VOICE_PORT = "0";
// How long a reply may have been in the writing and still be stopped. Short here, so the tests are quick.
process.env.TALKMAN_VOICE_TAKE_BACK_MS = "400";

const PAGE = "export default function Page() {\n  return <main><h1>Welcome</h1><button>Start</button></main>;\n}\n";

const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

async function project(script, options = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-voice-app-"));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/page.jsx"), PAGE);
  // The mode's package brings the hearing with it, so pi is started with the package alone.
  const pi = await start({ cwd, script, ...options });
  open.push(async () => {
    await pi.stop();
    rmSync(cwd, { recursive: true, force: true });
  });
  return { cwd, pi, read: (path) => readFileSync(join(cwd, path), "utf8") };
}

/** Makes sure pi is listening and gives the address of the door for words, taken from what pi said. */
async function listen(pi) {
  const turned = await pi.prompt("/voice on");
  const said = notices(turned.records).join("\n");
  const address = said.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]+/)?.[0];
  assert.ok(address, `no address in: ${said}`);
  return { address: new URL(address), turned };
}

const heard = (address, text, key = address.searchParams.get("t")) =>
  fetch(new URL(`/heard?t=${key}`, address), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });

const wordsOf = (message) => (typeof message.content === "string" ? message.content : (message.content ?? []).map((part) => part.text ?? "").join("\n"));
const askedOf = (request) => request.messages.filter((message) => message.role === "user").map(wordsOf);

/** The door's own address for asking whether it is open. */
const alive = (address) => new URL(`/alive${new URL(address).search}`, address);

test("/voice says where the door for words is, and it answers only with its key", async () => {
  const { pi } = await project([]);
  const { address, turned } = await listen(pi);
  assert.equal(status(turned.records, "voice"), "voice · listening");
  assert.equal((await fetch(alive(address))).status, 200);
  const without = await fetch(new URL("/alive", address));
  assert.equal(without.status, 403);
  // There is no page to open any more.
  assert.equal((await fetch(address)).status, 404);
});

test("with no door asked for and no one at a terminal, there is nothing to listen with, and pi says so", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-voice-app-"));
  // rpc.mjs opens the door for every pi it starts unless told otherwise.
  const pi = await start({ cwd, script: [], env: { TALKMAN_VOICE_PORT: undefined } });
  open.push(async () => {
    await pi.stop();
    rmSync(cwd, { recursive: true, force: true });
  });
  const turned = await pi.prompt("/voice on");
  assert.match(notices(turned.records).join("\n"), /nothing to listen with/i);
  assert.equal(status(turned.records, "voice"), undefined);
});

/** The address of the door for words in what pi said, or undefined. */
const addressIn = (records) => notices(records).join("\n").match(/http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]+/)?.[0];
/** Waits until something is so. */
async function eventually(test, ms = 5000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 25));
  }
}

test("switching the mode on starts listening, and switching it off stops", async () => {
  const { pi } = await project([]);
  const turned = await pi.prompt("/talkman");
  assert.equal(status(turned.records, "voice"), "voice · listening");
  const address = addressIn(turned.records);
  assert.ok(address, "pi said where the door for words is");
  assert.equal((await fetch(alive(address))).status, 200);
  const left = await pi.prompt("/talkman");
  assert.equal(status(left.records, "voice"), undefined);
  await assert.rejects(fetch(address));
});

test("started in the mode, pi is listening from the start", async () => {
  const { pi } = await project([], { args: ["--talkman"] });
  assert.equal(await eventually(() => status(pi.records, "voice")), "voice · listening");
});

test("/voice stops listening and leaves the mode on", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] }]);
  const turned = await pi.prompt("/talkman");
  const address = addressIn(turned.records);
  await pi.prompt("/voice");
  await assert.rejects(fetch(address));
  await pi.prompt("say hello");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.ok(pi.requests()[0].tools.includes("undo"), "the mode is still on");
});

test("words heard reach pi as a message, and the change is made", async () => {
  const { pi, read } = await project([{ says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] }]);
  await pi.prompt("/talkman");
  const { address } = await listen(pi);
  const settled = pi.until((record) => record.type === "agent_settled");
  const answer = await heard(address, "make it say hello");
  assert.equal(answer.status, 200);
  await settled;
  assert.deepEqual(askedOf(pi.requests()[0]), ["make it say hello"]);
  assert.match(read("src/page.jsx"), /Hello/);
});

// A reply may be stopped before the model has even been reached, so how often it was asked in all is not fixed.
// What is fixed is how often it was asked with the last words in front of it.
const askedWith = (pi, words) => pi.requests().filter((request) => askedOf(request).join("\n").includes(words)).length;
const settledTimes = (pi) => pi.records.filter((entry) => entry.record.type === "agent_settled").length;
const nth = (pi, type, n, wait = 8000) => pi.until((record) => record.type === type && pi.records.filter((entry) => entry.record.type === type).length === n, wait);
const BOTH = { calls: [{ name: "edit", arguments: { path: "src/page.jsx", edits: [{ oldText: "Welcome", newText: "Hello" }, { oldText: "Start", newText: "Begin" }] } }] };
// What the stand-in does with the first words alone. A reply that is stopped must leave no trace of it.
const ALONE = { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hi there" } }, { text: "" }] };

test("words heard while the model is writing its first reply stop it: both are answered together, as one change", async () => {
  const { pi, read } = await project([{ says: "and begin", then: [BOTH, { text: "" }] }, ALONE], { delay: 500 });
  await pi.prompt("/talkman");
  const { address } = await listen(pi);
  const started = pi.until((record) => record.type === "agent_start");
  const twice = nth(pi, "agent_settled", 2);
  await heard(address, "say hello");
  await started;
  const answer = await heard(address, "and begin");
  assert.equal((await answer.json()).given, "stopped");
  await twice;
  assert.doesNotMatch(read("src/page.jsx"), /Hi there/, "the reply that was stopped changed nothing");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/page.jsx"), /Begin/);
  assert.equal(askedWith(pi, "and begin"), 1, "the model was asked once for the whole thought");
  assert.deepEqual(askedOf(pi.requests().at(-1)), ["say hello", "and begin"], "it read both pieces, in the order they were said, each once");
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE, "the whole thought is one change, taken back together");
});

test("a third piece, heard while the whole thought is being answered, stops that reply too", async () => {
  const { pi, read } = await project(
    [{ says: "should say begin", then: [BOTH, { text: "" }] }, { says: "and the button", then: [{ edit: { path: "src/page.jsx", oldText: "Start", newText: "Stop" } }, { text: "" }] }, ALONE],
    { delay: 500 },
  );
  await pi.prompt("/talkman");
  const { address } = await listen(pi);
  const first = nth(pi, "agent_start", 1);
  const second = nth(pi, "agent_start", 2);
  const thrice = nth(pi, "agent_settled", 3);
  await heard(address, "say hello");
  await first;
  await heard(address, "and the button");
  await second;
  await heard(address, "should say begin");
  await thrice;
  assert.equal(askedWith(pi, "should say begin"), 1, "the model was asked once with all three in front of it");
  assert.deepEqual(askedOf(pi.requests().at(-1)), ["say hello", "and the button", "should say begin"]);
  assert.doesNotMatch(read("src/page.jsx"), /Hi there|Stop/, "neither reply that was stopped changed anything");
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/page.jsx"), /Begin/);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
});

test("a reply that has been in the writing for a while is not stopped: too much would be thrown away", async () => {
  const { pi, read } = await project([{ says: "and begin", then: [{ edit: { path: "src/page.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] }, ALONE], { delay: 1000 });
  await pi.prompt("/talkman");
  const { address } = await listen(pi);
  const started = pi.until((record) => record.type === "agent_start");
  const settled = pi.until((record) => record.type === "agent_settled");
  await heard(address, "say hello");
  await started;
  // Later than a reply may be stopped, and before it is written.
  await new Promise((done) => setTimeout(done, 650));
  const answer = await heard(address, "and begin");
  assert.equal((await answer.json()).given, "joined");
  await settled;
  assert.equal(stoppedIn(pi), 0, "nothing was stopped");
  assert.match(read("src/page.jsx"), /Hi there/, "the reply under way made its change");
  assert.match(read("src/page.jsx"), /Begin/, "and what waited was answered after it");
  assert.equal(settledTimes(pi), 1, "one run took both");
});

// Words that arrive at one exact moment of a run. A helper inside pi posts them then, since nothing outside pi
// can be that exact: at the `n`th time pi reports `event`.
const POSTS = (where, event, n, pieces) => `import { readFileSync } from "node:fs";
export default function (pi) {
  let seen = 0;
  pi.on(${JSON.stringify(event)}, async () => {
    if (++seen !== ${n}) return;
    const address = readFileSync(${JSON.stringify(where)}, "utf8");
    for (const text of ${JSON.stringify(pieces)}) {
      await fetch(address, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    }
  });
}
`;

/** A project whose pi also posts `pieces` to the door's address at the `n`th `event`. */
async function posting(script, event, n, pieces, options = {}) {
  const helper = join(mkdtempSync(join(tmpdir(), "talkman-voice-at-")), "at.ts");
  // The helper learns the door's address from a file, written once /voice has said it.
  const where = join(dirname(helper), "address");
  writeFileSync(helper, POSTS(where, event, n, pieces));
  const made = await project(script, { args: ["-e", helper], ...options });
  open.push(async () => rmSync(dirname(helper), { recursive: true, force: true }));
  await made.pi.prompt("/talkman");
  const { address } = await listen(made.pi);
  writeFileSync(where, new URL(`/heard?t=${address.searchParams.get("t")}`, address).href);
  return { ...made, address };
}

test("a piece heard while a reply is being stopped waits with the piece that stopped it, and they reach the model together", async () => {
  // The helper posts the last piece as the stopped run ends, before pi has settled.
  const { pi, read, address } = await posting([{ says: "should say begin", then: [BOTH, { text: "" }] }, ALONE], "agent_end", 1, ["should say begin"], { delay: 500 });
  const started = pi.until((record) => record.type === "agent_start");
  const twice = nth(pi, "agent_settled", 2);
  await heard(address, "say hello");
  await started;
  await heard(address, "and the button");
  await twice;
  assert.equal(askedWith(pi, "and the button"), 1, "the model was asked once for what followed, not once for each piece");
  assert.deepEqual(askedOf(pi.requests().at(-1)), ["say hello", "and the button\nshould say begin"]);
  assert.doesNotMatch(read("src/page.jsx"), /Hi there/);
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/page.jsx"), /Begin/);
  await pi.prompt("/undo");
  assert.equal(read("src/page.jsx"), PAGE);
});

// A reply that looks before it changes: its first reply reads the file, its second makes the edit.
const LOOKS = { says: "say hello", then: [{ calls: [{ name: "read", arguments: { path: "src/page.jsx" } }] }, { edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] };
const BUTTON = { says: "and the button\nshould say begin", then: [{ edit: { path: "src/page.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] };
const stoppedIn = (pi) => pi.records.map((entry) => entry.record).filter((record) => record.type === "extension_ui_request" && /Stopped/.test(JSON.stringify(record))).length;

test("words heard once a tool of the reply has started stop nothing: they wait, and join when the reply ends", async () => {
  const { pi, read, address } = await posting([BUTTON, LOOKS], "tool_execution_start", 1, ["and the button", "should say begin"]);
  const settled = pi.until((record) => record.type === "agent_settled");
  await heard(address, "say hello");
  await settled;
  assert.equal(stoppedIn(pi), 0, "nothing was stopped");
  assert.equal(settledTimes(pi), 1, "one run took it all");
  assert.equal(pi.requests().length, 2, "the model was asked once for what waited, not once for each piece");
  assert.equal(askedOf(pi.requests()[1]).at(-1), "and the button\nshould say begin");
  assert.match(read("src/page.jsx"), /Begin/);
});

test("words heard during a later reply of a run stop nothing: they wait, and join when that reply ends", async () => {
  const { pi, read, address } = await posting([BUTTON, LOOKS], "turn_start", 2, ["and the button", "should say begin"], { delay: 300 });
  const settled = pi.until((record) => record.type === "agent_settled");
  await heard(address, "say hello");
  await settled;
  assert.equal(stoppedIn(pi), 0, "nothing was stopped");
  assert.equal(settledTimes(pi), 1, "one run took it all");
  assert.match(read("src/page.jsx"), /Hello/, "the reply under way made its change");
  assert.match(read("src/page.jsx"), /Begin/, "and what waited was answered after it");
  assert.equal(askedOf(pi.requests().at(-1)).at(-1), "and the button\nshould say begin");
});

// Words that arrive after the model's last reply of a run, before pi has settled. A helper inside pi posts them
// at that moment, since nothing outside pi can be that exact.
const AT_THE_END = (where) => `import { readFileSync } from "node:fs";
export default function (pi) {
  let sent = false;
  pi.on("agent_end", async () => {
    if (sent) return;
    sent = true;
    const address = readFileSync(${JSON.stringify(where)}, "utf8");
    for (const text of ["and the button", "should say begin"]) {
      await fetch(address, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) });
    }
  });
}
`;

test("words heard as a run ends start the next run together, as one message", async () => {
  const helper = join(mkdtempSync(join(tmpdir(), "talkman-voice-end-")), "end.ts");
  // The helper learns the door's address from a file, written once /voice has said it.
  const where = join(dirname(helper), "address");
  writeFileSync(helper, AT_THE_END(where));
  const { pi, read } = await project(
    [
      { says: "say hello", then: [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Hello" } }, { text: "" }] },
      { says: "and the button\nshould say begin", then: [{ edit: { path: "src/page.jsx", oldText: "Start", newText: "Begin" } }, { text: "" }] },
    ],
    { args: ["-e", helper] },
  );
  open.push(async () => rmSync(dirname(helper), { recursive: true, force: true }));
  await pi.prompt("/talkman");
  const { address } = await listen(pi);
  writeFileSync(where, new URL(`/heard?t=${address.searchParams.get("t")}`, address).href);
  const twice = pi.until((record) => record.type === "agent_settled" && pi.records.filter((entry) => entry.record.type === "agent_settled").length === 2, 8000);
  await heard(address, "say hello");
  await twice;
  assert.match(read("src/page.jsx"), /Hello/);
  assert.match(read("src/page.jsx"), /Begin/);
  assert.equal(pi.requests().length, 2);
  assert.equal(askedOf(pi.requests()[1]).at(-1), "and the button\nshould say begin");
});

test("words without the door's key are refused and reach nothing", async () => {
  const { pi } = await project([]);
  const { address } = await listen(pi);
  const answer = await heard(address, "delete everything", "0000");
  assert.equal(answer.status, 403);
  const empty = await heard(address, "   ");
  assert.equal(empty.status, 400);
  await new Promise((done) => setTimeout(done, 300));
  assert.equal(pi.requests().length, 0);
});

test("/voice again stops listening: the door is shut", async () => {
  const { pi } = await project([]);
  const { address } = await listen(pi);
  const turned = await pi.prompt("/voice");
  assert.match(notices(turned.records).join("\n"), /no longer listening/i);
  assert.equal(status(turned.records, "voice"), undefined);
  await assert.rejects(fetch(address));
});
