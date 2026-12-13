// How long the app takes to show a change once its file is written: the part of a wait that pi's record
// does not hold. No model is asked.
//
//   node spikes/latency/reload.mjs [--app DIR] [--file app/page.tsx] [--url http://localhost:3400] [--times 12]
//
// The app's dev server must be running. A browser without a window opens the page. Then, each time, one
// attribute is added to the first tag in the file, and the page is watched for it: the time from the write to
// the attribute being in the page, and to the frame after that having been drawn. The file is put back as it
// was at the end, and if the script is stopped.
//
// It needs Chrome (or `--chrome PATH` to another Chromium) and Node 22 or later, and nothing installed.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const arg = (name, otherwise) => {
  const at = process.argv.indexOf(`--${name}`);
  return at >= 0 ? process.argv[at + 1] : otherwise;
};
const app = resolve(arg("app", "."));
const file = join(app, arg("file", "app/page.tsx"));
const url = arg("url", "http://localhost:3400");
const times = Number(arg("times", 12));
const chrome = arg("chrome", ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/opt/pw-browsers/chromium"].find((path) => existsSync(path)));
if (!chrome) throw new Error("No Chrome found. Name one with --chrome PATH.");

const original = readFileSync(file, "utf8");
const TAG = /<(div|main|section|article|header|footer|nav|p|h1|h2|span|ul|button)\b/;
if (!TAG.test(original)) throw new Error(`No tag to mark was found in ${file}.`);
const marked = (n) => original.replace(TAG, (tag) => `${tag} data-reload-probe="${n}"`);
const restore = () => writeFileSync(file, original);

const profile = mkdtempSync(join(tmpdir(), "reload-probe-"));
const browser = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-sandbox", "--window-size=1280,900", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
let over = false;
const end = (code) => {
  if (over) return;
  over = true;
  restore();
  browser.kill();
  setTimeout(() => {
    rmSync(profile, { recursive: true, force: true });
    process.exit(code);
  }, 300);
};
process.on("SIGINT", () => end(1));

try {
  // The browser writes its port down when it is ready.
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const socket = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    socket.onopen = done;
    socket.onerror = fail;
  });
  let id = 0;
  const waiting = new Map();
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data);
    if (message.id && waiting.has(message.id)) {
      waiting.get(message.id)(message);
      waiting.delete(message.id);
    }
  };
  const send = (method, params = {}) => new Promise((done) => {
    waiting.set(++id, done);
    socket.send(JSON.stringify({ id, method, params }));
  });
  const run = async (expression) => {
    const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (answer.result?.exceptionDetails) throw new Error(JSON.stringify(answer.result.exceptionDetails));
    return answer.result?.result?.value;
  };

  await send("Page.enable");
  await send("Page.navigate", { url });
  for (let i = 0; i < 300; i++) {
    if ((await run("document.readyState")) === "complete") break;
    await sleep(100);
  }
  // The dev server's own connection to the page takes a moment more.
  await sleep(2500);

  /** Resolves with when the attribute was first in the page and when the next frame had been drawn. */
  const watch = (n) => `new Promise((done) => {
    const started = Date.now();
    const look = () => {
      if (document.querySelector('[data-reload-probe="${n}"]')) {
        const seen = Date.now();
        requestAnimationFrame(() => requestAnimationFrame(() => done({ seen, drawn: Date.now() })));
      } else if (Date.now() - started > 20000) done(null);
      else requestAnimationFrame(look);
    };
    look();
  })`;

  const seen = [];
  const drawn = [];
  for (let n = 1; n <= times + 1; n++) {
    const watching = run(watch(n));
    await sleep(150);
    const wrote = Date.now();
    writeFileSync(file, marked(n));
    const found = await watching;
    if (!found) {
      console.log(`${n}: not seen in 20 s (is the dev server running at ${url}, and does it show ${file}?)`);
      continue;
    }
    // The first is thrown away: the dev server may still be warming up.
    if (n > 1) {
      seen.push(found.seen - wrote);
      drawn.push(found.drawn - wrote);
    }
    console.log(`${n}${n === 1 ? " (warm-up, not counted)" : ""}: in the page after ${found.seen - wrote} ms, drawn after ${found.drawn - wrote} ms`);
    await sleep(700);
  }
  const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const top = (list) => Math.max(...list);
  if (seen.length) console.log(`\n${JSON.stringify({ file: arg("file", "app/page.tsx"), bytes: original.length, times: seen.length, inPageMedianMs: middle(seen), inPageMaxMs: top(seen), drawnMedianMs: middle(drawn), drawnMaxMs: top(drawn) })}`);
  end(0);
} catch (error) {
  console.error(String(error));
  end(1);
}
