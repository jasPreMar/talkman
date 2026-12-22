// What the end-to-end tests here share: a copy of the blank app in a folder of its own in test/, with the blank app's
// packages linked in; a settings folder for pi with only the scripted stand-in in it; start.mjs run on both; and a
// real browser that reaches the one address by a name that is not this machine's. `stop` takes all of it away.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "../../pi-mode/test/standin.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const blank = join(here, "..", "blank-app");
/** The name the browser reaches the one address by: not this machine's, as a workspace's link is not. */
export const NAME = "preview.test";

let chromium = null;
try {
  chromium = createRequire(import.meta.url)("playwright").chromium;
} catch {
  // No Playwright here.
}
const hasPi = (() => {
  try {
    execFileSync(process.env.PI_BIN || "pi", ["--version"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();
/** Why the tests cannot run here, or false. */
export const missing = !chromium ? "Playwright is not installed" : !hasPi ? "pi is not installed" : !existsSync(join(blank, "node_modules", "next")) ? "the blank app's packages are not installed" : false;

/** A layout for the app, with `head` in its head. */
export const layout = (head = "") => `export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>${head}</head>
      <body>{children}</body>
    </html>
  );
}
`;

/**
 * Starts it all: the app with `page` as its page, on `devPort`; the stand-in, which does what `script` says; and
 * start.mjs, with `env` besides and `args` for pi. Gives the app's folder, the address by its name, what was asked and what
 * start.mjs said so far, `browse(args)`, which starts a browser, and `stop()`.
 */
export async function begin({ devPort, page, head, script, pace, args = ["--no-session"], env: more = {} }) {
  const closing = [];
  const stop = async () => {
    for (const close of closing.splice(0).reverse()) await close();
  };
  try {
    const dir = mkdtempSync(join(here, "test", `.app-${devPort}-`));
    closing.push(() => rmSync(dir, { recursive: true, force: true }));
    for (const name of ["package.json", "tsconfig.json"]) copyFileSync(join(blank, name), join(dir, name));
    symlinkSync(join(blank, "node_modules"), join(dir, "node_modules"), "dir");
    // Turbopack compiles only what is under its root, and the packages are the blank app's: the root holds both.
    writeFileSync(join(dir, "next.config.mjs"), `export default { turbopack: { root: ${JSON.stringify(join(here, ".."))} } };\n`);
    mkdirSync(join(dir, "app"));
    writeFileSync(join(dir, "app", "layout.tsx"), layout(head));
    writeFileSync(join(dir, "app", "page.tsx"), page);
    // pi is given a settings folder of its own with only the stand-in in it, as the mode's tests give it.
    const home = mkdtempSync(join(tmpdir(), "talkman-hosted-test-"));
    closing.push(() => rmSync(home, { recursive: true, force: true }));
    const log = join(home, "requests.jsonl");
    const model = await serve(script, { ...pace, log });
    closing.push(() => model.close());
    writeFileSync(join(home, "models.json"), JSON.stringify({ providers: { standin: { baseUrl: model.url, api: "openai-completions", apiKey: "none", models: [{ id: "scripted" }] } } }));
    const env = { ...process.env, PI_CODING_AGENT_DIR: home, PI_OFFLINE: "1", TALKMAN_RUNNING: join(home, "running"), TALKMAN_PAGE_PORT: "0", NEXT_TELEMETRY_DISABLED: "1", ...more };
    delete env.TALKMAN_VOICE_PORT;
    let out = "";
    const started = spawn(process.execPath, [join(here, "start.mjs"), "--dev", `${join(dir, "node_modules", ".bin", "next")} dev -p ${devPort}`, "--dev-port", String(devPort), "--port", "0", "--host", "127.0.0.1", "--provider", "standin", "--model", "scripted", ...args], { cwd: dir, env, stdio: ["ignore", "pipe", "pipe"] });
    /** Stops start.mjs as Ctrl+C does. */
    const interrupt = async () => {
      if (started.exitCode !== null) return;
      started.kill("SIGINT");
      await new Promise((done) => started.once("exit", done));
    };
    closing.push(interrupt);
    started.stdout.on("data", (part) => (out += part));
    started.stderr.on("data", (part) => (out += part));
    let address;
    for (let waited = 0; waited < 90_000 && !address && started.exitCode === null; waited += 250) {
      address = /Talkman is at (http:\/\/\S+)/.exec(out)?.[1];
      if (!address) await new Promise((done) => setTimeout(done, 250));
    }
    assert.ok(address, `start.mjs gave no address:\n${out}`);
    return {
      dir,
      home,
      /** Everything the person was heard or seen to ask, as the stand-in was given it. */
      asked: () =>
        (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [])
          .flatMap((line) => JSON.parse(line).messages.filter((message) => message.role === "user"))
          .map(({ content }) => (typeof content === "string" ? content : content.map((part) => part.text ?? "").join("\n"))),
      address: `http://${NAME}:${new URL(address).port}`,
      out: () => out,
      interrupt,
      async browse(args = [], channel) {
        // The browser is given no proxy for the web: where one is set (as in a cloud container) it takes the hot
        // reload's open line there too, for a name that is not this machine's, and never reaches the one address.
        const direct = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/proxy/i.test(name)));
        const browser = await chromium.launch({ args: [`--host-resolver-rules=MAP ${NAME} 127.0.0.1`, ...args], env: direct, channel });
        closing.push(() => browser.close());
        return browser;
      },
      /** Waits until `test` gives something true, or says what it gave last. */
      async until(what, test, within = 20_000) {
        const end = Date.now() + within;
        let last;
        do {
          last = await test();
          if (last) return last;
          await new Promise((done) => setTimeout(done, 25));
        } while (Date.now() < end);
        assert.fail(`${what}: not within ${within} ms (last: ${JSON.stringify(last)})\n${out.slice(-3000)}`);
      },
      stop,
    };
  } catch (error) {
    await stop();
    throw error;
  }
}
