// Fast mode (fast.ts), run through pi itself: TALKMAN_FAST=1 and /fast have a model that has a fast mode asked
// for it while the mode is on. The model here is a stand-in that speaks Anthropic's API under the name of a
// model that has one: it keeps each request it is sent, and answers in words. No model is asked.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { notices, start } from "./rpc.mjs";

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

/** pi started in an empty folder with a model of the given name, asked as pi asks Anthropic's API. */
async function project({ env = {}, args = [], name = "claude-opus-5-5" } = {}) {
  const model = await anthropic();
  const cwd = mkdtempSync(join(tmpdir(), "talkman-pi-fast-"));
  const home = mkdtempSync(join(tmpdir(), "talkman-pi-home-"));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/page.jsx"), "export default function Page() {\n  return <main />;\n}\n");
  writeFileSync(
    join(home, "models.json"),
    JSON.stringify({ providers: { reasons: { baseUrl: model.url, api: "anthropic-messages", apiKey: "none", models: [{ id: name, reasoning: true, compat: { forceAdaptiveThinking: true } }] } } }),
  );
  const pi = await start({ cwd, home, args: ["--provider", "reasons", "--model", name, "--thinking", "medium", ...args], env: { PI_CODING_AGENT_DIR: home, PI_OFFLINE: "1", TALKMAN_FAST: undefined, ...env } });
  open.push(async () => {
    await pi.stop();
    await model.close();
    rmSync(cwd, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  });
  return { pi, asked: model.asked, cwd };
}

test("with nothing set, no fast mode is asked for", async () => {
  const { pi, asked } = await project({ args: ["--talkman"] });
  await pi.prompt("hello");
  assert.equal("speed" in asked[0], false);
});

test("TALKMAN_FAST=1 asks for it in the mode, and nothing else of the request is different: the model reasons as hard", async () => {
  const sent = [];
  for (const env of [{ TALKMAN_FAST: "1" }, {}]) {
    const { pi, asked, cwd } = await project({ env, args: ["--talkman"] });
    await pi.prompt("hello");
    sent.push(JSON.parse(JSON.stringify(asked[0]).replaceAll(cwd, "/app")));
  }
  assert.equal(sent[0].speed, "fast");
  assert.deepEqual(sent[0].output_config, { effort: "medium" });
  assert.deepEqual(sent[0].thinking, { type: "adaptive", display: "omitted" });
  const rest = ({ speed, ...others }) => others;
  assert.deepEqual(rest(sent[0]), sent[1]);
});

test("with the mode off the request is pi's own, whatever is set", async () => {
  const { pi, asked } = await project({ env: { TALKMAN_FAST: "1" } });
  await pi.prompt("hello");
  assert.equal("speed" in asked[0], false);
});

test("/fast switches it on and off between one thing asked and the next, and says which", async () => {
  const { pi, asked } = await project({ args: ["--talkman"] });
  const on = await pi.prompt("/fast");
  await pi.prompt("hello");
  assert.equal(asked[0].speed, "fast");
  assert.match(notices(on.records).join("\n"), /Fast mode is on/);
  const off = await pi.prompt("/fast");
  await pi.prompt("hello again");
  assert.equal("speed" in asked[1], false);
  assert.match(notices(off.records).join("\n"), /Fast mode is off/);
  await pi.prompt("/fast on");
  await pi.prompt("/fast on");
  await pi.prompt("and again");
  assert.equal(asked[2].speed, "fast");
});

test("a model that has no fast mode is asked as before, and the mode says so once", async () => {
  const { pi, asked } = await project({ env: { TALKMAN_FAST: "1" }, args: ["--talkman"], name: "claude-sonnet-5-5" });
  const first = await pi.prompt("hello");
  const second = await pi.prompt("hello again");
  assert.equal(asked.length, 2);
  assert.equal("speed" in asked[0], false);
  assert.equal("speed" in asked[1], false);
  assert.match(notices(first.records).join("\n"), /claude-sonnet-5-5 has no fast mode/);
  assert.doesNotMatch(notices(second.records).join("\n"), /fast mode/);
});
