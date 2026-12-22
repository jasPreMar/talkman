// Auto effort, the part that knows no harness: how big an ask is taken to be, and how hard that is thought about.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chosenEffort, LEVELS, levelsFrom, offeredEfforts, sizeFor } from "../route/effort.ts";
import { CARRY_ON, lastChange, thought } from "../route/judge.ts";
import { unfinished } from "../route/rule.ts";
import { tiersFrom } from "../route/tiers.ts";

const judge = (tier: "fast" | "standard" | "deep") => ({ tier, why: "the judge said", by: "judge" as const });
const rule = (tier: "fast" | "standard" | "deep") => ({ tier, why: "the rule said", by: "rule" as const, missed: "late" as const });

test("an ask is small only when a judge says so and the thought is whole", () => {
  assert.equal(sizeFor(judge("fast"), "make it blue").size, "small");
  assert.equal(sizeFor(judge("standard"), "make it blue").size, "middle");
  assert.equal(sizeFor(judge("deep"), "make it blue").size, "large");
  // Half a thought is never small, whoever says so.
  assert.equal(sizeFor(judge("fast"), "add a").size, "middle");
  assert.match(sizeFor(judge("fast"), "add a").why, /unfinished/);
});

test("the rule may call an ask large, and never small", () => {
  assert.equal(sizeFor(rule("fast"), "make it blue").size, "middle");
  assert.equal(sizeFor(rule("standard"), "add a footer").size, "middle");
  assert.equal(sizeFor(rule("deep"), "redesign this page").size, "large");
  // A decision that does not say who made it is the rule's.
  assert.equal(sizeFor({ tier: "fast", why: "one small change" }, "make it blue").size, "middle");
});

test("a thought looks unfinished when it ends on a word that leads to another, or on a comma", () => {
  for (const said of ["add a", "Okay, and then", "make the", "put it into", "the title,", "and then make the"]) assert.equal(unfinished(said), true, said);
  for (const said of ["make it blue", "No, inside.", "14?", "add a footer", "bigger", "delete it", "zoom in", ""]) assert.equal(unfinished(said), false, said);
});

test("how hard each size is thought about is a setting, low, medium and high unless said", () => {
  const tiers = { fast: { provider: "p", model: "m" } };
  assert.deepEqual(levelsFrom(JSON.stringify(tiers)), LEVELS);
  assert.deepEqual(LEVELS, { small: "low", middle: "medium", large: "high" });
  assert.deepEqual(levelsFrom(JSON.stringify({ ...tiers, effort: { small: "medium", large: "xhigh" } })), { small: "medium", middle: "medium", large: "xhigh" });
  assert.throws(() => levelsFrom(JSON.stringify({ ...tiers, effort: { small: "tiny" } })), /effort.*small/);
  assert.throws(() => levelsFrom(JSON.stringify({ ...tiers, effort: { huge: "high" } })), /huge/);
  // They are not a tier.
  assert.deepEqual(Object.keys(tiersFrom(JSON.stringify({ ...tiers, effort: { small: "low" } }))), ["fast"]);
});

const user = (text: string) => ({ role: "user", content: [{ type: "text", text }] });
const stopped = { role: "assistant", stopReason: "aborted", content: [] };
const answered = { role: "assistant", stopReason: "stop", content: [{ type: "toolCall", name: "edit", arguments: { path: "a.tsx", edits: [{ oldText: "red", newText: "blue" }] } }] };

test("a thought is everything said since the model last answered, across replies that were stopped", () => {
  const messages = [{ role: "system", content: "rules" }, user("make it blue"), answered, { role: "toolResult", content: [] }, user("add a"), stopped, user("button"), stopped, user("under the title")];
  assert.deepEqual(thought(messages), { from: 4, asked: "add a\nbutton\nunder the title", pieces: 3 });
  // The change before the thought is the one before its first piece.
  assert.deepEqual(lastChange(messages), { asked: "make it blue", change: "- red\n+ blue" });
});

test("a reply stopped after it had begun to change something ends the thought before it, and a note to the model is not the person's words", () => {
  const began = { role: "assistant", stopReason: "aborted", content: [{ type: "toolCall", name: "edit", arguments: {} }] };
  assert.equal(thought([user("add a"), began, user("button")]).asked, "button");
  assert.deepEqual(thought([user("add a footer"), stopped, user(CARRY_ON)]), { from: 0, asked: "add a footer", pieces: 1 });
  assert.equal(thought([user("one")]).asked, "one");
});

test("a selector is offered auto and three efforts, and the one in use when it is another", () => {
  assert.deepEqual(offeredEfforts(false, "medium"), { now: "medium", level: "medium", choices: ["auto", "low", "medium", "high"] });
  assert.deepEqual(offeredEfforts(true, "low"), { now: "auto", level: "low", choices: ["auto", "low", "medium", "high"] });
  assert.deepEqual(offeredEfforts(false, "off"), { now: "off", level: "off", choices: ["auto", "low", "medium", "high", "off"] });
  assert.deepEqual(offeredEfforts(true, "xhigh").choices, ["auto", "low", "medium", "high", "xhigh"]);
  assert.equal(chosenEffort("auto"), "auto");
  assert.equal(chosenEffort("high"), "high");
  assert.equal(chosenEffort("enormous"), null);
  assert.equal(chosenEffort(undefined), null);
});
