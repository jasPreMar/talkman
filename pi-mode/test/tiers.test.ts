import assert from "node:assert/strict";
import { test } from "node:test";
import { nearest, tiersFrom } from "../route/tiers.ts";

const a = { provider: "p", model: "small" };
const b = { provider: "q", model: "large", effort: "high" };

test("each tier names a provider and a model, and effort is medium unless said", () => {
  assert.deepEqual(tiersFrom(JSON.stringify({ fast: a, deep: b })), { fast: { ...a, effort: "medium" }, deep: b });
});

test("settings that cannot be used are refused, with what is wrong", () => {
  assert.throws(() => tiersFrom("not json"), /not JSON/);
  assert.throws(() => tiersFrom("[]"), /tiers/);
  assert.throws(() => tiersFrom("{}"), /at least one/);
  assert.throws(() => tiersFrom(JSON.stringify({ quick: a })), /quick/);
  assert.throws(() => tiersFrom(JSON.stringify({ fast: { provider: "p" } })), /fast.*model/);
  assert.throws(() => tiersFrom(JSON.stringify({ fast: { model: "m" } })), /fast.*provider/);
  assert.throws(() => tiersFrom(JSON.stringify({ fast: { ...a, effort: "huge" } })), /fast.*effort/);
});

test("a tier that is not set is stood in for by the next one up, and only then by one below", () => {
  const all = tiersFrom(JSON.stringify({ fast: a, standard: a, deep: b }));
  assert.equal(nearest(all, "fast").name, "fast");
  assert.equal(nearest(tiersFrom(JSON.stringify({ standard: a, deep: b })), "fast").name, "standard");
  assert.equal(nearest(tiersFrom(JSON.stringify({ deep: b })), "fast").name, "deep");
  assert.equal(nearest(tiersFrom(JSON.stringify({ fast: a, deep: b })), "standard").name, "deep");
  assert.equal(nearest(tiersFrom(JSON.stringify({ fast: a, standard: a })), "deep").name, "standard");
  assert.equal(nearest(tiersFrom(JSON.stringify({ fast: a })), "deep").name, "fast");
});

test("the tiers that come with the mode can be used, and are the ones Jason chose", async () => {
  const { readFileSync } = await import("node:fs");
  const { DEFAULT_TIERS } = await import("../route/router.ts");
  assert.deepEqual(tiersFrom(readFileSync(DEFAULT_TIERS, "utf8")), {
    fast: { provider: "anthropic", model: "claude-haiku-5-5", effort: "low", label: "Haiku" },
    standard: { provider: "anthropic", model: "claude-sonnet-5-5", effort: "low", label: "Sonnet" },
    deep: { provider: "anthropic", model: "claude-opus-5-5", effort: "medium", label: "Opus" },
  });
  const { judgeFrom } = await import("../route/tiers.ts");
  assert.deepEqual(judgeFrom(readFileSync(DEFAULT_TIERS, "utf8")), { provider: "openrouter", model: "typesafe/jev-1.14", within: 400, race: true });
});
