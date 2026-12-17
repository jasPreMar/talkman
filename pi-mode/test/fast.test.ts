// Fast mode: what it does to a request about to be sent.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fast, modelOf, takes } from "../fast.ts";

const request = (model: string) => ({ model, max_tokens: 100, thinking: { type: "adaptive" }, output_config: { effort: "medium" }, messages: [] });

test("a request to a model that has a fast mode asks for it, and nothing else of it is different", () => {
  const payload = request("claude-opus-5-5");
  assert.deepEqual(fast(payload), { ...payload, speed: "fast" });
  assert.equal("speed" in payload, false, "the request it was given is not changed");
});

test("every model that has one is asked, by its name alone or with its date", () => {
  for (const model of ["claude-opus-5-5", "claude-fable-5-2", "claude-mythos-5-2", "claude-opus-5-5-20261001"]) {
    assert.equal(takes(model), true, model);
    assert.equal((fast(request(model)) as { speed?: string }).speed, "fast", model);
  }
});

test("a request to any other model is sent as it is: asking one that has no fast mode is refused", () => {
  // Models with none, a model whose fast mode needs more than this, the same model as other hosts name it, and other makers' models.
  for (const model of ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5", "claude-opus-5-5-fast", "anthropic/claude-opus-5-5", "anthropic.claude-opus-5-5", "gpt-oss-120b", "scripted", ""]) {
    assert.equal(takes(model), false, model);
    assert.equal(fast(request(model)), undefined, model);
  }
});

test("a request that already says how fast, or is not one this knows, is sent as it is", () => {
  assert.equal(fast({ ...request("claude-opus-5-5"), speed: "fast" }), undefined);
  assert.equal(fast({ ...request("claude-opus-5-5"), speed: "standard" }), undefined);
  assert.equal(fast({ model: "claude-opus-5-5" }), undefined, "not a request for a reply");
  assert.equal(fast({ model: 5, max_tokens: 100, messages: [] }), undefined);
  assert.equal(fast({ max_tokens: 100, messages: [] }), undefined);
  assert.equal(fast(undefined), undefined);
  assert.equal(fast(null), undefined);
  assert.equal(fast("a request that is not an object"), undefined);
});

test("the model a request is for", () => {
  assert.equal(modelOf(request("claude-sonnet-5-5")), "claude-sonnet-5-5");
  assert.equal(modelOf({ messages: [] }), "");
  assert.equal(modelOf(null), "");
});
