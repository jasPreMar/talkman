import assert from "node:assert/strict";
import { test } from "node:test";
import { asking, judged, lastChange, tierOf } from "../route/judge.ts";
import { judgeFrom, tiersFrom } from "../route/tiers.ts";

const answer = (small: number, middle: number, large: number) => ({ small, middle, large });

test("the judge is asked about the words, and about the change before them when there was one", () => {
  const alone = asking({ asked: "make it blue" });
  assert.deepEqual(alone.state, { thought: "make it blue" });
  const seen = asking({ asked: "no, inside", before: { asked: "add a label", change: "+ <label>" } });
  assert.deepEqual(seen.state, { thought: "no, inside", thought_before: "add a label", change_before: "+ <label>" });
  assert.deepEqual(Object.keys(seen.questions.size.criteria), ["small", "middle", "large"]);
});

test("an ask goes to the fast tier only when the judge is fairly sure it is small", () => {
  assert.equal(tierOf(answer(0.95, 0.04, 0.01)), "fast");
  assert.equal(tierOf(answer(0.8, 0.15, 0.05)), "standard");
  assert.equal(tierOf(answer(0.5, 0.45, 0.05)), "standard");
  assert.equal(tierOf(answer(0.2, 0.7, 0.1)), "standard");
  assert.equal(tierOf(answer(0.1, 0.3, 0.6)), "deep");
  // Large need not be the likeliest to be given the most thought: it is the costly one to get wrong.
  assert.equal(tierOf(answer(0.3, 0.3, 0.4)), "deep");
  assert.equal(tierOf(answer(0.45, 0.15, 0.4)), "deep");
});

test("the judge's answer is used when it comes in time", async () => {
  const got = await judged({ asked: "redesign this page" }, async () => answer(0.9, 0.1, 0), 200);
  assert.equal(got.tier, "fast");
  assert.match(got.why, /judge/);
});

test("when the judge fails, or is late, the rule answers in its place", async () => {
  const failed = await judged({ asked: "redesign this page" }, async () => Promise.reject(new Error("down")), 200);
  assert.equal(failed.tier, "deep");
  const started = performance.now();
  const late = await judged({ asked: "make it blue" }, () => new Promise((done) => setTimeout(() => done(answer(0, 0, 1)), 500)), 50);
  assert.equal(late.tier, "fast");
  assert.ok(performance.now() - started < 300, "it waited for the judge");
  const none = await judged({ asked: "add a footer" }, async () => null, 200);
  assert.equal(none.tier, "standard");
});

test("a judge that is late is told to stop", async () => {
  let stopped = false;
  await judged({ asked: "make it blue" }, (_asking, signal) => new Promise((done) => signal.addEventListener("abort", () => ((stopped = true), done(null)))), 20);
  assert.equal(stopped, true);
});

const user = (text: string) => ({ role: "user", content: [{ type: "text", text }] });
const edits = (...calls: { name: string; arguments: unknown }[]) => ({ role: "assistant", content: calls.map((call) => ({ type: "toolCall", ...call })) });
const result = { role: "toolResult", content: [] };

test("the change before an ask is read from the conversation: what was asked, and what the edits put in and took away", () => {
  const messages = [
    { role: "system", content: "rules" },
    user("add a label"),
    edits({ name: "edit", arguments: { path: "a.tsx", edits: [{ oldText: "<input />", newText: "<label>Name</label>\n<input />" }] } }),
    result,
    user("no, inside"),
  ];
  assert.deepEqual(lastChange(messages), { asked: "add a label", change: "- <input />\n+ <label>Name</label>\n+ <input />" });
});

test("a file written whole is shown by its first lines, and a first ask has no change before it", () => {
  const whole = Array.from({ length: 60 }, (_, i) => `line ${i}`).join("\n");
  const before = lastChange([user("build a page"), edits({ name: "write", arguments: { path: "a.tsx", content: whole } }), result, user("bigger")]);
  assert.match(before!.change, /^\+ line 0\n/);
  assert.match(before!.change, /more lines$/);
  assert.ok(before!.change.split("\n").length <= 25);
  assert.equal(lastChange([{ role: "system", content: "rules" }, user("make it blue")]), undefined);
});

test("the settings may name a judge, and how long it is waited for", () => {
  const tiers = { fast: { provider: "p", model: "m" } };
  assert.equal(judgeFrom(JSON.stringify(tiers)), null);
  assert.deepEqual(judgeFrom(JSON.stringify({ ...tiers, judge: { provider: "j", model: "d" } })), { provider: "j", model: "d", within: 400, race: true });
  assert.deepEqual(judgeFrom(JSON.stringify({ ...tiers, judge: { provider: "j", model: "d", within: 150 } })), { provider: "j", model: "d", within: 150, race: true });
  assert.throws(() => judgeFrom(JSON.stringify({ ...tiers, judge: { provider: "j" } })), /judge.*model/);
  assert.throws(() => judgeFrom(JSON.stringify({ ...tiers, judge: { provider: "j", model: "d", within: -1 } })), /judge.*within/);
  // A judge is not a tier.
  assert.deepEqual(Object.keys(tiersFrom(JSON.stringify({ ...tiers, judge: { provider: "j", model: "d" } }))), ["fast"]);
});

test("a judge may be a module in place of a decision model, and the race may be switched off", () => {
  const tiers = { fast: { provider: "p", model: "m" } };
  assert.deepEqual(judgeFrom(JSON.stringify({ ...tiers, judge: { module: "/x/judge.mjs" } })), { module: "/x/judge.mjs", within: 400, race: true });
  assert.deepEqual(judgeFrom(JSON.stringify({ ...tiers, judge: { provider: "j", model: "d", race: false } })), { provider: "j", model: "d", within: 400, race: false });
  assert.throws(() => judgeFrom(JSON.stringify({ ...tiers, judge: { provider: "j", model: "d", race: "yes" } })), /judge.*race/);
});
