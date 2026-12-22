// The side agent: a second pi, started after a run, that adds dials to the files the run changed.
// Its model is the scripted stand-in, never a real one.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, test } from "node:test";
import { askOf, makeDials, sweep } from "../dials/side.ts";
import { DIAL_RULES, ROOT_RULES } from "../dials/rules.ts";
import { piBin, start } from "./rpc.mjs";
import { serve } from "./standin.mjs";

const CARD = 'export function Card() {\n  return <div className="card rounded-xl">Hi</div>;\n}\n';
const CARD_BEFORE = 'export function Card() {\n  return <div className="card">Hi</div>;\n}\n';
const OTHER = "export const other = 1;\n";
const LAYOUT = 'export default function Layout({ children }) {\n  return <body>{children}</body>;\n}\n';
const MOUNT = '"use client";\nexport default function TalkmanDials() {\n  return null;\n}\n';

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

/**
 * An app in a temporary folder, the stand-in, and pi's settings folder pointing at it. The env is set for the
 * test, as a parent pi's would be, and put back after. PI_BIN is a small script that notes each child's pid
 * and arguments and then becomes pi, so the test can see what was started and that it is gone.
 */
async function setup(script, { delay = 0, models = ["scripted"], settings, hold = false } = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-side-app-"));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/card.jsx"), CARD);
  writeFileSync(join(cwd, "src/other.jsx"), OTHER);
  writeFileSync(join(cwd, "src/layout.jsx"), LAYOUT);
  const home = mkdtempSync(join(tmpdir(), "talkman-side-home-"));
  const log = join(home, "requests.jsonl");
  const model = await serve(script, { log, delay });
  writeFileSync(join(home, "models.json"), JSON.stringify({ providers: { standin: { baseUrl: model.url, api: "openai-completions", apiKey: "none", models: models.map((id) => ({ id })) } } }));
  writeFileSync(join(home, "settings.json"), JSON.stringify({ defaultProvider: "standin", defaultModel: models[0], ...settings }));
  const pids = join(home, "pids");
  const bin = join(home, "pi.sh");
  // With hold, pi is kept alive when its parent goes: its stdin stays open and its output goes nowhere, as
  // though pi did not end by itself when its pipes close. (What is run behind has no stdin on Linux, so it is
  // handed on by number.) So only Talkman's own measures can end it.
  const cwds = join(home, "cwds");
  const plain = `#!/bin/sh\necho "$ $*" >> "${pids}"\npwd >> "${cwds}"\nexec "${piBin()}" "$@"\n`;
  const held = `#!/bin/sh\npwd >> "${cwds}"\nexec 3<&0\n( cat <&3; sleep 5 ) | "${piBin()}" "$@" > /dev/null 2>"${home}/held-err" &\necho "$! $*" >> "${pids}"\necho "$$" >> "${pids}.groups"\nwait\n`;
  writeFileSync(bin, hold ? held : plain);
  chmodSync(bin, 0o755);
  const saved = {};
  const env = { PI_CODING_AGENT_DIR: home, PI_OFFLINE: "1", PI_BIN: bin };
  for (const [name, value] of Object.entries(env)) {
    saved[name] = process.env[name];
    process.env[name] = value;
  }
  const started = () => (existsSync(pids) ? readFileSync(pids, "utf8").trim().split("\n").filter(Boolean).map((line) => ({ pid: Number(line.split(" ")[0]), args: line.split(" ").slice(1) })) : []);
  open.push(async () => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    // No child is left running when a test ends: nor, when held, what holds it.
    for (const group of existsSync(`${pids}.groups`) ? readFileSync(`${pids}.groups`, "utf8").trim().split("\n").map(Number) : []) {
      try {
        process.kill(-group, "SIGKILL");
      } catch {
        // Gone.
      }
    }
    // A child the test had to kill here is a failure, but the stand-in is closed and the folders removed all the same.
    const left = started().filter(({ pid }) => alive(pid));
    for (const { pid } of left) process.kill(pid, "SIGKILL");
    await model.close();
    rmSync(cwd, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
    assert.deepEqual(left, [], "no child pi was left running");
  });
  const requests = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []);
  const read = (path) => readFileSync(join(cwd, path), "utf8");
  /** The folder each child was started in. */
  const folders = () => (existsSync(cwds) ? readFileSync(cwds, "utf8").trim().split("\n").filter(Boolean) : []);
  return { cwd, home, requests, read, started, folders };
}

const asked = (cwd, more = {}) => ({ cwd, words: "make the card rounder", files: [{ path: join(cwd, "src/card.jsx"), before: CARD_BEFORE, after: CARD }], ...more });
const edit = (path, oldText, newText) => ({ name: "edit", arguments: { path, edits: [{ oldText, newText }] } });
const systemOf = (request) => request.messages.filter((message) => message.role === "system").map((message) => message.content).join("\n");
const wordsOf = (message) => (typeof message.content === "string" ? message.content : (message.content ?? []).map((part) => part.text ?? "").join("\n"));
const userOf = (request) => request.messages.filter((message) => message.role === "user").map(wordsOf).join("\n");
const toolResultsOf = (request) => request.messages.filter((message) => message.role === "tool").map(wordsOf).join("\n");

test("the child edits a copy of the step's files in a folder of its own: the real file is not touched, and the copy's text is given back", async () => {
  const { cwd, read, requests, folders } = await setup([{ says: "rounder", then: [{ calls: [edit("src/card.jsx", "<div", "<div data-dialled")] }] }]);
  const made = await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(read("src/card.jsx"), CARD, "the real file is as the step left it");
  assert.match(made.texts.get(join(cwd, "src/card.jsx")), /<div data-dialled/);
  assert.equal(made.edits, 1);
  assert.equal(made.started, true);
  assert.equal(made.timedOut, false);
  assert.equal(requests().length, 1, "the model is not asked again after its edits");
  const [folder] = folders();
  assert.ok(folder && !folder.startsWith(realpathSync(cwd)) && folder !== realpathSync(cwd), `started in ${folder}, not the app`);
  assert.equal(existsSync(folder), false, "the folder is removed");
});

test("a file beside the app's folder is copied too, named as it is from the app: the copy is edited and the real file is not", async () => {
  const beside = mkdtempSync(join(tmpdir(), "talkman-side-beside-"));
  open.push(async () => rmSync(beside, { recursive: true, force: true }));
  writeFileSync(join(beside, "card.jsx"), CARD);
  const name = `../${basename(beside)}/card.jsx`;
  const { cwd, requests } = await setup([{ says: "rounder", then: [{ calls: [edit(name, "<div", "<div data-dialled")] }] }]);
  const made = await makeDials({ cwd, words: "make the card rounder", files: [{ path: join(beside, "card.jsx"), before: CARD_BEFORE, after: CARD }] }, new AbortController().signal);
  assert.ok(userOf(requests()[0]).includes(`File: ${name}`), userOf(requests()[0]));
  assert.equal(readFileSync(join(beside, "card.jsx"), "utf8"), CARD, "the real file is not touched");
  assert.match(made.texts.get(join(beside, "card.jsx")), /<div data-dialled/);
});

test("every tool call the child makes is noted in order, with the file named as it is from the app, and pi's own error for one that failed", async () => {
  const { cwd } = await setup([{ says: "rounder", then: [{ calls: [{ name: "read", arguments: { path: "src/card.jsx" } }] }, { calls: [edit("src/card.jsx", "<span", "<span data-dialled")] }, { text: "" }] }]);
  const made = await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(made.edits, 0);
  assert.equal(made.tried.length, 2, JSON.stringify(made.tried));
  assert.deepEqual(made.tried[0], { tool: "read", path: "src/card.jsx", ok: true });
  assert.equal(made.tried[1].tool, "edit");
  assert.equal(made.tried[1].path, "src/card.jsx");
  assert.equal(made.tried[1].ok, false);
  assert.match(made.tried[1].why, /Could not find/i, made.tried[1].why);
});

test("an edit of a file the child was not given is noted as refused, with the reason the child's extension gave", async () => {
  const { cwd, read } = await setup([{ says: "rounder", then: [{ calls: [edit("src/other.jsx", "other", "dialled")] }, { text: "" }] }]);
  const made = await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(read("src/other.jsx"), OTHER);
  assert.equal(made.tried.length, 1, JSON.stringify(made.tried));
  assert.equal(made.tried[0].tool, "edit");
  assert.equal(made.tried[0].path, "src/other.jsx");
  assert.equal(made.tried[0].ok, false);
  assert.match(made.tried[0].why, /^Refused: .*Only the files you were shown may be edited/, made.tried[0].why);
});

test("no more than 40 tool calls are noted", async () => {
  const reads = Array.from({ length: 45 }, () => ({ calls: [{ name: "read", arguments: { path: "src/card.jsx" } }] }));
  const { cwd } = await setup([{ says: "rounder", then: [...reads, { text: "" }] }]);
  const made = await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(made.tried.length, 40);
});

test("the child may read any file of the app: one that was not copied is read from the app's folder", async () => {
  const { cwd, requests } = await setup([{ says: "rounder", then: [{ calls: [{ name: "read", arguments: { path: "src/other.jsx" } }] }, { text: "" }] }]);
  await makeDials(asked(cwd), new AbortController().signal);
  assert.ok(toolResultsOf(requests()[1]).includes(OTHER.trim()), toolResultsOf(requests()[1]));
});

test("a child that makes no edit gives back the copy as it was, with no edits", async () => {
  const { cwd } = await setup([{ says: "rounder", then: [{ text: "" }] }]);
  const made = await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(made.texts.get(join(cwd, "src/card.jsx")), CARD);
  assert.equal(made.edits, 0);
  assert.equal(made.started, true);
});

test("a pi that cannot be found: makeDials resolves, not started, with no exit code", async () => {
  const { cwd } = await setup([]);
  process.env.PI_BIN = join(cwd, "no-such-pi");
  const made = await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(made.started, false);
  assert.equal(made.exit, null);
});

test("a pi that ends before it answers: makeDials resolves, not started, with its exit code", async () => {
  const { cwd, home } = await setup([]);
  const bin = join(home, "ends.sh");
  writeFileSync(bin, "#!/bin/sh\nexit 3\n");
  chmodSync(bin, 0o755);
  process.env.PI_BIN = bin;
  const made = await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(made.started, false);
  assert.equal(made.exit, 3);
});

test("a folder for the copies that cannot be made: makeDials throws nothing, starts nothing, and says why", async () => {
  const { cwd, started } = await setup([]);
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = join(cwd, "no-such-folder", "deeper");
  try {
    const made = await makeDials(asked(cwd), new AbortController().signal);
    assert.equal(made.started, false);
    assert.match(made.why ?? "", /folder/);
  } finally {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
  }
  assert.equal(started().length, 0);
});

/** A stand-in for pi that answers the prompt with `lines`, then ends with `code`. */
function fakePi(home, lines, code = 0) {
  const bin = join(home, "fake.sh");
  writeFileSync(bin, `#!/bin/sh\nread line\n${lines.map((line) => `echo '${JSON.stringify(line)}'`).join("\n")}\nexit ${code}\n`);
  chmodSync(bin, 0o755);
  process.env.PI_BIN = bin;
}

test("a prompt pi refuses: not started, with pi's own reason", async () => {
  const { cwd, home } = await setup([]);
  fakePi(home, [{ type: "response", id: "dials", command: "prompt", success: false, error: "No model selected" }], 1);
  const made = await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(made.started, false);
  assert.equal(made.refused, "No model selected");
});

test("a pi that answers and ends at once is read to its end: it took the prompt", async () => {
  const { cwd, home } = await setup([]);
  for (let i = 0; i < 5; i++) {
    fakePi(home, [{ type: "response", id: "dials", command: "prompt", success: true }, { type: "agent_settled" }], 0);
    const made = await makeDials(asked(cwd), new AbortController().signal);
    assert.equal(made.started, true, `try ${i}`);
    assert.equal(made.exit, 0);
  }
});

test("a child that takes longer than the limit is ended, and makeDials says so", async () => {
  const { cwd, started } = await setup([{ says: "rounder", then: [{ text: "" }] }], { delay: 3000 });
  process.env.TALKMAN_DIALS_LONGEST = "800";
  try {
    const at = performance.now();
    const made = await makeDials(asked(cwd), new AbortController().signal);
    assert.ok(performance.now() - at < 2500, `ended in ${Math.round(performance.now() - at)} ms`);
    assert.equal(made.timedOut, true);
    assert.equal(alive(started()[0].pid), false);
  } finally {
    delete process.env.TALKMAN_DIALS_LONGEST;
  }
});

test("the child is told the dial rules, the designer's words, and each changed file before and after", async () => {
  const { cwd, requests } = await setup([{ says: "rounder", then: [{ text: "" }] }]);
  await makeDials(asked(cwd), new AbortController().signal);
  const [first] = requests();
  assert.equal(systemOf(first), DIAL_RULES);
  const user = userOf(first);
  assert.match(user, /make the card rounder/);
  assert.match(user, /src\/card\.jsx/);
  assert.ok(user.includes(CARD_BEFORE), "the file before the change");
  assert.ok(user.includes(CARD), "the file after the change");
  assert.deepEqual([...first.tools].sort(), ["edit", "read"]);
});

test("an edit of a file the run did not change is refused, and the model is told", async () => {
  const { cwd, read, requests } = await setup([{ says: "rounder", then: [{ calls: [edit("src/other.jsx", "1", "2")] }, { text: "" }] }]);
  await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(read("src/other.jsx"), OTHER);
  const second = requests()[1];
  assert.ok(second, "the model is asked again after a refusal");
  assert.match(toolResultsOf(second), /refused/i);
});

test("a tool other than read and edit is refused", async () => {
  const { cwd, read, requests } = await setup([{ says: "rounder", then: [{ calls: [{ name: "write", arguments: { path: "src/card.jsx", content: "gone" } }, { name: "bash", arguments: { command: "echo gone > src/other.jsx" } }] }, { text: "" }] }]);
  await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(read("src/card.jsx"), CARD);
  assert.equal(read("src/other.jsx"), OTHER);
  const results = toolResultsOf(requests()[1]);
  assert.match(results, /write/);
  assert.match(results, /bash/);
});

test("aborting stops the child at once: the promise resolves quickly and no child is left", async () => {
  const { cwd, requests, started } = await setup([{ says: "rounder", then: [{ text: "" }] }], { delay: 1500 });
  const control = new AbortController();
  const done = makeDials(asked(cwd), control.signal);
  // The model has been asked, and is slow to answer.
  while (!requests().length) await new Promise((wait) => setTimeout(wait, 20));
  const at = performance.now();
  control.abort();
  await done;
  assert.ok(performance.now() - at < 500, `resolved in ${Math.round(performance.now() - at)} ms`);
  const [child] = started();
  assert.ok(child, "a child was started");
  assert.equal(alive(child.pid), false);
});

// Repairs: a judge looks at the copies each time the child settles, and a complaint is its next prompt.
const COMPLAINT = "Your edit was not accepted: put it right.";
/** A judge that complains while the copy holds `bad`, and notes what it was given each time. */
function judgeOf(cwd, bad = "data-broken") {
  const seen = [];
  const judge = (texts, tried) => {
    seen.push({ text: texts.get(join(cwd, "src/card.jsx")), tried: tried.map((call) => ({ ...call })) });
    return texts.get(join(cwd, "src/card.jsx"))?.includes(bad) ? COMPLAINT : null;
  };
  return { judge, seen };
}

test("a judge's complaint is sent to the same child as its next prompt, and what the child then makes is given back", async () => {
  const { cwd, requests, started } = await setup([
    { says: "rounder", then: [{ calls: [edit("src/card.jsx", "<div", "<div data-broken")] }] },
    { says: COMPLAINT, then: [{ calls: [edit("src/card.jsx", "data-broken", "data-dialled")] }] },
  ]);
  const { judge, seen } = judgeOf(cwd);
  const made = await makeDials(asked(cwd), new AbortController().signal, judge);
  assert.equal(made.repairs, 1);
  assert.deepEqual(made.complaints, [COMPLAINT]);
  assert.match(made.texts.get(join(cwd, "src/card.jsx")), /<div data-dialled/);
  assert.equal(started().length, 1, "one child, kept alive for the repair");
  assert.equal(seen.length, 2, "judged each time it settled");
  assert.match(seen[0].text, /data-broken/);
  const last = requests().at(-1);
  assert.ok(JSON.stringify(last.messages).includes("make the card rounder"), "the repair is asked with what came before");
  assert.equal(userOf(last).split(COMPLAINT).length, 2, "the complaint is asked once");
});

test("no more than two repairs are asked: three runs in all", async () => {
  const { cwd } = await setup([
    { says: "rounder", then: [{ calls: [edit("src/card.jsx", "<div", "<div data-broken")] }] },
    { says: COMPLAINT, then: [{ calls: [edit("src/card.jsx", "<div data-broken", "<div data-broken data-again")] }] },
  ]);
  const { judge, seen } = judgeOf(cwd);
  const made = await makeDials(asked(cwd), new AbortController().signal, judge);
  assert.equal(made.repairs, 2);
  assert.equal(made.complaints.length, 2);
  assert.equal(seen.length, 2, "the third run is not judged here: no repair would follow");
  assert.equal(made.texts.get(join(cwd, "src/card.jsx")).split("data-again").length - 1, 2, "both repairs made their edit");
});

test("a judge is given the calls of the run it judges: a failed edit is in them", async () => {
  const { cwd } = await setup([{ says: "rounder", then: [{ calls: [edit("src/card.jsx", "<span", "<span data-dialled")] }] }]);
  const { judge, seen } = judgeOf(cwd);
  const made = await makeDials(asked(cwd), new AbortController().signal, judge);
  assert.equal(made.repairs, 0);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].tried.length, 1);
  assert.equal(seen[0].tried[0].ok, false);
});

test("an abort during a repair ends the child at once and removes its folder", async () => {
  const { cwd, requests, started, folders } = await setup([
    { says: "rounder", then: [{ calls: [edit("src/card.jsx", "<div", "<div data-broken")] }] },
    { says: COMPLAINT, then: [{ wait: 5000, text: "" }] },
  ]);
  const control = new AbortController();
  const done = makeDials(asked(cwd), control.signal, judgeOf(cwd).judge);
  const until = Date.now() + 10_000;
  while (!requests().some((request) => userOf(request).includes(COMPLAINT))) {
    assert.ok(Date.now() < until, "the repair was asked");
    await new Promise((wait) => setTimeout(wait, 20));
  }
  const at = performance.now();
  control.abort();
  const made = await done;
  assert.ok(performance.now() - at < 500, `resolved in ${Math.round(performance.now() - at)} ms`);
  assert.equal(made.repairs, 1);
  assert.equal(alive(started()[0].pid), false);
  assert.equal(existsSync(folders()[0]), false, "the folder is removed");
});

test("the time limit covers the repairs: a slow repair is ended with the rest", async () => {
  const { cwd, started } = await setup([
    { says: "rounder", then: [{ calls: [edit("src/card.jsx", "<div", "<div data-broken")] }] },
    { says: COMPLAINT, then: [{ wait: 6000, text: "" }] },
  ]);
  process.env.TALKMAN_DIALS_LONGEST = "2000";
  try {
    const at = performance.now();
    const made = await makeDials(asked(cwd), new AbortController().signal, judgeOf(cwd).judge);
    assert.ok(performance.now() - at < 3500, `ended in ${Math.round(performance.now() - at)} ms`);
    assert.equal(made.timedOut, true);
    assert.equal(made.repairs, 1);
    assert.equal(alive(started()[0].pid), false);
  } finally {
    delete process.env.TALKMAN_DIALS_LONGEST;
  }
});

test("without a judge, a child that settles is ended as before, with no repairs", async () => {
  const { cwd, requests } = await setup([{ says: "rounder", then: [{ calls: [edit("src/card.jsx", "<div", "<div data-broken")] }] }]);
  const made = await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(made.repairs, 0);
  assert.deepEqual(made.complaints, []);
  assert.equal(requests().length, 1);
});

test("an abort before the start starts nothing", async () => {
  const { cwd, started } = await setup([]);
  const control = new AbortController();
  control.abort();
  await makeDials(asked(cwd), control.signal);
  assert.equal(started().length, 0);
});

test("with root, the child is told the root rules and may add a line to a file the run did not change", async () => {
  const root = "src/talkman-dials.jsx";
  const script = [{ says: "talkman-dials", then: [{ calls: [edit("src/layout.jsx", "{children}</body>", "{children}<TalkmanDials /></body>"), edit("src/layout.jsx", "export default", 'import TalkmanDials from "./talkman-dials";\nexport default')] }] }];
  const { cwd, read, requests } = await setup(script);
  writeFileSync(join(cwd, root), MOUNT);
  await makeDials({ cwd, words: "", files: [{ path: join(cwd, root), before: null, after: MOUNT }], root: join(cwd, root) }, new AbortController().signal);
  const [first] = requests();
  assert.equal(systemOf(first), ROOT_RULES);
  assert.ok(userOf(first).includes(MOUNT), "the mount file is shown");
  assert.match(read("src/layout.jsx"), /import TalkmanDials from "\.\/talkman-dials";/);
  assert.match(read("src/layout.jsx"), /\{children\}<TalkmanDials \/><\/body>/);
});

test("with root, an edit that takes anything away is refused", async () => {
  const root = "src/talkman-dials.jsx";
  const script = [{ says: "talkman-dials", then: [{ calls: [edit("src/layout.jsx", "<body>{children}</body>", "<TalkmanDials />")] }, { text: "" }] }];
  const { cwd, read, requests } = await setup(script);
  writeFileSync(join(cwd, root), MOUNT);
  await makeDials({ cwd, words: "", files: [{ path: join(cwd, root), before: null, after: MOUNT }], root: join(cwd, root) }, new AbortController().signal);
  assert.equal(read("src/layout.jsx"), LAYOUT);
  assert.match(toolResultsOf(requests()[1]), /refused/i);
});

test("provider and model are passed on when given, and neither flag is passed when not", async () => {
  const { cwd, requests, started } = await setup([{ says: "rounder", then: [{ text: "" }] }], { models: ["usual", "chosen"] });
  await makeDials(asked(cwd, { provider: "standin", model: "chosen" }), new AbortController().signal);
  await makeDials(asked(cwd), new AbortController().signal);
  const [given, plain] = started();
  assert.deepEqual(given.args.slice(given.args.indexOf("--provider"), given.args.indexOf("--provider") + 2), ["--provider", "standin"]);
  assert.deepEqual(given.args.slice(given.args.indexOf("--model"), given.args.indexOf("--model") + 2), ["--model", "chosen"]);
  assert.ok(!plain.args.includes("--provider") && !plain.args.includes("--model"), plain.args.join(" "));
  assert.deepEqual(requests().map((request) => request.model), ["chosen", "usual"]);
});

test("the child loads no extension but its own: not the ones pi finds, not the ones its settings name", async () => {
  const marker = (name) => `export default function () { require("node:fs").writeFileSync(${JSON.stringify(name)}, "loaded"); }\n`;
  const { cwd, home } = await setup([{ says: "rounder", then: [{ text: "" }] }, { says: "hello", then: [{ text: "" }] }]);
  const found = join(home, "found-loaded");
  const named = join(home, "named-loaded");
  mkdirSync(join(home, "extensions"));
  writeFileSync(join(home, "extensions", "found.js"), marker(found).replace("export default function", "module.exports = function"));
  writeFileSync(join(home, "named.js"), marker(named).replace("export default function", "module.exports = function"));
  writeFileSync(join(home, "settings.json"), JSON.stringify({ defaultProvider: "standin", defaultModel: "scripted", extensions: [join(home, "named.js")] }));
  await makeDials(asked(cwd), new AbortController().signal);
  assert.equal(existsSync(found), false, "a discovered extension was not loaded");
  assert.equal(existsSync(named), false, "an extension named in settings was not loaded");
  // The same settings, with a plain pi: both are loaded. So the check above can fail.
  const pi = await start({ cwd, home, extension: null, model: null });
  await pi.prompt("hello");
  await pi.stop();
  assert.equal(existsSync(found), true);
  assert.equal(existsSync(named), true);
});

test("only --provider is passed when a provider is given with no model", async () => {
  const { cwd, started } = await setup([{ says: "rounder", then: [{ text: "" }] }]);
  await makeDials(asked(cwd, { provider: "standin" }), new AbortController().signal);
  const [child] = started();
  assert.deepEqual(child.args.slice(child.args.indexOf("--provider"), child.args.indexOf("--provider") + 2), ["--provider", "standin"]);
  assert.ok(!child.args.includes("--model"), child.args.join(" "));
});

test("with root, an edit outside the app's source is refused: above it, outside it, through a link, its package, or Talkman's file by another case", async () => {
  const outside = mkdtempSync(join(tmpdir(), "talkman-side-outside-"));
  open.push(async () => rmSync(outside, { recursive: true, force: true }));
  for (const name of ["x.jsx", "y.jsx", "z.jsx"]) writeFileSync(join(outside, name), OTHER);
  const root = "src/talkman-dials.jsx";
  const calls = [
    edit(`../${basename(outside)}/x.jsx`, "1", "12"),
    edit(join(outside, "y.jsx"), "1", "12"),
    edit("src/link/z.jsx", "1", "12"),
    edit("package.json", "{", "{ "),
    edit("SRC/TALKMAN-DIALS.JSX", "return null;", "return null; "),
  ];
  const { cwd, read, requests } = await setup([{ says: "talkman-dials", then: [{ calls }, { text: "" }] }]);
  writeFileSync(join(cwd, root), MOUNT);
  writeFileSync(join(cwd, "package.json"), "{}\n");
  symlinkSync(outside, join(cwd, "src/link"));
  await makeDials({ cwd, words: "", files: [{ path: join(cwd, root), before: null, after: MOUNT }], root: join(cwd, root) }, new AbortController().signal);
  for (const name of ["x.jsx", "y.jsx", "z.jsx"]) assert.equal(readFileSync(join(outside, name), "utf8"), OTHER, name);
  assert.equal(read("package.json"), "{}\n");
  assert.equal(read(root), MOUNT);
  assert.equal(toolResultsOf(requests()[1]).match(/Refused/g)?.length, calls.length);
});

test("sweep removes the folders of side agents whose pi is gone, and leaves those of a pi still running", () => {
  const dead = spawnSync(process.execPath, ["-e", ""]).pid;
  const gone = mkdtempSync(join(tmpdir(), `talkman-dials-${dead}-`));
  mkdirSync(join(gone, "tree"));
  const alive = mkdtempSync(join(tmpdir(), `talkman-dials-${process.ppid}-`));
  open.push(async () => rmSync(alive, { recursive: true, force: true }));
  sweep();
  assert.equal(existsSync(gone), false);
  assert.equal(existsSync(alive), true);
});

test("a file is fenced with more backticks than any run of them in it", () => {
  const text = "const a = `x`;\n// ```` four\n";
  const ask = askOf({ cwd: "/app", words: "w", files: [{ path: "/app/a.js", before: null, after: text }] });
  assert.match(ask, /^`````\n/m);
  assert.doesNotMatch(ask, /^````\n/m);
});

/**
 * A parent that calls makeDials against a slow stand-in, sent `signal` once the child has asked the model.
 * With `lingers`, the parent has a handler of its own for the signal that keeps it alive 3 s more, as a pi
 * putting itself in order does: so the child cannot be ending only because its parent is gone.
 */
async function parentSignalled(signal, { lingers = false } = {}) {
  const script = [{ says: "rounder", then: [{ calls: [edit("src/card.jsx", "<div", "<div data-dialled")] }] }];
  const { cwd, home, read, requests, started, folders } = await setup(script, { delay: 1500, hold: true });
  const side = fileURLToPath(new URL("../dials/side.ts", import.meta.url));
  const file = join(home, "parent.mjs");
  const own = lingers ? `process.on(${JSON.stringify(signal)}, () => setTimeout(() => process.exit(0), 3000));\n` : "";
  writeFileSync(file, `${own}import { makeDials } from ${JSON.stringify(side)};\nawait makeDials(JSON.parse(process.argv[2]), new AbortController().signal);\n`);
  const parent = spawn(process.execPath, [file, JSON.stringify(asked(cwd))], { stdio: "ignore" });
  const gone = new Promise((done) => parent.on("exit", (code, by) => done({ code, by, at: performance.now() })));
  open.push(async () => {
    parent.kill("SIGKILL");
    await gone;
  });
  const asking = performance.now();
  while (!requests().length) {
    assert.ok(performance.now() - asking < 15_000, "the child asked the model");
    await new Promise((wait) => setTimeout(wait, 20));
  }
  const at = performance.now();
  parent.kill(signal);
  const [child] = started();
  assert.ok(child, "a child was started");
  while (alive(child.pid) && performance.now() - at < 2000) await new Promise((wait) => setTimeout(wait, 20));
  assert.equal(alive(child.pid), false, "the child is gone within 2 s");
  if (lingers) assert.equal(alive(parent.pid), true, "the parent is still there: its own handler was left to decide");
  // Past the time the model's edit would have come.
  await new Promise((wait) => setTimeout(wait, Math.max(0, 2000 - (performance.now() - at))));
  assert.equal(read("src/card.jsx"), CARD);
  const [folder] = folders();
  assert.ok(folder, "the child's folder is known");
  assert.equal(existsSync(dirname(folder)), false, "the folder the copy was made in is removed");
  return { ended: await gone, at };
}

test("a parent ended with SIGTERM takes its child and its folder with it, and the parent still ends by the signal", async () => {
  const { ended, at } = await parentSignalled("SIGTERM");
  assert.equal(ended.by, "SIGTERM", "the signal was not swallowed");
  assert.ok(ended.at - at < 1000);
});

test("a parent with its own SIGINT handler: the child is ended and its folder removed at the signal, while the parent stays to put itself in order", async () => {
  await parentSignalled("SIGINT", { lingers: true });
});

test("a parent killed with SIGKILL leaves a child that ends by itself and takes its folder with it", async () => {
  await parentSignalled("SIGKILL");
});

test("each file is shown with the one line that imports Talkman's useDialKit into it, changed or not", () => {
  const ask = askOf({
    cwd: "/app",
    words: "w",
    files: [
      { path: "/app/app/card.tsx", before: "a\n", after: "b\n", from: "../talkman-dials" },
      { path: "/app/talkman-page.tsx", before: "c\n", after: "c\n", from: "./talkman-dials" },
    ],
  });
  assert.match(ask, /File: app\/card\.tsx\n\nImport line for this file: import \{ useDialKit \} from "\.\.\/talkman-dials";\n\nBefore:/);
  assert.match(ask, /File: talkman-page\.tsx\n\nImport line for this file: import \{ useDialKit \} from "\.\/talkman-dials";\n\n```\nc\n```/);
  assert.match(DIAL_RULES, /with the import line given for that file, exactly as given/);
  assert.doesNotMatch(DIAL_RULES, /from "dialkit";/);
});
