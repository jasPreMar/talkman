// The race in the routing, with pi's events played by hand: when a run is moved up to a larger model, and
// when it is left alone. route-race.test.mjs runs the same through pi itself.
import assert from "node:assert/strict";
import { test } from "node:test";
import { phaseOf } from "../phase.ts";
import type { Decision } from "../route/rule.ts";
import { routing } from "../route/router.ts";
import { fakePi } from "./fakepi.ts";

/** pi with the routing, and a judge that answers when the test says. */
function racing() {
  const pi = fakePi();
  const mode = pi.extension();
  const run = phaseOf(mode);
  let answer: (decision: Decision) => void = () => {};
  const route = routing(mode, () => new Promise<Decision>((done) => (answer = done)), {});
  let aborted = 0;
  const ctx = { abort: () => (aborted += 1), isIdle: () => true, modelRegistry: { find: (provider: string, id: string) => ({ provider, id }) } };
  const ask = async () => {
    await pi.fire("agent_start", { type: "agent_start" }, ctx);
    return pi.models[0].route({ reason: "user", messages: [{ role: "user", content: "make it all again" }] }, ctx) as Promise<{ model: { id: string } }>;
  };
  // The judge's answer is followed by a promise of its own: a tick lets it land.
  const judged = async (tier: Decision["tier"]) => {
    answer({ tier, why: "", by: "judge" });
    await new Promise((done) => setImmediate(done));
  };
  return { pi, run, route, ask, judged, aborted: () => aborted };
}

test("the judge says larger while the fast model has written nothing: the run is stopped to be moved up", async () => {
  const { route, ask, judged, aborted } = racing();
  const first = await ask();
  assert.equal(first.model.id, "claude-haiku-5-5");
  await judged("deep");
  assert.equal(aborted(), 1);
  assert.equal(route.moving(), true);
});

test("the judge says larger once the fast model has begun to write: the run is left alone", async () => {
  const { pi, route, ask, judged, aborted } = racing();
  await ask();
  await pi.fire("message_update", { type: "message_update", assistantMessageEvent: { type: "text_delta" } });
  await judged("deep");
  assert.equal(aborted(), 0);
  assert.equal(route.moving(), false);
});

test("the judge says larger for a run something else has stopped: it is not started again", async () => {
  const { run, route, ask, judged, aborted } = racing();
  await ask();
  // An undo, or the page's Stop, stops the run while the judge decides.
  assert.equal(run.stop(), true);
  await judged("deep");
  assert.equal(aborted(), 1, "stopped once, by what asked it");
  assert.equal(route.moving(), false, "a run the person stopped is not moved up and started again");
});
