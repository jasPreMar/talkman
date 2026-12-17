// While the mode is on the model is asked for no summary of its reasoning (quiet.ts), run through pi itself.
// pi only names its reasoning that way to Anthropic's API, so the model here is a stand-in that speaks it: it
// keeps each request it is sent, and answers in words. No model is asked.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { start } from "./rpc.mjs";

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});

const event = (data) => `event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`;

/** A stand-in for Anthropic's API that answers "ok" to everything. `asked` is each request it was sent. */
function anthropic() {
  const asked = [];
  const server = createServer(async (request, response) => {
    let raw = "";
    for await (const part of request) raw += part;
    if (request.method !== "POST") return void response.writeHead(404).end();
    asked.push(JSON.parse(raw));
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.write(event({ type: "message_start", message: { id: "msg_1", type: "message", role: "assistant", model: "scripted", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } }));
    response.write(event({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }));
    response.write(event({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "ok" } }));
    response.write(event({ type: "content_block_stop", index: 0 }));
    response.write(event({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 2 } }));
    response.end(event({ type: "message_stop" }));
  });
  return new Promise((done) => {
    server.listen(0, "127.0.0.1", () => done({ asked, url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise((closed) => server.close(closed)) }));
  });
}

/** pi started in an empty folder, with a model that reasons as it sees fit, as pi asks Anthropic's API for one. */
async function project({ env = {}, args = [] } = {}) {
  const model = await anthropic();
  const cwd = mkdtempSync(join(tmpdir(), "talkman-pi-quiet-"));
  const home = mkdtempSync(join(tmpdir(), "talkman-pi-home-"));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/page.jsx"), "export default function Page() {\n  return <main />;\n}\n");
  writeFileSync(
    join(home, "models.json"),
    JSON.stringify({ providers: { reasons: { baseUrl: model.url, api: "anthropic-messages", apiKey: "none", models: [{ id: "scripted", reasoning: true, compat: { forceAdaptiveThinking: true } }] } } }),
  );
  // pi's own settings are never touched: it is given a folder of its own, and nothing is fetched.
  const pi = await start({ cwd, home, args: ["--provider", "reasons", "--model", "scripted", "--thinking", "medium", ...args], env: { PI_CODING_AGENT_DIR: home, PI_OFFLINE: "1", TALKMAN_QUIET: undefined, ...env } });
  open.push(async () => {
    await pi.stop();
    await model.close();
    rmSync(cwd, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  });
  return { pi, asked: model.asked, cwd };
}

test("with the mode off the model is asked as pi asks: for a summary of its reasoning", async () => {
  const { pi, asked } = await project();
  await pi.prompt("hello");
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].thinking, { type: "adaptive", display: "summarized" });
});

test("in the mode it is asked for no summary, and for the same reasoning", async () => {
  const { pi, asked } = await project();
  await pi.prompt("/talkman");
  await pi.prompt("hello");
  assert.deepEqual(asked[0].thinking, { type: "adaptive", display: "omitted" });
  assert.deepEqual(asked[0].output_config, { effort: "medium" }, "how hard it reasons is as it was");
  // Switched off again, pi asks as it does.
  await pi.prompt("/talkman");
  await pi.prompt("hello again");
  assert.deepEqual(asked[1].thinking, { type: "adaptive", display: "summarized" });
});

test("started in the mode, as the launcher starts it, the first request already asks for none", async () => {
  const { pi, asked } = await project({ args: ["--talkman"] });
  await pi.prompt("hello");
  assert.deepEqual(asked[0].thinking, { type: "adaptive", display: "omitted" });
});

test("TALKMAN_QUIET=0 has the summary asked for in the mode too, and nothing else of the request is different", async () => {
  const sent = [];
  for (const env of [{ TALKMAN_QUIET: "0" }, {}]) {
    const { pi, asked, cwd } = await project({ env, args: ["--talkman"] });
    await pi.prompt("hello");
    // Each pi was started in a folder of its own, which the request names.
    sent.push(JSON.parse(JSON.stringify(asked[0]).replaceAll(cwd, "/app")));
  }
  assert.deepEqual(sent[0].thinking, { type: "adaptive", display: "summarized" });
  assert.deepEqual(sent[1].thinking, { type: "adaptive", display: "omitted" });
  const rest = ({ thinking, ...others }) => others;
  assert.deepEqual(rest(sent[1]), rest(sent[0]));
});
