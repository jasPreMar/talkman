import assert from "node:assert/strict";
import { test } from "node:test";
import { answer, serve } from "./standin.mjs";

const script = [
  { says: "make it blue", then: [{ edit: { path: "a", oldText: "red", newText: "blue" } }, { text: "" }] },
  { says: "hello", then: [{ text: "hi" }] },
];
const user = (text) => ({ role: "user", content: [{ type: "text", text }] });
const assistant = { role: "assistant", content: null };
const tool = { role: "tool", content: "done" };

test("the entry is chosen by what was just asked", () => {
  assert.deepEqual(answer(script, [{ role: "system", content: "s" }, user("please make it blue")]), script[0].then[0]);
  assert.deepEqual(answer(script, [user("hello there")]), { text: "hi" });
});

test("replies go in order within a run", () => {
  assert.deepEqual(answer(script, [user("make it blue"), assistant, tool]), { text: "" });
});

test("what was asked earlier is not answered again", () => {
  assert.deepEqual(answer(script, [user("make it blue"), assistant, tool, assistant, user("hello")]), { text: "hi" });
});

test("a note that comes with what was asked is read with it", () => {
  assert.deepEqual(answer(script, [user("hello"), assistant, user("make it blue"), user("a note from the harness")]), script[0].then[0]);
});

test("past the end of a script, and when nothing matches, it says ok", () => {
  assert.deepEqual(answer(script, [user("hello"), assistant, tool]), { text: "ok" });
  assert.deepEqual(answer(script, [user("something else")]), { text: "ok" });
});

test("it answers over the chat protocol with a tool call", async () => {
  const model = await serve(script);
  try {
    const response = await fetch(`${model.url}/chat/completions`, { method: "POST", body: JSON.stringify({ model: "m", messages: [user("make it blue")] }) });
    const body = await response.text();
    assert.match(body, /"name":"edit"/);
    assert.match(body, /"finish_reason":"tool_calls"/);
    assert.match(body, /\[DONE\]/);
  } finally {
    await model.close();
  }
});
