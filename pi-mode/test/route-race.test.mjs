// The race: the fast model starts at once while the judge decides beside it, and the run is moved up to a
// larger model when the judge says so in time. pi with the mode, the stand-in playing three models, and a
// judge that takes as long as the test says.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { notices, start } from "./rpc.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const MODELS = ["small", "middle", "large"];

function place() {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-race-"));
  writeFileSync(join(cwd, "a.txt"), "red\n");
  const settings = join(cwd, "tiers.json");
  writeFileSync(settings, JSON.stringify({
    fast: { provider: "standin", model: "small", effort: "low" },
    standard: { provider: "standin", model: "middle" },
    deep: { provider: "standin", model: "large", effort: "high" },
    judge: { module: join(here, "slow-judge.mjs"), within: 2000 },
  }));
  return { cwd, settings };
}

const script = [
  { says: "make it blue", then: [{ edit: { path: "a.txt", oldText: "red", newText: "blue" } }, { text: "" }] },
  // The stand-in goes by the first entry whose words were said, so the longer one comes first.
  { says: "redesign twice", then: [{ edit: { path: "a.txt", oldText: "nothing like this", newText: "x" } }, { edit: { path: "a.txt", oldText: "red", newText: "green" } }, { text: "" }] },
  { says: "redesign", then: [{ edit: { path: "a.txt", oldText: "red", newText: "green" } }, { text: "" }] },
  { says: "add a footer", then: [{ edit: { path: "a.txt", oldText: "red", newText: "red\nfooter" } }, { text: "" }] },
];

/** pi with the race on: the model takes `delay` to begin answering, the judge `judge` to decide. */
const racing = (cwd, settings, delay, judge) => start({ cwd, script, delay, models: MODELS, model: ["talkman", "auto"], args: ["--talkman"], env: { TALKMAN_TIERS: settings, JUDGE_MS: String(judge) } });
const asked = (pi) => pi.requests().map((request) => request.model);
/**
 * Asks for something whose run is moved up, and waits for the run that takes its place to be over: pi has
 * settled once when the first run is stopped, and settles again when the change is made. Gives the records of both.
 */
async function askMoved(pi, words) {
  const from = pi.records.length;
  await pi.prompt(words);
  await pi.until((record) => record.type === "agent_settled");
  return pi.records.slice(from);
}

test("a small ask is answered by the fast model, which was started without waiting for the judge", async () => {
  const { cwd, settings } = place();
  const pi = await racing(cwd, settings, 0, 400);
  try {
    // The first thing asked of a pi just started is slow whoever judges it, so it is not the one timed.
    await pi.prompt("hello");
    const { sent, records } = await pi.prompt("make it blue");
    assert.deepEqual(asked(pi), ["small", "small"], pi.errors());
    assert.equal(readFileSync(join(cwd, "a.txt"), "utf8"), "blue\n");
    // The edit was made before the judge had answered at all.
    const made = records.find((entry) => entry.record.type === "tool_execution_end");
    assert.ok(made.at - sent < 350, `the edit came ${Math.round(made.at - sent)} ms in: the judge was waited for`);
  } finally {
    await pi.stop();
  }
});

test("when the judge says an ask is big before the fast model has answered, the run moves up, and only the larger model changes anything", async () => {
  const { cwd, settings } = place();
  const pi = await racing(cwd, settings, 600, 50);
  try {
    const records = await askMoved(pi, "redesign this page");
    assert.deepEqual(asked(pi), ["small", "large"], pi.errors());
    assert.equal(pi.requests()[1].effort, "high");
    assert.equal(readFileSync(join(cwd, "a.txt"), "utf8"), "green\n");
    assert.equal(records.filter((entry) => entry.record.type === "tool_execution_end").length, 1);
  } finally {
    await pi.stop();
  }
});

test("moving up is not shown as a run that was stopped", async () => {
  const { cwd, settings } = place();
  const pi = await racing(cwd, settings, 600, 50);
  try {
    const said = notices(await askMoved(pi, "redesign this page"));
    assert.ok(!said.some((notice) => /Stopped|Nothing changed/.test(notice)), said.join(" | "));
    assert.ok(said.some((notice) => /Changed a\.txt/.test(notice)), said.join(" | "));
  } finally {
    await pi.stop();
  }
});

test("a run moved up goes where the judge said, and stays there", async () => {
  const { cwd, settings } = place();
  const pi = await racing(cwd, settings, 600, 50);
  try {
    await askMoved(pi, "add a footer");
    assert.deepEqual(asked(pi), ["small", "middle"], pi.errors());
    // Its first edit cannot be made, so the model is asked again within the run.
    await askMoved(pi, "redesign twice");
    assert.deepEqual(asked(pi), ["small", "middle", "small", "large", "large"], pi.errors());
  } finally {
    await pi.stop();
  }
});

test("when the judge is late, the fast model's change stands and nothing is stopped", async () => {
  const { cwd, settings } = place();
  const pi = await racing(cwd, settings, 0, 500);
  try {
    await pi.prompt("redesign this page");
    assert.deepEqual(asked(pi), ["small"], pi.errors());
    assert.equal(readFileSync(join(cwd, "a.txt"), "utf8"), "green\n");
    // The judge's late answer is not carried over to what is asked next.
    writeFileSync(join(cwd, "a.txt"), "red\n");
    await pi.prompt("make it blue");
    assert.deepEqual(asked(pi), ["small", "small"], pi.errors());
  } finally {
    await pi.stop();
  }
});

test("with the race switched off the judge is waited for, and the fast model is never started for a big ask", async () => {
  const { cwd } = place();
  const settings = join(cwd, "waited.json");
  const read = JSON.parse(readFileSync(join(cwd, "tiers.json"), "utf8"));
  writeFileSync(settings, JSON.stringify({ ...read, judge: { ...read.judge, race: false } }));
  const pi = await racing(cwd, settings, 0, 50);
  try {
    await pi.prompt("redesign this page");
    assert.deepEqual(asked(pi), ["large"], pi.errors());
  } finally {
    await pi.stop();
  }
});
