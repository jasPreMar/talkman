// The whole path, from sound to a change made: a recording is played in place of the microphone, through the
// model on this machine, into pi with the scripted stand-in. The real microphone is not tested.
//
// It needs a model: `sh setup.sh` fetches Talkman's, and `sh setup.sh small` a small one too, which is used
// here when it is there because it loads faster.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import { notices, start, status } from "../../pi-mode/test/rpc.mjs";
import { talkmanHome } from "../home.mjs";

const MODELS = process.env.TALKMAN_VOICE_MODELS ?? join(talkmanHome(), "models");
const MODEL = ["zipformer-2023", "nemotron-560"].map((name) => join(MODELS, name)).find((folder) => existsSync(join(folder, "tokens.txt")));
const PACKAGES = existsSync(join(import.meta.dirname, "..", "node_modules", "sherpa-onnx-node"));
const skip = !PACKAGES ? "the packages are not here: run `sh setup.sh`" : !MODEL ? "no model is here: run `sh setup.sh`" : false;
// "After early nightfall the yellow lamps would light up here and there the squalid quarter of the brothels."
const RECORDING = MODEL && join(MODEL, "test_wavs", "0.wav");

/** The stand-in's script for words in the recording, whichever way the model at hand writes capitals. */
const said = (words, then) => [{ says: words, then }, { says: words.toUpperCase(), then }];

const PAGE = "export default function Page() {\n  return <main><h1>Welcome</h1><button>Start</button></main>;\n}\n";
const open = [];
afterEach(async () => {
  for (const close of open.splice(0)) await close();
});

async function project(script, env = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-hearing-app-"));
  mkdirSync(join(cwd, "src"));
  writeFileSync(join(cwd, "src/page.jsx"), PAGE);
  // No door for words here: everything pi hears, it hears as sound.
  const pi = await start({ cwd, script, session: true, args: ["--session-dir", join(cwd, ".sessions")], env: { TALKMAN_VOICE_MODEL: MODEL, TALKMAN_VOICE_PORT: undefined, ...env } });
  open.push(async () => {
    await pi.stop();
    rmSync(cwd, { recursive: true, force: true });
  });
  /** Everything pi kept in its record of the session. */
  const kept = () => {
    const folder = join(cwd, ".sessions");
    const files = existsSync(folder) ? readdirSync(folder, { recursive: true }).filter((name) => String(name).endsWith(".jsonl")) : [];
    return files.flatMap((name) => readFileSync(join(folder, String(name)), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)));
  };
  return { cwd, pi, kept, read: (path) => readFileSync(join(cwd, path), "utf8") };
}

const wordsOf = (message) => (typeof message.content === "string" ? message.content : (message.content ?? []).map((part) => part.text ?? "").join("\n"));
const askedOf = (request) => request.messages.filter((message) => message.role === "user").map(wordsOf);
const statuses = (pi) => pi.records.map((entry) => entry.record).filter((record) => record.type === "extension_ui_request" && record.method === "setStatus" && record.statusKey === "voice").map((record) => record.statusText);

test("what is said is shown as it is heard, given to pi when the voice goes quiet, and the change is made", { skip }, async () => {
  const { pi, read, kept } = await project(said("yellow lamps", [{ edit: { path: "src/page.jsx", oldText: "Welcome", newText: "Lamps" } }, { text: "" }]), { TALKMAN_VOICE_FILE: RECORDING });
  const settled = pi.until((record) => record.type === "agent_settled", 40_000);
  await pi.prompt("/talkman");
  await settled;
  // The model was asked once, with the whole sentence as one message.
  const asked = askedOf(pi.requests()[0]);
  assert.equal(asked.length, 1);
  assert.match(asked[0], /^after early nightfall .* quarter of the brothels$/i);
  assert.match(read("src/page.jsx"), /Lamps/);
  // The footer showed the words while they were being said, growing, and went back to plain listening after.
  const shown = statuses(pi);
  const during = shown.filter((text) => /yellow/i.test(text ?? ""));
  assert.ok(during.length >= 2, `the words were shown as they came: ${JSON.stringify(shown)}`);
  assert.equal(shown.filter(Boolean).at(-1), "voice · listening");
  // What is kept for measuring: the words, and their times in order.
  const heard = kept().filter((entry) => entry.customType === "voice-heard").map((entry) => entry.data);
  assert.equal(heard.length, 1);
  assert.equal(heard[0].given, "now");
  const { spoke, last, quiet, settled: at, arrived } = heard[0];
  assert.ok(spoke < last && last <= at && quiet < at && at <= arrived, JSON.stringify(heard[0]));
  // Given to pi the moment the quiet asked for had passed, and not after the model's own trailing.
  assert.ok(at - quiet >= 400 && at - quiet < 800, `handed on ${at - quiet} ms after the voice stopped`);
  assert.ok(arrived - at < 100, `in pi ${arrived - at} ms after it settled`);
});

test("the quiet that ends a stretch can be set", { skip }, async () => {
  const { pi, kept } = await project(said("yellow lamps", [{ text: "" }]), { TALKMAN_VOICE_FILE: RECORDING, TALKMAN_VOICE_QUIET_MS: "900" });
  const settled = pi.until((record) => record.type === "agent_settled", 40_000);
  await pi.prompt("/talkman");
  await settled;
  const heard = kept().filter((entry) => entry.customType === "voice-heard").map((entry) => entry.data);
  assert.ok(heard[0].settled - heard[0].quiet >= 900, `handed on ${heard[0].settled - heard[0].quiet} ms after the voice stopped`);
});

test("/voice stops the listening: nothing said after it reaches pi", { skip }, async () => {
  const { pi } = await project([], { TALKMAN_VOICE_FILE: RECORDING });
  await pi.prompt("/talkman");
  await pi.until((record) => record.type === "extension_ui_request" && record.method === "setStatus" && /after/i.test(record.statusText ?? ""), 20_000);
  const turned = await pi.prompt("/voice");
  assert.match(notices(turned.records).join("\n"), /no longer listening/i);
  assert.equal(status(turned.records, "voice"), "voice · off");
  await new Promise((done) => setTimeout(done, 9000));
  assert.equal(pi.requests().length, 0);
});

test("with no model on the machine, pi says so and names the one command that fetches it", async () => {
  const { pi } = await project([], { TALKMAN_VOICE_FILE: "none.wav", TALKMAN_VOICE_MODEL: join(tmpdir(), "no-such-model") });
  const turned = await pi.prompt("/talkman");
  const said = await (async () => {
    for (let tries = 0; tries < 100; tries++) {
      const found = notices(pi.records).find((message) => /setup\.sh/.test(message));
      if (found) return found;
      await new Promise((done) => setTimeout(done, 50));
    }
  })();
  assert.match(said ?? notices(turned.records).join("\n"), /sh .*voice\/setup\.sh/);
  assert.equal(status(pi.records, "voice"), undefined);
});
