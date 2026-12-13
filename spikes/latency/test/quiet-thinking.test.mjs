// The trial that asks the model for no summary of its reasoning: what it does to a request about to be sent.
// A real request is only made with a real model, so the hook itself is called here with requests made up.
import assert from "node:assert/strict";
import { test } from "node:test";
import quietThinking from "../quiet-thinking.ts";

/** The hook the extension gives pi for requests about to be sent. */
function hook() {
  const hooks = new Map();
  quietThinking({ on: (name, fn) => hooks.set(name, fn) });
  assert.deepEqual([...hooks.keys()], ["before_provider_request"]);
  return (payload) => hooks.get("before_provider_request")({ payload });
}

test("a request whose model reasons as it sees fit asks for no summary of the reasoning", () => {
  const payload = { model: "m", max_tokens: 100, thinking: { type: "adaptive" }, output_config: { effort: "medium" }, messages: [] };
  const sent = hook()(payload);
  assert.deepEqual(sent, { ...payload, thinking: { type: "adaptive", display: "omitted" } });
  assert.deepEqual(payload.thinking, { type: "adaptive" }, "the request it was given is not changed");
});

test("a summary that was asked for is no longer asked for, and the reasoning itself is left as it was", () => {
  const sent = hook()({ thinking: { type: "adaptive", display: "summarized" }, output_config: { effort: "high" } });
  assert.deepEqual(sent, { thinking: { type: "adaptive", display: "omitted" }, output_config: { effort: "high" } });
});

test("a request that does not reason that way is sent as it is", () => {
  const send = hook();
  assert.equal(send({ messages: [] }), undefined);
  assert.equal(send({ thinking: { type: "disabled" } }), undefined);
  assert.equal(send({ thinking: { type: "enabled", budget_tokens: 2000 } }), undefined);
  assert.equal(send({ thinking: { type: "adaptive", display: "omitted" } }), undefined);
  assert.equal(send(undefined), undefined);
});
