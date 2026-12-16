// A scripted stand-in for a model service, so the mode can be run end to end without a model or credits.
//
// It speaks the OpenAI chat-completions protocol, streamed. What it answers comes from a script:
//
//   [{ "says": "words in what was just asked", "then": [reply, reply, ...] }, ...]
//
// A reply is one of
//   { "text": "words" }
//   { "edit": { "path", "oldText", "newText" } }      one call of the edit tool
//   { "write": { "path", "content" } }                one call of the write tool
//   { "calls": [{ "name", "arguments" }, ...] }       any tool calls, in one reply
//   { "fail": "why" }                                 no reply: the service refuses the request, with this reason
//
// Any reply may also have "wait": ms, a wait before that one reply is answered, as a slow model's.
//
// The first entry whose words are in what was asked since the model last spoke is used, and its replies are
// given in order, one for each time the model is asked within that run. Past the end, and when nothing
// matches, it says "ok".
import { appendFileSync } from "node:fs";
import { createServer } from "node:http";

const textOf = (content) => (typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => part?.text ?? "").join("\n") : "");

/** What to answer to these messages, by the script. */
export function answer(script, messages) {
  let last = -1;
  messages.forEach((message, i) => {
    if (message.role === "user") last = i;
  });
  // What was asked: the user's words since the model last spoke before them.
  let from = last;
  while (from > 0 && messages[from - 1].role === "user") from -= 1;
  const asked = messages.slice(Math.max(from, 0), last + 1).map((message) => textOf(message.content)).join("\n");
  const turn = messages.slice(last + 1).filter((message) => message.role === "assistant").length;
  const entry = script.find((candidate) => asked.includes(candidate.says));
  return entry?.then?.[turn] ?? { text: "ok" };
}

const callsOf = (reply) => {
  if (reply.edit) return [{ name: "edit", arguments: { path: reply.edit.path, edits: [{ oldText: reply.edit.oldText, newText: reply.edit.newText }] } }];
  if (reply.write) return [{ name: "write", arguments: reply.write }];
  return reply.calls ?? [];
};

/** How many characters of a tool call's arguments arrive at once, when they are typed. */
const PIECE = 12;

const chunk = (fields) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", created: 0, model: "m", choices: [], ...fields })}\n\n`;

/**
 * Starts the stand-in on a free port. Each request is added to `log` as a line of JSON when a path is given.
 * `delay` is a wait before each answer. `typing` is a wait between the pieces of a tool call's arguments,
 * which then arrive a few characters at a time, one call after another, as a model types them; without it
 * they arrive whole. `quiet` is a wait once the calls have arrived, before the reply is over: a model that
 * stops typing for a while. `headers` are sent with each answer, as a service sends what it has to say of its limits.
 */
export function serve(script, { log, delay = 0, typing = 0, quiet = 0, headers = {} } = {}) {
  let n = 0;
  const server = createServer(async (request, response) => {
    if (request.method !== "POST") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ object: "list", data: [] }));
      return;
    }
    let raw = "";
    for await (const part of request) raw += part;
    const body = JSON.parse(raw);
    const reply = answer(script, body.messages ?? []);
    if (log) appendFileSync(log, `${JSON.stringify({ model: body.model, effort: body.reasoning_effort, tools: (body.tools ?? []).map((tool) => tool.function?.name), messages: body.messages, reply })}\n`);
    if (delay) await new Promise((done) => setTimeout(done, delay));
    if (reply.wait) await new Promise((done) => setTimeout(done, reply.wait));
    if (reply.fail) {
      response.writeHead(400, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ error: { message: reply.fail, type: "invalid_request_error" } }));
      return;
    }
    response.writeHead(200, { "Content-Type": "text/event-stream", ...headers });
    const calls = callsOf(reply);
    if (calls.length) {
      const tool_calls = calls.map((call, index) => ({ index, id: `call_${++n}`, type: "function", function: { name: call.name, arguments: typing ? "" : JSON.stringify(call.arguments) } }));
      // Typed, a call is named when the typing of it begins, as a model names it; whole, they all arrive at once.
      response.write(chunk({ choices: [{ index: 0, delta: { role: "assistant", content: null, tool_calls: typing ? tool_calls.slice(0, 1) : tool_calls }, finish_reason: null }] }));
      for (const [index, call] of typing ? calls.entries() : []) {
        if (index) response.write(chunk({ choices: [{ index: 0, delta: { tool_calls: [tool_calls[index]] }, finish_reason: null }] }));
        const whole = JSON.stringify(call.arguments);
        for (let at = 0; at < whole.length; at += PIECE) {
          await new Promise((done) => setTimeout(done, typing));
          response.write(chunk({ choices: [{ index: 0, delta: { tool_calls: [{ index, function: { arguments: whole.slice(at, at + PIECE) } }] }, finish_reason: null }] }));
        }
      }
      if (quiet) await new Promise((done) => setTimeout(done, quiet));
      response.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] }));
    } else {
      response.write(chunk({ choices: [{ index: 0, delta: { role: "assistant", content: reply.text ?? "" }, finish_reason: null }] }));
      response.write(chunk({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }));
    }
    response.write(chunk({ usage: { prompt_tokens: 900, completion_tokens: 30, total_tokens: 930 } }));
    response.end("data: [DONE]\n\n");
  });
  return new Promise((done) => {
    server.listen(0, "127.0.0.1", () => done({ url: `http://127.0.0.1:${server.address().port}/v1`, close: () => new Promise((closed) => server.close(closed)) }));
  });
}
