// Auto effort, end to end: pi with the mode and the stand-in. Whatever model is chosen, each ask is thought
// about as hard as its size calls for. The judge is a file that goes by a word in what was asked.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { notices, start } from "./rpc.mjs";

const here = dirname(fileURLToPath(import.meta.url));
// Two models, so the stand-in's are ones that can be told how hard to think.
const MODELS = ["one", "two"];
const JUDGE = { module: join(here, "slow-judge.mjs"), within: 2000 };

function place(settings = { standard: { provider: "standin", model: "one" }, judge: JUDGE }) {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-effort-"));
  writeFileSync(join(cwd, "a.txt"), "red\n");
  const file = join(cwd, "tiers.json");
  writeFileSync(file, JSON.stringify(settings));
  return { cwd, settings: file };
}

const script = [
  { says: "make it blue", then: [{ edit: { path: "a.txt", oldText: "red", newText: "blue" } }, { text: "" }] },
  { says: "add a footer", then: [{ text: "" }] },
  { says: "redesign", then: [{ text: "" }] },
  { says: "blue", then: [{ edit: { path: "a.txt", oldText: "red", newText: "blue" } }, { text: "" }] },
  { says: "make the", then: [{ text: "" }] },
  { says: "hello", then: [{ text: "" }] },
];

const going = (cwd, settings, more = {}) => start({ cwd, script, models: MODELS, model: ["standin", more.model ?? "one"], args: ["--talkman", ...(more.args ?? [])], session: more.session, delay: more.delay, env: { TALKMAN_TIERS: settings, TALKMAN_EFFORT: "auto", JUDGE_MS: "20", ...more.env } });
const efforts = (pi) => pi.requests().map((request) => request.effort);

test("with effort on auto each ask is thought about as hard as its size calls for", async () => {
  const { cwd, settings } = place();
  const pi = await going(cwd, settings);
  try {
    await pi.prompt("make it blue");
    await pi.prompt("add a footer");
    await pi.prompt("redesign this page");
    assert.deepEqual(efforts(pi), ["low", "medium", "high"], pi.errors());
  } finally {
    await pi.stop();
  }
});

test("it is the same whatever model is chosen, and the model chosen is the one asked", async () => {
  const { cwd, settings } = place();
  const pi = await going(cwd, settings, { model: "two" });
  try {
    await pi.prompt("redesign this page");
    await pi.prompt("add a footer");
    assert.deepEqual(pi.requests().map((request) => [request.model, request.effort]), [["two", "high"], ["two", "medium"]], pi.errors());
  } finally {
    await pi.stop();
  }
});

test("how hard each size is thought about is read from the settings", async () => {
  const { cwd, settings } = place({ standard: { provider: "standin", model: "one" }, judge: JUDGE, effort: { small: "medium", middle: "high", large: "xhigh" } });
  const pi = await going(cwd, settings);
  try {
    await pi.prompt("make it blue");
    await pi.prompt("add a footer");
    assert.deepEqual(efforts(pi), ["medium", "high"], pi.errors());
  } finally {
    await pi.stop();
  }
});

test("without auto nothing is different: every ask gets the effort chosen", async () => {
  const { cwd, settings } = place();
  const pi = await going(cwd, settings, { env: { TALKMAN_EFFORT: undefined }, args: ["--thinking", "high"] });
  try {
    await pi.prompt("make it blue");
    await pi.prompt("add a footer");
    assert.deepEqual(efforts(pi), ["high", "high"], pi.errors());
  } finally {
    await pi.stop();
  }
});

test("/effort switches auto on, and an effort named switches it off and is the effort from then", async () => {
  const { cwd, settings } = place();
  const pi = await going(cwd, settings, { env: { TALKMAN_EFFORT: undefined }, args: ["--thinking", "high"] });
  try {
    const on = await pi.prompt("/effort auto");
    assert.ok(notices(on.records).some((notice) => /Effort: auto/.test(notice)), JSON.stringify(notices(on.records)));
    await pi.prompt("add a footer");
    const off = await pi.prompt("/effort low");
    assert.ok(notices(off.records).some((notice) => /Effort: low/.test(notice)), JSON.stringify(notices(off.records)));
    await pi.prompt("redesign this page");
    assert.deepEqual(efforts(pi), ["medium", "low"], pi.errors());
    const bad = await pi.prompt("/effort enormous");
    assert.ok(notices(bad.records).some((notice) => /auto, off, minimal, low, medium, high/.test(notice)), JSON.stringify(notices(bad.records)));
  } finally {
    await pi.stop();
  }
});

test("with no judge to ask, no ask is taken to be small: medium, and high where the words ask for a rethink", async () => {
  const { cwd, settings } = place({ standard: { provider: "standin", model: "one" }, judge: { provider: "nowhere", model: "no-judge", within: 200 } });
  const pi = await going(cwd, settings);
  try {
    await pi.prompt("make it blue");
    await pi.prompt("redesign this page");
    assert.deepEqual(efforts(pi), ["medium", "high"], pi.errors());
  } finally {
    await pi.stop();
  }
});

test("a thought heard in pieces is judged whole, half a thought is never small, and every decision is kept with the session", async () => {
  const { cwd, settings } = place();
  const pi = await going(cwd, settings, { session: true, args: ["--session-dir", join(cwd, ".sessions")], delay: 700 });
  try {
    // The first thing asked of a pi just started is slow, so the stopping is not timed against it.
    await pi.prompt("hello");
    const first = pi.prompt("make the");
    setTimeout(() => pi.abort(), 350);
    await first;
    await pi.prompt("blue");
    // "make the" alone is half a thought; with "blue" it is whole, and small.
    assert.deepEqual(efforts(pi).slice(1), ["medium", "low"], pi.errors());
    const folder = join(cwd, ".sessions");
    const file = readdirSync(folder, { recursive: true }).find((name) => String(name).endsWith(".jsonl"));
    const kept = readFileSync(join(folder, String(file)), "utf8").trim().split("\n").map((line) => JSON.parse(line)).filter((entry) => entry.customType === "talkman-effort").map((entry) => entry.data);
    assert.deepEqual(kept.map((entry) => [entry.asked, entry.pieces, entry.size, entry.effort, entry.by]), [
      ["hello", 1, "small", "low", "judge"],
      ["make the", 1, "middle", "medium", "judge"],
      ["make the\nblue", 2, "small", "low", "judge"],
    ]);
    assert.ok(kept.every((entry) => typeof entry.ms === "number" && typeof entry.why === "string"));
  } finally {
    await pi.stop();
  }
});
