// The model is asked for no summary of its reasoning: what that does to a request about to be sent.
import assert from "node:assert/strict";
import { test } from "node:test";
import { quiet } from "../quiet.ts";

test("a request whose model reasons as it sees fit asks for no summary of the reasoning", () => {
  const payload = { model: "m", max_tokens: 100, thinking: { type: "adaptive" }, output_config: { effort: "medium" }, messages: [] };
  assert.deepEqual(quiet(payload), { ...payload, thinking: { type: "adaptive", display: "omitted" } });
  assert.deepEqual(payload.thinking, { type: "adaptive" }, "the request it was given is not changed");
});

test("a summary that was asked for is no longer asked for, and the reasoning itself is left as it was", () => {
  const payload = { thinking: { type: "adaptive", display: "summarized", block_binding: { prefix_mismatch_behavior: "drop_block" } }, output_config: { effort: "high" } };
  assert.deepEqual(quiet(payload), { thinking: { type: "adaptive", display: "omitted", block_binding: { prefix_mismatch_behavior: "drop_block" } }, output_config: { effort: "high" } });
});

test("a request that does not reason that way is sent as it is", () => {
  assert.equal(quiet({ messages: [] }), undefined);
  assert.equal(quiet({ thinking: { type: "disabled" } }), undefined);
  assert.equal(quiet({ thinking: { type: "enabled", budget_tokens: 2000, display: "summarized" } }), undefined);
  assert.equal(quiet({ thinking: { type: "adaptive", display: "omitted" } }), undefined);
  assert.equal(quiet({ thinking: "adaptive" }), undefined);
  assert.equal(quiet(undefined), undefined);
  assert.equal(quiet(null), undefined);
  assert.equal(quiet("a request that is not an object"), undefined);
});
