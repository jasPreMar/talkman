// Sending each ask to the right size of model, end to end: pi with the mode, the stand-in playing three models.
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { notices, start } from "./rpc.mjs";

const MODELS = ["small", "middle", "large"];
const TIERS = {
  fast: { provider: "standin", model: "small", effort: "low" },
  standard: { provider: "standin", model: "middle" },
  deep: { provider: "standin", model: "large", effort: "high" },
};

/** A folder with a file to change in it, and the tier settings beside it. */
function place(tiers = TIERS) {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-route-"));
  writeFileSync(join(cwd, "a.txt"), "red\n");
  const settings = join(cwd, "tiers.json");
  writeFileSync(settings, typeof tiers === "string" ? tiers : JSON.stringify(tiers));
  return { cwd, settings };
}

const script = [
  { says: "make it blue", then: [{ edit: { path: "a.txt", oldText: "red", newText: "blue" } }, { text: "" }] },
  { says: "redesign", then: [{ edit: { path: "a.txt", oldText: "blue", newText: "green" } }, { text: "" }] },
];

test("each ask goes to the model that plays its tier, told how hard to think", async () => {
  const { cwd, settings } = place();
  const pi = await start({ cwd, script, models: MODELS, model: ["talkman", "auto"], args: ["--talkman"], env: { TALKMAN_TIERS: settings } });
  try {
    await pi.prompt("make it blue");
    await pi.prompt("add a footer");
    await pi.prompt("redesign this page");
    const asked = pi.requests().map((request) => [request.model, request.effort]);
    assert.deepEqual(asked, [["small", "low"], ["middle", "medium"], ["large", "high"]], pi.errors());
  } finally {
    await pi.stop();
  }
});

test("a run stays with the model it began on, whatever is asked next", async () => {
  // The first run's edit cannot be made (the file does not hold what it looks for), so the model is asked
  // again within the run: after the edit's result, not after words of the person's.
  const { cwd, settings } = place();
  const pi = await start({ cwd, script, models: MODELS, model: ["talkman", "auto"], args: ["--talkman"], env: { TALKMAN_TIERS: settings } });
  try {
    await pi.prompt("redesign this page");
    await pi.prompt("make it blue");
    assert.deepEqual(pi.requests().map((request) => request.model), ["large", "large", "small"]);
  } finally {
    await pi.stop();
  }
});

test("a tier that is not set is played by the nearest one that is", async () => {
  const { cwd, settings } = place({ standard: TIERS.standard });
  const pi = await start({ cwd, script, models: MODELS, model: ["talkman", "auto"], args: ["--talkman"], env: { TALKMAN_TIERS: settings } });
  try {
    await pi.prompt("make it blue");
    assert.equal(pi.requests()[0].model, "middle");
  } finally {
    await pi.stop();
  }
});

test("a judge that pi cannot reach holds nothing up: the rule says in its place", async () => {
  const { cwd, settings } = place({ ...TIERS, judge: { provider: "nowhere", model: "no-judge", within: 200 } });
  const pi = await start({ cwd, script, models: MODELS, model: ["talkman", "auto"], args: ["--talkman"], env: { TALKMAN_TIERS: settings } });
  try {
    await pi.prompt("make it blue");
    await pi.prompt("add a footer");
    assert.deepEqual(pi.requests().map((request) => request.model), ["small", "middle"], pi.errors());
  } finally {
    await pi.stop();
  }
});

test("a tier played by a model that is not there is said plainly, and nothing is asked of any model", async () => {
  const { cwd, settings } = place({ fast: { provider: "standin", model: "gone" } });
  const pi = await start({ cwd, script, models: MODELS, model: ["talkman", "auto"], args: ["--talkman"], env: { TALKMAN_TIERS: settings } });
  try {
    const { records } = await pi.prompt("make it blue");
    assert.equal(pi.requests().length, 0);
    assert.match(JSON.stringify(records), /fast tier.*standin\/gone/);
  } finally {
    await pi.stop();
  }
});

test("settings that cannot be used are said once, and pi runs as it did", async () => {
  const { cwd, settings } = place("{ not json");
  const pi = await start({ cwd, script, models: MODELS, args: ["--talkman"], env: { TALKMAN_TIERS: settings } });
  try {
    const { records } = await pi.prompt("make it blue");
    assert.equal(pi.requests()[0].model, "small");
    assert.equal(notices([...pi.records.slice(0, pi.records.length - records.length), ...records]).filter((notice) => /tier settings/.test(notice)).length, 1);
  } finally {
    await pi.stop();
  }
});

test("with another model chosen nothing is different: the model chosen is the model asked", async () => {
  const { cwd } = place();
  const pi = await start({ cwd, script, models: MODELS, model: ["standin", "middle"], args: ["--talkman"], env: { TALKMAN_TIERS: undefined } });
  try {
    await pi.prompt("make it blue");
    assert.deepEqual(pi.requests().map((request) => request.model), ["middle"]);
  } finally {
    await pi.stop();
  }
});
