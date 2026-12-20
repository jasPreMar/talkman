// Starts Talkman's hub for websites (site/hub.ts) with the scripted stand-in as every tab's model, for the
// tests. Nothing of this machine's own is touched: the sites, the records of each pi, and pi's settings are
// all in a folder of the test's own, removed at the end.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startHub } from "../site/hub.ts";
import { piBin } from "./rpc.mjs";
import { serve } from "./standin.mjs";

/** What a browser gives as the origin of what Talkman's extension asks. */
export const EXTENSION = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";

/**
 * Makes a folder for a hub: the sites, the records, pi's settings with the stand-in in them, and what every
 * tab's pi is started with. `dir` is one made before, so that a hub started again finds what the last one left.
 */
export async function prepare(script, { dir } = {}) {
  const root = dir ?? realpathSync(mkdtempSync(join(tmpdir(), "talkman-hub-")));
  const home = join(root, "pi");
  mkdirSync(home, { recursive: true });
  const model = await serve(script, { log: join(home, "requests.jsonl") });
  writeFileSync(join(home, "models.json"), JSON.stringify({ providers: { standin: { baseUrl: model.url, api: "openai-completions", apiKey: "none", models: [{ id: "scripted" }] } } }));
  const env = {
    PI_OFFLINE: "1",
    PI_CODING_AGENT_DIR: home,
    TALKMAN_RUNNING: join(root, "running"),
    TALKMAN_VOICE_TAP: "",
    // No model to hear with is there, so the hearing says so and goes no further, on any machine.
    TALKMAN_VOICE_MODEL: join(root, "no-model"),
    TALKMAN_VOICE_PORT: undefined,
    // Listening starts with the mode, as it did before the microphone was off at each start.
    TALKMAN_VOICE_START: "on",
  };
  return { root, sites: join(root, "sites"), env, args: ["--provider", "standin", "--model", "scripted"], model, home };
}

/** Starts a hub in this process, on any free port unless one is named. Lines it logs are kept in `lines`. */
export async function hub(prepared, more = {}) {
  const lines = [];
  const started = await startHub({ port: 0, sites: prepared.sites, args: prepared.args, env: prepared.env, bin: piBin(), log: (line) => lines.push(line), ...more });
  return { ...started, lines, at: `http://127.0.0.1:${started.port}` };
}

/** Starts a hub as a program of its own, as `talkman site` does. Gives its process and where it answers once it does. */
export async function hubProgram(prepared, more = {}) {
  const env = { ...process.env, ...prepared.env, TALKMAN_SITES: prepared.sites, PI_BIN: piBin(), TALKMAN_HUB_PORT: "0", ...more };
  for (const name of Object.keys(env)) if (env[name] === undefined) delete env[name];
  const child = spawn(process.execPath, [join(import.meta.dirname, "..", "site", "hub.ts"), ...prepared.args], { env });
  let out = "";
  const port = await new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`The hub did not start.\n${out}`)), 10_000);
    const heard = (data) => {
      out += data;
      const found = out.match(/http:\/\/127\.0\.0\.1:(\d+)/);
      if (found) {
        clearTimeout(timer);
        done(Number(found[1]));
      }
    };
    child.stdout.on("data", heard);
    child.stderr.on("data", heard);
  });
  const exited = new Promise((done) => child.on("exit", (code, signal) => done({ code, signal })));
  return { child, port, at: `http://127.0.0.1:${port}`, exited, out: () => out };
}

/** Asks the hub for a tab's pi, as the page script does. Gives the port, or null. */
export async function mine(at, tab, visible = true) {
  const answer = await fetch(`${at}/mine?site=1&tab=${tab}&visible=${visible ? 1 : 0}`, { headers: { Origin: EXTENSION } });
  if (!answer.ok) throw new Error(`The hub answered ${answer.status}.`);
  return (await answer.json()).port;
}

/** Every tab's pi the hub has, as it lists them. */
export async function tabs(at) {
  return (await (await fetch(`${at}/tabs`)).json()).tabs;
}

/** Sends JSON to the hub as the extension does. */
export const post = (url, body) => fetch(url, { method: "POST", headers: { Origin: EXTENSION }, body: JSON.stringify(body) });

/** Whether a process is still there. */
export function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/** Waits until something is so, and gives what it last was. */
export async function eventually(test, ms = 10_000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found || Date.now() > until) return found;
    await new Promise((done) => setTimeout(done, 50));
  }
}

/** Takes a hub's folder away, with the stand-in. */
export async function remove(prepared) {
  await prepared.model.close();
  rmSync(prepared.root, { recursive: true, force: true });
}
