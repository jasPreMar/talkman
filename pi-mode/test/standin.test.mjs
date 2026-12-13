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

const both = [{ says: "both", then: [{ calls: [{ name: "edit", arguments: { path: "a" } }, { name: "read", arguments: { path: "b" } }] }] }];
/** Asks the stand-in, and gives the pieces of tool calls it answered with, one list for each piece of the reply, and when each came. */
async function asked(script, words, options) {
  const model = await serve(script, options);
  try {
    const response = await fetch(`${model.url}/chat/completions`, { method: "POST", body: JSON.stringify({ model: "m", messages: [user(words)] }) });
    const pieces = [];
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const part of response.body) {
      buffer += decoder.decode(part, { stream: true });
      let end;
      while ((end = buffer.indexOf("\n\n")) >= 0) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        if (line.startsWith("data: {")) pieces.push({ at: performance.now(), ...JSON.parse(line.slice(6)).choices?.[0] });
      }
    }
    return pieces;
  } finally {
    await model.close();
  }
}
const names = (piece) => (piece.delta?.tool_calls ?? []).map((call) => call.function?.name).filter(Boolean);

test("whole, the calls of a reply all arrive at once", async () => {
  const [first] = await asked(both, "both");
  assert.deepEqual(names(first), ["edit", "read"]);
  assert.deepEqual(first.delta.tool_calls.map((call) => call.function.arguments), ['{"path":"a"}', '{"path":"b"}']);
});

test("typed, a call is named when the typing of it begins: one call after another, as a model types them", async () => {
  const pieces = await asked(both, "both", { typing: 1 });
  assert.deepEqual(names(pieces[0]), ["edit"]);
  const calls = pieces.flatMap((piece) => piece.delta?.tool_calls ?? []);
  const second = calls.findIndex((call) => call.function?.name === "read");
  assert.ok(second > 1, "the second call was named before the first was typed");
  assert.ok(calls.slice(second).every((call) => call.index === 1), "a piece of the first call came after the second was named");
  assert.deepEqual([0, 1].map((index) => calls.filter((call) => call.index === index).map((call) => call.function.arguments).join("")), ['{"path":"a"}', '{"path":"b"}']);
});

test("it can go quiet once its calls have arrived, before the reply is over", async () => {
  const pieces = await asked(script, "make it blue", { quiet: 300 });
  const called = pieces.find((piece) => names(piece).length);
  const over = pieces.find((piece) => piece.finish_reason === "tool_calls");
  assert.ok(over.at - called.at >= 250, `it was quiet for ${Math.round(over.at - called.at)} ms`);
});
