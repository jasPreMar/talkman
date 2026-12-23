import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";
import { read } from "../memory/book.ts";
import { Keeper, type Needs } from "../memory/keeper.ts";
import { type Asked, askOf, type Wrote } from "../memory/side.ts";

const open: (() => void)[] = [];
beforeEach(() => {
  process.env.TALKMAN_PATTERNS_BATCH = "2";
  process.env.TALKMAN_PATTERNS_WAIT = "20";
});
afterEach(() => {
  for (const close of open.splice(0)) close();
  delete process.env.TALKMAN_PATTERNS_BATCH;
  delete process.env.TALKMAN_PATTERNS_WAIT;
  delete process.env.TALKMAN_PATTERNS;
  delete process.env.TALKMAN_PATTERNS_TIDY;
});

const pageOn = (ids: string[], solution = "Take away.", hunch = "") => read("quiet-first", `# Quiet first\nLess.\n\n${hunch}\n\n## When\nAt the top.\n\n## Problem\nLoud.\n\n## Solution\n${solution}\n\n## Why\nQuiet is heard.\n\n## Seen in\n${ids.map((id) => `- \`${id}\` It went.`).join("\n")}`);

function keeper(answer: (asked: Asked, signal: AbortSignal) => Wrote | Promise<Wrote>, more: Partial<Needs> = {}) {
  const dir = more.dir ?? mkdtempSync(join(tmpdir(), "talkman-memory-"));
  const asked: Asked[] = [];
  const said: string[] = [];
  const one = new Keeper({
    live: () => true,
    model: () => ({ provider: "p", id: "m" }),
    notice: (text) => said.push(text),
    dir,
    write: async (what, signal) => {
      asked.push(what);
      return answer(what, signal);
    },
    ...more,
  });
  open.push(() => {
    one.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { one, dir, asked, said };
}
const undo = (one: Keeper, what: string) => one.made("/app", { kind: "undo", what });
const rest = (ms = 150) => new Promise((done) => setTimeout(done, ms));

test("the pattern agent is asked once there are enough decisions, and reads each once", async () => {
  const { one, asked, said } = keeper((what) => ({ pages: [pageOn(what.fresh.slice(0, 1).map((each) => each.id))], faulty: [] }));
  undo(one, "a");
  await rest();
  assert.equal(asked.length, 0);
  undo(one, "b");
  await rest();
  assert.deepEqual(asked.map((what) => what.fresh.map((each) => each.what)), [["a", "b"]]);
  assert.equal(asked[0].provider, "p");
  assert.match(said.join("\n"), /1 new pattern\. \/patterns shows/);
  undo(one, "c");
  undo(one, "d");
  await rest();
  assert.deepEqual(asked[1].fresh.map((each) => each.what), ["c", "d"]);
  assert.deepEqual(asked[1].earlier.map((each) => each.what), ["a", "b"]);
  assert.ok(asked[1].pages.has("quiet-first"));
});

test("with the mode off, nothing is asked", async () => {
  const { one, asked } = keeper(() => ({ pages: [], faulty: [] }), { live: () => false });
  for (const what of ["a", "b"]) undo(one, what);
  await rest();
  assert.equal(asked.length, 0);
});

test("each decision says which patterns the model had, so that one not followed can be told from one not given", async () => {
  const { one, asked } = keeper((what) => ({ pages: what.pages.size ? [] : [pageOn(what.fresh.map((each) => each.id))], faulty: [] }));
  assert.equal(one.taste(), null);
  undo(one, "a");
  undo(one, "b");
  await rest();
  assert.match(one.taste()!, /Take away/);
  undo(one, "c");
  undo(one, "d");
  await rest();
  assert.deepEqual(asked[1].fresh.map((each) => each.had), [["quiet-first"], ["quiet-first"]]);
  assert.match(askOf(asked[1]), /quiet-first\.md: Quiet first\. Less\. \(in use\)[\s\S]*The model had these patterns from here on: quiet-first\./);
});

test("after many decisions the book is gone over once, with nothing new to read", async () => {
  process.env.TALKMAN_PATTERNS_TIDY = "4";
  const { one, asked, said } = keeper((what) => ({ pages: [pageOn(what.tidy ? [...what.pages.values()].join().match(/[0-9a-f]{8}/g)!.slice(0, 1) : what.fresh.map((each) => each.id), what.tidy ? "Less." : undefined)], faulty: [] }));
  for (const what of ["a", "b", "c", "d"]) undo(one, what);
  await rest(250);
  assert.deepEqual(asked.map((what) => [what.fresh.length, what.tidy]), [[4, false], [0, true]]);
  assert.match(askOf(asked[1]), /Go over the whole book/);
  assert.match(said.join("\n"), /gone over: 1 put right/);
});

test("after a pass that failed nothing is lost, and it is tried again only when there is more", async () => {
  let fails = true;
  const { one, asked, said } = keeper(() => (fails ? { pages: [], faulty: [], failed: "no credit" } : { pages: [], faulty: [] }));
  undo(one, "a");
  undo(one, "b");
  await rest();
  one.wake();
  await rest();
  assert.equal(asked.length, 1);
  assert.match(said.join("\n"), /could not read your decisions: no credit/);
  fails = false;
  undo(one, "c");
  undo(one, "d");
  await rest();
  assert.deepEqual(asked[1].fresh.map((each) => each.what), ["a", "b", "c", "d"]);
});

test("a session that ends during a pass leaves its decisions for the next, and no lock", async () => {
  const { one, dir, asked } = keeper((_what, signal) => new Promise((done) => signal.addEventListener("abort", () => done({ pages: [], faulty: [], failed: "stopped" }))));
  undo(one, "a");
  undo(one, "b");
  await rest();
  assert.equal(asked.length, 1);
  assert.equal(existsSync(join(dir, "reading.lock")), true);
  one.close();
  await rest(20);
  assert.equal(existsSync(join(dir, "reading.lock")), false);
  const next = keeper(() => ({ pages: [], faulty: [] }), { dir });
  next.one.wake();
  await rest();
  assert.deepEqual(next.asked[0].fresh.map((each) => each.what), ["a", "b"]);
});

test("one Talkman at a time reads; the lock of one that is gone is taken over", async () => {
  const { one, dir, asked } = keeper(() => ({ pages: [], faulty: [] }));
  undo(one, "a");
  writeFileSync(join(dir, "reading.lock"), String(process.ppid));
  undo(one, "b");
  await rest();
  assert.equal(asked.length, 0);
  writeFileSync(join(dir, "reading.lock"), "999999999");
  one.wake();
  await rest();
  assert.equal(asked.length, 1);
});

test("a long record is read in parts, oldest first, until none is left over", async () => {
  const { one, asked } = keeper(() => ({ pages: [], faulty: [] }));
  for (let i = 0; i < 45; i += 1) undo(one, String(i));
  await rest(250);
  assert.deepEqual(asked.map((what) => what.fresh.length), [40, 5]);
});

test("off, nothing is written down, read or carried, by the command or by the environment", async () => {
  const { one, dir, asked } = keeper((what) => ({ pages: [pageOn(what.fresh.slice(0, 1).map((each) => each.id))], faulty: [] }));
  const ui = { select: async () => undefined, notify: () => {} };
  undo(one, "a");
  undo(one, "b");
  await rest();
  await one.command("use quiet-first", ui);
  assert.match(one.taste()!, /Take away/);
  await one.command("off", ui);
  assert.equal(one.taste(), null);
  for (const what of ["c", "d"]) undo(one, what);
  await rest();
  await one.command("on", ui);
  assert.match(one.taste()!, /Take away/);
  process.env.TALKMAN_PATTERNS = "0";
  assert.equal(one.taste(), null);
  assert.equal(asked.length, 1);
  assert.ok(existsSync(join(dir, "decisions.jsonl")));
});

test("a record already read is read again whole, part by part and then gone over, and the names added are told", async () => {
  const learned: string[][] = [];
  const { one, asked } = keeper((what) => ({ pages: what.tidy || what.pages.size ? [] : [pageOn([what.fresh[0].id])], faulty: [] }), { live: () => false, learned: (names) => learned.push(names) });
  for (let i = 0; i < 45; i += 1) undo(one, String(i));
  const left: number[] = [];
  assert.equal(await one.readAll((now) => left.push(now)), null);
  assert.deepEqual(left, [5, 0]);
  assert.deepEqual(asked.map((what) => [what.fresh.length, what.tidy]), [[40, false], [5, false], [0, true]]);
  assert.deepEqual(learned, [["quiet-first"]]);
  const failing = keeper(() => ({ pages: [], faulty: [], failed: "no credit" }));
  undo(failing.one, "a");
  assert.match((await failing.one.readAll())!, /no credit/);
});

test("/patterns shows each with what it rests on, and one is used or left out there", async () => {
  const { one } = keeper((what) => ({ pages: [pageOn(what.fresh.slice(0, 1).map((each) => each.id), undefined, "Hunch: why is not clear.")], faulty: [] }));
  undo(one, "a");
  undo(one, "b");
  await rest();
  const seen: string[] = [];
  const answers = ["Quiet first (a hunch, not used yet)", "Use it", "Quiet first (in use)", "Leave it out", undefined];
  await one.command("", { notify: () => {}, select: async (title, options) => {
    seen.push(`${title}\n${options.join("|")}`);
    return answers.shift();
  } });
  assert.match(seen[1], /Hunch: why is not clear\.\n\nWhen: At the top\.\n\nProblem: Loud\.[\s\S]*Solution: Take away\.\n\nWhy: Quiet is heard\.[\s\S]*Seen in 1 decision\.\nUse it\|Leave it out\|Back/);
  assert.match(seen[4], /Quiet first \(left out\)/);
  assert.equal(one.taste(), null);
});

test("the agent is told which pages are part of which, and /patterns shows it both ways", async () => {
  const large = pageOn(["00000000"]);
  const small = read("small", `${large.body.replace("# Quiet first", "# Small")}\n\n## Part of\n- [Quiet first](quiet-first.md): it is loud at the edges without this.`);
  const said = askOf({ earlier: [], fresh: [], pages: new Map([["quiet-first", large.body], ["small", small.body]]), verdicts: { used: {}, dropped: {} }, stands: new Map(), tidy: true, known: () => true });
  assert.match(said, /- small\.md: Small\. .*Part of quiet-first\.md\./);
  const { one } = keeper(() => ({ pages: [], faulty: [] }));
  one.book.put([large, small], new Map(), "agent");
  const seen: string[] = [];
  const answers = ["Quiet first (in use)", "Back", "Small (in use)", "Back", undefined];
  await one.command("", { notify: () => {}, select: async (title) => {
    seen.push(title);
    return answers.shift();
  } });
  assert.match(seen[1], /\n\nMade of: Small\n\n/);
  assert.match(seen[3], /\n\nPart of: Quiet first\n\n/);
});

test("going over the book, a page that gives no reason is given one or retired, and what is only liked is not kept", () => {
  const said = askOf({ earlier: [], fresh: [], pages: new Map(), verdicts: { used: {}, dropped: {} }, stands: new Map(), tidy: true, known: () => true });
  assert.match(said, /no "Why"/);
  assert.match(said, /First, see how the pages belong together[^]*larger pattern is missing[^]*Then, each page by itself/);
});

test("a memory that cannot be written stops nothing and is said once", () => {
  const dir = mkdtempSync(join(tmpdir(), "talkman-memory-"));
  writeFileSync(join(dir, "file"), "");
  open.push(() => rmSync(dir, { recursive: true, force: true }));
  const { one, said } = keeper(() => ({ pages: [], faulty: [] }), { dir: join(dir, "file", "in") });
  undo(one, "a");
  undo(one, "a");
  assert.equal(said.length, 1);
});
