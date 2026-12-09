import assert from "node:assert/strict";
import { test } from "node:test";
import { middle, timesOf } from "../speed/measure.mjs";

const at = (ms, record) => ({ at: 1000 + ms, record });
const said = (usage) => ({ type: "message_end", message: { role: "assistant", content: [], usage } });
const wrote = (toolName, isError = false) => ({ type: "tool_execution_end", toolName, isError });

test("the first write is the first edit or write that was made, from when the prompt was sent", () => {
  const times = timesOf(1000, [
    at(100, { type: "message_update" }),
    at(300, said({ input: 900, output: 30, cacheRead: 0 })),
    at(320, wrote("read")),
    at(500, said({ input: 950, output: 40, cacheRead: 800 })),
    at(520, wrote("edit", true)),
    at(700, said({ input: 990, output: 20, cacheRead: 900 })),
    at(730, wrote("edit")),
    at(760, wrote("write")),
    at(900, said({ input: 1000, output: 1, cacheRead: 950 })),
    at(905, { type: "agent_settled", aborted: false }),
  ]);
  assert.deepEqual(times, { firstWord: 100, firstWrite: 730, settled: 905, calls: 4, writes: 2, input: 3840, output: 91, cached: 2650 });
});

test("a run with no write has no time to a first write", () => {
  const times = timesOf(1000, [at(200, said({ input: 10, output: 5 })), at(210, { type: "agent_settled" })]);
  assert.equal(times.firstWrite, null);
  assert.equal(times.writes, 0);
  assert.equal(times.calls, 1);
  assert.equal(times.settled, 210);
  assert.equal(times.cached, 0);
});

test("messages that are not the model's are not counted as calls", () => {
  const times = timesOf(0, [at(1, { type: "message_end", message: { role: "user" } }), at(2, { type: "message_end", message: { role: "toolResult" } })]);
  assert.equal(times.calls, 0);
  assert.equal(times.settled, null);
});

test("the middle of some numbers leaves out the ones that are missing", () => {
  assert.equal(middle([300, null, 100, 200]), 200);
  assert.equal(middle([100, 200]), 150);
  assert.equal(middle([null]), null);
});

test("the middle of an even count is not rounded, so two calls and three are two and a half", () => {
  assert.equal(middle([2, 3]), 2.5);
});
