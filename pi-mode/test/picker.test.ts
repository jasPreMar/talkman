// The models the status panel offers, by themselves: no pi and no page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { asked, choicesFrom, offered } from "../picker.ts";
import { readFileSync } from "node:fs";
import { alsoFrom, tiersFrom } from "../route/tiers.ts";

const TIERS = tiersFrom(JSON.stringify({
  fast: { provider: "p", model: "small", label: "Small" },
  standard: { provider: "p", model: "middle", label: "Middle" },
  deep: { provider: "q", model: "large" },
}));

test("a tier may have a label, which is kept, and one without has none", () => {
  assert.equal(TIERS.standard?.label, "Middle");
  assert.equal("label" in (TIERS.deep ?? {}), false);
  assert.throws(() => tiersFrom(JSON.stringify({ fast: { provider: "p", model: "m", label: 3 } })), /fast.*label/);
});

test("the models offered are those that play the tiers: the standard one first, then the deep, then the fast", () => {
  assert.deepEqual(choicesFrom(TIERS), [
    { id: "p/middle", label: "Middle", provider: "p", model: "middle" },
    { id: "q/large", label: "large", provider: "q", model: "large" },
    { id: "p/small", label: "Small", provider: "p", model: "small" },
  ]);
});

test("a model that plays two tiers is offered once, and a tier that is not set is not offered", () => {
  const two = tiersFrom(JSON.stringify({ fast: { provider: "p", model: "one" }, standard: { provider: "p", model: "one", label: "One" } }));
  assert.deepEqual(choicesFrom(two), [{ id: "p/one", label: "One", provider: "p", model: "one" }]);
});

test("a page is told the model in use and those offered; one in use that is not offered is told last, by its own name", () => {
  const choices = choicesFrom(TIERS);
  assert.deepEqual(offered(choices, { provider: "q", id: "large", name: "Large One" }), { now: "q/large", choices: [{ id: "p/middle", label: "Middle" }, { id: "q/large", label: "large" }, { id: "p/small", label: "Small" }] });
  assert.deepEqual(offered(choices, { provider: "x", id: "auto", name: "Auto" })?.choices.at(-1), { id: "x/auto", label: "Auto" });
  assert.deepEqual(offered(choices, { provider: "x", id: "auto" })?.choices.at(-1), { id: "x/auto", label: "auto" });
  // With no model in use, only those offered are told.
  assert.deepEqual(offered(choices, undefined), { now: "", choices: [{ id: "p/middle", label: "Middle" }, { id: "q/large", label: "large" }, { id: "p/small", label: "Small" }] });
  // With nothing to offer there is nothing to tell.
  assert.equal(offered([], { provider: "x", id: "auto" }), undefined);
});

test("what a page asks for is taken only when it is one of those offered", () => {
  const choices = choicesFrom(TIERS);
  assert.equal(asked(choices, "q/large")?.model, "large");
  assert.equal(asked(choices, "q/other"), null);
  assert.equal(asked(choices, 7), null);
});

test("the settings may name models to offer besides those that play the tiers: they come after them, each once", () => {
  const text = JSON.stringify({
    standard: { provider: "p", model: "middle", label: "Middle" },
    also: [{ provider: "q", model: "great", label: "Great" }, { provider: "q", model: "plain" }, { provider: "p", model: "middle", label: "Again" }],
  });
  // They are not tiers.
  assert.deepEqual(Object.keys(tiersFrom(text)), ["standard"]);
  assert.deepEqual(choicesFrom(tiersFrom(text), alsoFrom(text)), [
    { id: "p/middle", label: "Middle", provider: "p", model: "middle" },
    { id: "q/great", label: "Great", provider: "q", model: "great" },
    { id: "q/plain", label: "plain", provider: "q", model: "plain" },
  ]);
  assert.deepEqual(alsoFrom(JSON.stringify({ standard: { provider: "p", model: "m" } })), []);
  assert.throws(() => alsoFrom(JSON.stringify({ also: { provider: "q", model: "great" } })), /also.*list/);
  assert.throws(() => alsoFrom(JSON.stringify({ also: [{ provider: "q" }] })), /also.*model/);
  assert.throws(() => alsoFrom(JSON.stringify({ also: [{ model: "great" }] })), /also.*provider/);
  assert.throws(() => alsoFrom(JSON.stringify({ also: [{ provider: "q", model: "great", label: 3 }] })), /also.*label/);
});

test("the settings that come with the mode offer four models, by their labels", () => {
  const text = readFileSync(new URL("../route/tiers.json", import.meta.url), "utf8");
  assert.deepEqual(choicesFrom(tiersFrom(text), alsoFrom(text)).map((choice) => choice.label), ["Sonnet", "Opus", "Haiku", "Fable"]);
});
