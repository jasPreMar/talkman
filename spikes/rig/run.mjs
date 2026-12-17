#!/usr/bin/env node
// A test rig: runs Talkman end to end with nobody there. It starts the blank app, pi in Talkman mode, and a real
// browser without a window, says a list of things to pi as the listening page would, and keeps for each one
// how long every stage took, whether the badge and the outline showed on the page, and pictures of the page.
//
//   node spikes/rig/run.mjs --standin                 the scripted stand-in: checks the rig, costs nothing
//   node spikes/rig/run.mjs --model claude-sonnet-5-5 a real model. This spends money (ANTHROPIC_API_KEY).
//
//   --say FILE        what to say: a JSON list of { at, say }, `at` in seconds from the first (default: card-test.json)
//   --limit N         only the first N things
//   --pace step|real  step (default): each thing is said when pi has finished the one before, so each has clean times.
//                     real: each is said at its own `at`, as it was spoken, so words pile up and join as they did live.
//   --speed X         with --pace real, X times as fast
//   --provider NAME   default anthropic
//   --thinking LEVEL  passed on to pi
//   --app DIR         the app (default: spikes/blank-app). It is worked on in place and put back as it was at the end.
//   --port N          the app's port (default 3400)
//   --out DIR         where the results go (default: spikes/rig/out/<time>-<model>)
//   --wait MS         how long one thing may take (default: one minute for the stand-in, five for a model)
//   --with FILE       another extension for pi to load beside the mode (may be given more than once)
//   --long S          an edit made this many seconds or more after the words is a long wait (default 4)
//
// What pi is started with comes from here. The mode draws a change while it is typed unless TALKMAN_STREAM=0
// is before the command, and the report says when each change could first be seen, when half of it was on
// the page, and how many pieces it was drawn in.
//
// Needs: pi installed, the app's packages installed (pnpm install in it), and Playwright with Chromium
// (found through NODE_PATH). Ports 3417-free, 3418 and the app's port must be free.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { start } from "../../pi-mode/test/rpc.mjs";
import { broken } from "./broken.mjs";
import { gained, middle, share } from "./seen.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..");

const { values } = parseArgs({
  options: {
    standin: { type: "boolean", default: false },
    script: { type: "string", default: join(here, "standin.json") },
    provider: { type: "string", default: "anthropic" },
    model: { type: "string" },
    thinking: { type: "string" },
    say: { type: "string", default: join(here, "card-test.json") },
    limit: { type: "string" },
    pace: { type: "string", default: "step" },
    speed: { type: "string", default: "1" },
    app: { type: "string", default: join(repo, "spikes", "blank-app") },
    port: { type: "string", default: "3400" },
    out: { type: "string" },
    wait: { type: "string" },
    with: { type: "string", multiple: true, default: [] },
    long: { type: "string", default: "4" },
  },
});

if (!values.standin && !values.model) {
  console.error("Say what answers: --standin for the scripted stand-in (free), or --model ID for a real model (this spends money).");
  process.exit(2);
}
if (!["step", "real"].includes(values.pace)) {
  console.error("--pace takes step or real.");
  process.exit(2);
}
if (!values.standin && values.provider === "anthropic" && !process.env.ANTHROPIC_API_KEY) {
  console.error("ANTHROPIC_API_KEY is not set here, so pi cannot reach the model. Set it, or use --standin.");
  process.exit(2);
}

let playwright;
try {
  playwright = createRequire(import.meta.url)("playwright");
} catch {
  console.error("Playwright was not found. In the cloud container: NODE_PATH=/opt/node22/lib/node_modules");
  process.exit(2);
}

const app = resolve(values.app);
const port = Number(values.port);
const name = values.standin ? "standin" : values.model.replace(/[^\w.-]+/g, "-");
const out = resolve(values.out ?? join(here, "out", `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-${name}`));
const wait = Number(values.wait ?? (values.standin ? 60_000 : 300_000));
let said = JSON.parse(readFileSync(values.say, "utf8"));
if (values.limit) said = said.slice(0, Number(values.limit));
if (!existsSync(join(app, "node_modules"))) {
  console.error(`The app's packages are not installed. Run: (cd ${app} && pnpm install)`);
  process.exit(2);
}

mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const log = (words) => process.stderr.write(`${words}\n`);

/** Everything that happened, each with when (ms since 1970), from pi, the page and the rig itself. */
const events = [];
const note = (kind, more = {}) => {
  const event = { at: Date.now(), kind, ...more };
  events.push(event);
  return event;
};

// The app's own code is kept, and put back at the end, whatever happens.
const kept = join(out, "app-before");
cpSync(join(app, "app"), kept, { recursive: true });
// The app's server may write notes for agents into the app's folder (Next.js does). They are left for the run, as they are when Talkman is used, and removed after if they were not there before.
const strays = ["AGENTS.md", "CLAUDE.md"].filter((file) => !existsSync(join(app, file)));
let restored = false;
function restore() {
  if (restored) return;
  restored = true;
  cpSync(join(app, "app"), join(out, "app-after"), { recursive: true });
  rmSync(join(app, "app"), { recursive: true, force: true });
  cpSync(kept, join(app, "app"), { recursive: true });
  for (const file of strays) rmSync(join(app, file), { force: true });
}

// The app's own TypeScript reads each file after a change, to see that it still parses.
let ts = null;
try {
  ts = createRequire(join(app, "package.json"))("typescript");
} catch {
  log("The app has no TypeScript, so files are not checked after each change.");
}

const closers = [];
async function end(code) {
  for (const close of closers.reverse()) await close().catch(() => {});
  restore();
  process.exit(code);
}
process.on("SIGINT", () => void end(130));
process.on("SIGTERM", () => void end(143));

try {
  // 1. The app.
  log(`Starting the app on port ${port}…`);
  const next = spawn(join(app, "node_modules", ".bin", "next"), ["dev", "-p", String(port)], { cwd: app, env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" }, stdio: ["ignore", "pipe", "pipe"] });
  let nextLog = "";
  next.stdout.on("data", (data) => (nextLog += data));
  next.stderr.on("data", (data) => (nextLog += data));
  closers.push(async () => {
    writeFileSync(join(out, "app-server.log"), nextLog);
    next.kill("SIGTERM");
  });
  const url = `http://localhost:${port}/`;
  for (let tries = 0; ; tries++) {
    if (next.exitCode !== null) throw new Error(`The app's server stopped:\n${nextLog}`);
    const ok = await fetch(url).then((response) => response.ok, () => false);
    if (ok) break;
    if (tries > 120) throw new Error(`The app did not answer at ${url}:\n${nextLog}`);
    await sleep(500);
  }

  // 2. pi, in the mode, with the page's channel on its usual port (the app's tag names it) and listening on any.
  log(`Starting pi in Talkman mode with ${values.standin ? "the stand-in" : `${values.provider}/${values.model}`}…`);
  process.env.TALKMAN_PAGE_PORT ??= "3418";
  process.env.TALKMAN_VOICE_PORT ??= "0";
  const chosen = values.standin ? [] : ["--provider", values.provider, "--model", values.model];
  if (values.thinking) chosen.push("--thinking", values.thinking);
  const pi = await start({
    cwd: app,
    script: values.standin ? JSON.parse(readFileSync(values.script, "utf8")) : undefined,
    args: ["--talkman", "--session-dir", join(out, "session"), ...values.with.flatMap((file) => ["-e", resolve(file)]), ...chosen],
    session: true,
    typing: values.standin ? 25 : 0,
    delay: values.standin ? 300 : 0,
    wait,
  });
  closers.push(() => pi.stop());
  // rpc.mjs times records on another clock: this turns its times into the rig's.
  const clock = Date.now() - performance.now();
  const notices = () => pi.records.map(({ record }) => record).filter((record) => record.type === "extension_ui_request" && record.method === "notify").map((record) => record.message);
  let voice = null;
  for (let tries = 0; !voice && tries < 100; tries++) {
    voice = notices().map((message) => /Listening\..*?(http:\/\/\S+)/.exec(message)?.[1]).find(Boolean) ?? null;
    if (!voice) await sleep(100);
  }
  if (!voice) throw new Error(`pi did not start listening.\n${notices().join("\n")}\n${pi.errors()}`);
  const warned = notices().find((message) => /port 3418|will not be told/.test(message));
  if (warned) throw new Error(warned);
  const heardAt = voice.replace("/?t=", "/heard?t=");

  // After every edit or write that worked, read the file as it now is and see that it parses.
  const WRITES = new Set(["edit", "write"]);
  const paths = new Map();
  let read = 0;
  /** An edit or a write of this step has been made: what the page draws from here on is no longer a piece of it. */
  let editMade = false;
  const check = () => {
    for (; read < pi.records.length; read++) {
      const { record } = pi.records[read];
      if (record.type === "tool_execution_start") paths.set(record.toolCallId, record.args?.path);
      if (record.type === "tool_execution_end" && WRITES.has(record.toolName)) editMade = true;
      if (record.type !== "tool_execution_end" || !WRITES.has(record.toolName) || record.isError || !ts) continue;
      const path = paths.get(record.toolCallId);
      if (!path) continue;
      let wrong = null;
      try {
        wrong = broken(ts, path, readFileSync(resolve(app, path), "utf8"));
      } catch {
        continue;
      }
      note("parsed", { path: relative(app, resolve(app, path)), wrong });
    }
  };
  const checking = setInterval(check, 30);
  closers.push(async () => clearInterval(checking));

  // 3. The page, in a real browser, telling the rig whenever the badge, the outlines or the page itself change.
  log("Opening the page…");
  const browser = await playwright.chromium.launch();
  closers.push(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const problems = [];
  page.on("pageerror", (error) => problems.push(String(error)));
  let step = 0;
  /** What the app's own build error says on the page, if it is showing one. */
  const buildError = () =>
    page
      .evaluate(() => {
        for (const portal of document.querySelectorAll("nextjs-portal")) {
          const dialog = portal.shadowRoot?.querySelector("[data-nextjs-dialog], [role=dialog]");
          if (dialog) return (dialog.innerText || dialog.textContent || "build error").trim().slice(0, 300);
        }
        return null;
      })
      .catch(() => null);
  /**
   * Pictures are taken one at a time, and with the typing caret left as it is: to hide it the browser's
   * driver sets a style on every input and takes it off again, and the page would be seen to change when
   * only its picture was taken.
   */
  let shooting = Promise.resolve();
  const shots = [];
  const shoot = (label) => {
    const file = `${String(step).padStart(2, "0")}-${label}.png`;
    shots.push({ step, label, file });
    shooting = shooting.then(() => page.screenshot({ path: join(out, file), caret: "initial" }).catch(() => {}));
    return shooting;
  };
  /** Which pictures this step has had. */
  let taken = new Set();
  let lastOverlay = { marks: 0 };
  /** A piece of a change was written before the edit was made, and the page has not been seen to draw one yet. */
  let pieceWritten = false;
  /** What could be seen of the page, each time that was no longer the same: when, and the page's lines (see `sight` below). */
  const sights = [];
  await page.exposeBinding("__rigTell", (_source, { sight, ...told }) => {
    if (told.kind === "sight") {
      // The lines are long, and are kept here and not with the events. The first reading, and one that is
      // the same as the last (the page was loaded again), is nothing new to see.
      const same = sights.at(-1)?.text === sight;
      if (!same) sights.push({ at: Date.now(), text: sight, lines: sight ? sight.split("\n") : [] });
      if (same || sights.length === 1) return;
      told = { kind: "seen" };
    }
    note(told.kind, told);
    if (told.kind === "early") pieceWritten = true;
    // The first piece of a change that can be seen on the page, while the rest is still being typed.
    if (told.kind === "seen" && pieceWritten && !editMade && !taken.has("building")) (taken.add("building"), shoot("building"));
    if (told.kind !== "overlay") return;
    lastOverlay = told;
    if (told.marks > 0 && told.written === 0 && !taken.has("editing")) (taken.add("editing"), shoot("editing"));
    // The outline turns green as the file is written, a moment before the page draws the change.
    if (told.written > 0 && !taken.has("written")) (taken.add("written"), void sleep(300).then(() => shoot("written")));
  });
  await page.addInitScript(() => {
    // This runs each time the page is loaded: once at the start, and again whenever the app's server has the
    // page load afresh (after an error, say), which loses whatever the page was holding.
    window.__rigTell({ kind: "loaded" });
    let last = "";
    setInterval(() => {
      const root = document.querySelector("talkman-overlay")?.shadowRoot;
      const badge = root?.querySelector(".badge");
      const marks = root ? [...root.querySelectorAll(".mark:not(.out)")].filter((mark) => mark.style.display !== "none") : [];
      const now = { kind: "overlay", there: Boolean(window.__talkman), badge: badge?.dataset.state ?? null, words: badge?.querySelector(".words")?.textContent ?? null, marks: marks.length, written: marks.filter((mark) => mark.classList.contains("written")).length };
      const key = JSON.stringify(now);
      if (key !== last) window.__rigTell(now);
      last = key;
    }, 25);
    // What pi tells the page of a change it draws before the edit is made (each piece written), and what the
    // page tells pi went wrong while it did.
    const found = setInterval(() => {
      const talkman = window.__talkman;
      if (!talkman) return;
      clearInterval(found);
      let lines = "";
      talkman.follow((state) => {
        const now = state?.at?.early ? JSON.stringify(state.at.lines) : "";
        if (now && now !== lines) window.__rigTell({ kind: "early", lines: state.at.lines });
        lines = now;
      });
      const say = talkman.say;
      talkman.say = (type, more) => {
        if (type === "error") window.__rigTell({ kind: "page-failed", message: more?.message });
        return say(type, more);
      };
    }, 20);
    // What can be seen of the page, as a line for every element that takes up room: the element, where it
    // is, how big, how it looks (colours, borders, type and the like) and its own words. It is a reading of
    // the page and not its pixels, but a change that cannot be seen, such as a list with nothing in it yet,
    // changes none of it. `seen.mjs` works on these lines and relies on how each begins.
    const LOOKS = ["color", "backgroundColor", "backgroundImage", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "borderTopColor", "borderTopLeftRadius", "boxShadow", "opacity", "fontFamily", "fontSize", "fontStyle", "fontWeight", "letterSpacing", "textAlign", "textDecorationLine", "transform", "fill", "stroke"];
    const sight = () => {
      const lines = [];
      for (const element of document.body?.querySelectorAll("*") ?? []) {
        if (element.closest("talkman-overlay, nextjs-portal, script, style")) continue;
        const box = element.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        const style = getComputedStyle(element);
        if (style.visibility === "hidden") continue;
        let words = "";
        for (const node of element.childNodes) if (node.nodeType === 3) words += node.nodeValue;
        lines.push([element.tagName, Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height), ...LOOKS.map((look) => style[look]), words].join(" ").replace(/\s+/g, " ").trim());
      }
      return lines.join("\n");
    };
    let sighted = null;
    const look = () => {
      const now = sight();
      if (now !== sighted) window.__rigTell({ kind: "sight", sight: now });
      sighted = now;
    };
    // The page is read once it has laid a change out, and twice more a little later: the styles for new
    // elements can come after the elements.
    let framed = false;
    let soon = 0;
    let later = 0;
    const looks = () => {
      if (!framed) (framed = true), requestAnimationFrame(() => ((framed = false), look()));
      soon ||= setTimeout(() => ((soon = 0), look()), 120);
      later ||= setTimeout(() => ((later = 0), look()), 400);
    };
    // The page's own changes: the first after a file is written is the change reaching the screen. Each
    // also has the page read again, and the rig is told when what can be seen is no longer the same.
    let quiet = true;
    const watch = () => {
      new MutationObserver(() => {
        looks();
        if (!quiet) return;
        quiet = false;
        window.__rigTell({ kind: "dom" });
        setTimeout(() => (quiet = true), 40);
      }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
      looks();
    };
    addEventListener("load", looks);
    if (document.documentElement) watch();
    else document.addEventListener("readystatechange", watch, { once: true });
  });
  await page.goto(url, { waitUntil: "load" });
  await page.waitForFunction(() => window.__talkman?.state, null, { timeout: 15_000 }).catch(() => {
    throw new Error("The page never heard from pi: window.__talkman.state stayed empty. Is the script tag in the app's layout?");
  });
  await sleep(1500);
  await shoot("start");
  await shooting;

  // 4. Say each thing, as the listening page would.
  const piRecords = () => pi.records.map(({ at, record }) => ({ at: Math.round(at + clock), record }));
  async function hear(text) {
    const now = Date.now();
    const heard = note("heard", { step, text });
    const response = await fetch(heardAt, { method: "POST", body: JSON.stringify({ text, times: { spoke: now, last: now, quiet: now, settled: now } }) });
    if (!response.ok) throw new Error(`pi would not hear it: ${response.status} ${await response.text()}`);
    heard.given = (await response.json()).given;
  }
  const settledAfter = (from) => pi.until((record) => record.type === "agent_settled" && pi.records.length > from, wait);
  /** pi has settled and nothing is waiting to start another run. */
  const idle = () => {
    const types = pi.records.map(({ record }) => record.type);
    return types.lastIndexOf("agent_settled") > types.lastIndexOf("agent_start");
  };
  let failed = null;
  const began = Date.now();
  try {
    if (values.pace === "step") {
      for (const [index, { say }] of said.entries()) {
        // The outlines of the change before have faded, so none of them is taken for this one's.
        for (let waited = 0; lastOverlay.marks > 0 && waited < 3000; waited += 50) await sleep(50);
        step = index + 1;
        taken = new Set();
        pieceWritten = false;
        editMade = false;
        log(`${step}/${said.length}  ${say.slice(0, 90)}`);
        const settled = settledAfter(pi.records.length);
        await hear(say);
        await settled;
        // The outline of what was written waits for the page to draw it, then shows; give it time to be seen.
        await sleep(1100);
        await shoot("done");
        await shooting;
        note("screen", { step, buildError: await buildError() });
      }
    } else {
      const speed = Number(values.speed) || 1;
      for (const [index, { at, say }] of said.entries()) {
        const due = began + (at * 1000) / speed;
        if (due > Date.now()) await sleep(due - Date.now());
        step = index + 1;
        taken = new Set();
        pieceWritten = false;
        editMade = false;
        log(`${step}/${said.length}  ${say.slice(0, 90)}`);
        await hear(say);
        void sleep(2500).then(() => shoot("after"));
      }
      for (let quiet = 0; quiet < 4; ) {
        if (Date.now() - began > (said.at(-1).at * 1000) / speed + wait) throw new Error("pi did not finish.");
        quiet = idle() ? quiet + 1 : 0;
        await sleep(500);
      }
      await sleep(1100);
      await shoot("done");
      await shooting;
      note("screen", { step, buildError: await buildError() });
    }
  } catch (error) {
    failed = String(error.message ?? error).split("\n")[0];
    log(`Stopped: ${failed}`);
  }
  check();
  await page.screenshot({ path: join(out, "final-page.png"), fullPage: true, caret: "initial" });

  // 5. Work out what happened, run by run. A run is from pi starting on something to pi settling.
  const records = piRecords();
  writeFileSync(join(out, "records.jsonl"), records.map((entry) => JSON.stringify(entry)).join("\n"));
  for (const { at, record } of records) {
    const update = record.assistantMessageEvent?.type;
    if (record.type === "agent_start") events.push({ at, kind: "run-start" });
    else if (record.type === "agent_settled") events.push({ at, kind: "run-settled" });
    else if (record.type === "message_update") events.push({ at, kind: update === "toolcall_start" ? "tool-typing" : "model-output" });
    else if (record.type === "tool_execution_end") events.push({ at, kind: "tool-end", tool: record.toolName, failed: Boolean(record.isError) });
    else if (record.type === "message_end" && record.message?.role === "assistant") events.push({ at, kind: "reply", usage: record.message.usage ?? {}, stop: record.message.stopReason });
    else if (record.type === "extension_ui_request" && record.method === "notify") events.push({ at, kind: "notice", text: record.message });
  }
  events.sort((a, b) => a.at - b.at);

  const runs = [];
  const parsed = events.filter((event) => event.kind === "parsed");
  /** The files that did not parse at a moment: each file as it was last read. */
  const brokenAt = (at) => {
    const last = new Map();
    for (const event of parsed) if (event.at <= at) last.set(event.path, event.wrong);
    return [...last].filter(([, wrong]) => wrong).map(([path, wrong]) => ({ path, ...wrong }));
  };
  const starts = events.filter((event) => event.kind === "run-start");
  for (const [index, begin] of starts.entries()) {
    const until = events.find((event) => event.kind === "run-settled" && event.at >= begin.at)?.at ?? Infinity;
    const before = index ? (events.findLast((event) => event.kind === "run-settled" && event.at < begin.at)?.at ?? starts[index - 1].at) : -Infinity;
    const after = starts[index + 1]?.at ?? Infinity;
    // What set it off is the last thing heard before it started; what was heard after that joined it.
    const heard = events.filter((event) => event.kind === "heard" && event.at > before && event.at <= until);
    const first = heard.filter((event) => event.at <= begin.at + 5);
    const from = first.at(-1)?.at ?? begin.at;
    const inRun = events.filter((event) => event.at >= from && event.at <= Math.min(until + 1600, after));
    const till = (test) => {
      const found = inRun.find(test);
      return found ? found.at - from : null;
    };
    const write = inRun.find((event) => event.kind === "tool-end" && WRITES.has(event.tool) && !event.failed && event.at <= until);
    // Where changes are drawn while they are typed: the pieces written before the edit was made, and the page drawing the first.
    const pieces = inRun.filter((event) => event.kind === "early" && event.at <= (write?.at ?? until));
    // How much of the change was on the page each time what could be seen changed, and the first time it
    // was half. The change is what the page had at the end of the run and did not have at its start.
    const end = Math.min(until + 1600, after);
    const sightBefore = sights.findLast((sight) => sight.at <= from);
    const sightAfter = sights.findLast((sight) => sight.at <= end);
    const built = write && sightBefore && sightAfter !== sightBefore ? sights.filter((sight) => sight.at > from && sight.at <= end).map((sight) => ({ at: sight.at - from, share: share(sightBefore.lines, sightAfter.lines, sight.lines) })) : [];
    const half = built.find((step) => step.share >= 0.5);
    const overlay = inRun.filter((event) => event.kind === "overlay");
    const replies = inRun.filter((event) => event.kind === "reply" && event.at <= until);
    const sum = (key) => replies.reduce((total, reply) => total + (reply.usage[key] ?? 0), 0);
    runs.push({
      run: index + 1,
      steps: heard.map((event) => event.step),
      said: first.map((event) => event.text),
      joined: heard.filter((event) => event.at > begin.at + 5).map((event) => event.text),
      ms: {
        modelOutput: till((event) => event.kind === "model-output" || event.kind === "tool-typing"),
        editTyping: till((event) => event.kind === "tool-typing"),
        outlineShown: till((event) => event.kind === "overlay" && event.marks > 0 && event.written === 0),
        // The first change that could be seen, not the first of any kind: a piece can be a container with nothing in it yet.
        firstShown: pieces.length ? till((event) => event.kind === "seen" && event.at >= pieces[0].at && event.at < (write?.at ?? until)) : null,
        halfShown: half?.at ?? null,
        fileWritten: write ? write.at - from : null,
        pageChanged: write ? till((event) => event.kind === "dom" && event.at >= write.at) : null,
        outlineGreen: write ? till((event) => event.kind === "overlay" && event.written > 0 && event.at >= write.at) : null,
        settled: Number.isFinite(until) ? until - from : null,
      },
      badgeWorking: overlay.some((event) => event.badge === "working"),
      badgeAfter: overlay.filter((event) => event.badge && event.badge !== "working").at(-1)?.words ?? null,
      outlines: Math.max(0, ...overlay.map((event) => event.marks)),
      pieces: pieces.length,
      // The share of the change that was on the page, each time what could be seen changed (ms from the words reaching pi).
      built: built.map((step) => ({ at: step.at, share: step.share == null ? null : Math.round(step.share * 100) / 100 })),
      // What the page told pi went wrong while pieces were on it: pi then takes them back until the edit is made.
      pageFailed: inRun.filter((event) => event.kind === "page-failed").map((event) => event.message),
      // How many times the page was loaded afresh, and not just redrawn, while the run went on.
      loadedAfresh: inRun.filter((event) => event.kind === "loaded").length,
      edits: inRun.filter((event) => event.kind === "tool-end" && WRITES.has(event.tool) && event.at <= until).length,
      failedEdits: inRun.filter((event) => event.kind === "tool-end" && WRITES.has(event.tool) && event.failed && event.at <= until).length,
      // Files that do not parse when the run ends, whether this run broke them or an earlier one did. While there are any, the screen shows the page from before the break.
      broken: brokenAt(Math.min(until + 200, after)),
      buildError: inRun.filter((event) => event.kind === "screen").at(-1)?.buildError ?? null,
      modelAsked: replies.length,
      outcome: inRun.filter((event) => event.kind === "notice" && event.at >= begin.at).at(-1)?.text ?? null,
      tokens: { input: sum("input"), output: sum("output"), cacheRead: sum("cacheRead"), cacheWrite: sum("cacheWrite") },
      cost: replies.reduce((total, reply) => total + (reply.usage.cost?.total ?? 0), 0),
    });
  }

  const wrote = runs.filter((run) => run.ms.fileWritten != null);
  const stages = ["modelOutput", "editTyping", "outlineShown", "firstShown", "halfShown", "fileWritten", "pageChanged", "outlineGreen", "settled"];
  // Where changes are drawn while they are typed: those of which something could be seen, and of which half was on the page, before
  // the edit was made, and how long before it. The edit being made is what they are held against, and not the
  // page changing after it: a change that was drawn whole while it was typed changes nothing on the page when
  // its edit is made. See `gained` in seen.mjs.
  const drawn = gained(runs, Number(values.long) * 1000);
  const summary = {
    model: values.standin ? "stand-in" : `${values.provider}/${values.model}`,
    thinking: values.thinking ?? null,
    pace: values.pace,
    said: said.length,
    runs: runs.length,
    changes: wrote.length,
    middleMs: Object.fromEntries(stages.map((stage) => [stage, middle(wrote.map((run) => run.ms[stage]))])),
    badgeWorkingSeen: `${runs.filter((run) => run.badgeWorking).length} of ${runs.length} runs`,
    outlineSeen: `${wrote.filter((run) => run.ms.outlineShown != null).length} of ${wrote.length} changes`,
    outlineGreenSeen: `${wrote.filter((run) => run.ms.outlineGreen != null).length} of ${wrote.length} changes`,
    // Where changes are drawn while they are typed. With TALKMAN_STREAM=0 none shows before its edit is made. "Sooner" is before the edit was made.
    shownWhileTyped: `${drawn.seen} of ${drawn.changes} changes`,
    middleMsSooner: drawn.middleMsSeen,
    halfWhileTyped: `${drawn.half} of ${drawn.changes} changes`,
    middleMsHalfSooner: drawn.middleMsHalf,
    // How many changes brought something new that could be seen: only those have a half to speak of.
    broughtSomethingNew: `${drawn.brought} of ${drawn.changes} changes`,
    // The same of the edits made this long or longer after the words, and of how many something, and half, showed sooner than that.
    longWaits: drawn.long,
    takenBackForThePage: runs.filter((run) => run.pageFailed.length).map((run) => ({ run: run.run, said: run.pageFailed[0] })),
    pageLoadedAfresh: `${runs.filter((run) => run.loadedAfresh).length} of ${runs.length} runs`,
    failedEdits: runs.reduce((total, run) => total + run.failedEdits, 0),
    outputTokens: runs.reduce((total, run) => total + run.tokens.output, 0),
    cost: Number(runs.reduce((total, run) => total + run.cost, 0).toFixed(4)),
    seconds: Math.round((Date.now() - began) / 1000),
    failed,
    pageErrors: problems,
    // A file that does not parse throws nothing in the page, so it is counted by itself.
    brokenFiles: ts ? `${runs.filter((run) => run.broken.length).length} of ${runs.length} runs ended with a file that does not parse` : "not checked",
    brokenRuns: runs.filter((run) => run.broken.length).map((run) => ({ run: run.run, ...run.broken[0] })),
    buildErrorsSeen: runs.filter((run) => run.buildError).length,
  };
  writeFileSync(join(out, "results.json"), JSON.stringify({ summary, runs, shots, events }, null, 1));

  // 6. A page to read it by, and the same in the terminal.
  const s = (ms) => (ms == null ? "–" : (ms / 1000).toFixed(1));
  const esc = (text) => String(text ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  const head = ["Run", "Said", "Model starts", "Edit typing", "Outline", "First shows", "Half shows", "Pieces", "File written", "Page changed", "Green", "Settled", "Badge", "File parses", "Out tokens", "Cost"];
  const rowOf = (run) => [run.run, [...run.said, ...run.joined.map((text) => `(+) ${text}`)].join(" / "), s(run.ms.modelOutput), s(run.ms.editTyping), s(run.ms.outlineShown), s(run.ms.firstShown), s(run.ms.halfShown), run.pageFailed.length ? `${run.pieces}, taken back` : run.pieces, s(run.ms.fileWritten), s(run.ms.pageChanged), s(run.ms.outlineGreen), s(run.ms.settled), run.badgeWorking ? "yes" : "no", run.broken.length ? `NO: ${run.broken[0].path} line ${run.broken[0].line}` : "yes", run.tokens.output, `$${run.cost.toFixed(3)}`];
  const picturesOf = (run) => shots.filter((shot) => run.steps.includes(shot.step));
  writeFileSync(
    join(out, "report.html"),
    `<!doctype html><meta charset="utf-8"><title>Talkman rig: ${esc(summary.model)}</title>
<style>body{font:14px/1.45 system-ui,sans-serif;margin:24px;color:#111}table{border-collapse:collapse}td,th{border:1px solid #ddd;padding:4px 8px;text-align:right;vertical-align:top}td:nth-child(2),th:nth-child(2){text-align:left;max-width:420px}
.run{margin:28px 0;border-top:1px solid #ddd;padding-top:12px}.shots{display:flex;gap:10px;flex-wrap:wrap}figure{margin:0}img{width:400px;border:1px solid #ccc;display:block}figcaption{color:#666;font-size:12px}pre{background:#f6f6f6;padding:10px;overflow:auto}</style>
<h1>Talkman rig: ${esc(summary.model)}, ${esc(summary.pace)} pace</h1>
<pre>${esc(JSON.stringify(summary, null, 1))}</pre>
<p>Times are seconds from the words reaching pi. "(+)" marks words that were heard while the run was under way. "First shows" and "Pieces" are for changes drawn while they are typed (not with TALKMAN_STREAM=0): when something of the change could first be seen before the edit was made, and how many pieces were written before it. "Half shows" is when half of what the change brought was on the page, drawn early or not. Both go by the rig's reading of the page (each element's place, size, look and words), not by its pixels. In the summary, "sooner" is how long before the edit was made ("File written"), and a change whose pieces were taken back is not counted as one that showed early. "Page changed" is the first change to the page's elements after the edit was made: a change that was already drawn whole while it was typed has none.</p>
<table><tr>${head.map((cell) => `<th>${cell}</th>`).join("")}</tr>${runs.map((run) => `<tr>${rowOf(run).map((cell) => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</table>
${runs.map((run) => `<div class="run"><b>Run ${run.run}.</b> ${esc([...run.said, ...run.joined].join(" / "))}<br><small>${esc(run.outcome ?? "")}</small><div class="shots">${picturesOf(run).map((shot) => `<figure><img src="${shot.file}"><figcaption>${shot.label}</figcaption></figure>`).join("")}</div></div>`).join("")}
<h2>The page at the end</h2><img src="final-page.png" style="width:640px">`,
  );

  const cut = (words, width) => (words.length > width ? `${words.slice(0, width - 1)}…` : words.padEnd(width));
  console.log(`\n${summary.model}, ${summary.pace} pace. Seconds from the words reaching pi.\n`);
  console.log(`${"#".padStart(3)}  ${cut("said", 44)} ${["model", "typing", "outline", "shows", "half", "written", "page", "green", "settled"].map((word) => word.padStart(8)).join("")}  badge  cost`);
  for (const run of runs) console.log(`${String(run.run).padStart(3)}  ${cut([...run.said, ...run.joined].join(" / "), 44)} ${stages.map((stage) => s(run.ms[stage]).padStart(8)).join("")}  ${run.badgeWorking ? "yes  " : "no   "}  $${run.cost.toFixed(3)}`);
  console.log(`\nmiddle of the ${wrote.length} runs that wrote a file:\n     ${" ".repeat(44)} ${stages.map((stage) => s(summary.middleMs[stage]).padStart(8)).join("")}`);
  console.log(`\nbadge "Working" seen in ${summary.badgeWorkingSeen}; outline while typing in ${summary.outlineSeen}; green outline in ${summary.outlineGreenSeen}.`);
  if (runs.some((run) => run.pieces)) {
    console.log(`drawn while typed: something of ${summary.shownWhileTyped} could be seen before the edit was made, in the middle ${s(summary.middleMsSooner)} s before it.`);
    console.log(`                   half of ${summary.halfWhileTyped} was on the page before the edit was made, in the middle ${s(summary.middleMsHalfSooner)} s before it (${drawn.brought} brought something new to see).`);
    const long = drawn.long;
    if (long.changes) {
      console.log(`                   edits made ${long.ms / 1000} s or more after the words: ${long.changes} (${long.brought} brought something new). Something of ${long.seen} could be seen before the edit, in the middle ${s(long.middleMsSeen)} s before it, and half of ${long.half}, ${s(long.middleMsHalf)} s before it.`);
      console.log(`                   In under ${long.ms / 1000} s: something of ${long.seenUnder}, half of ${long.halfUnder}.`);
    }
    console.log(`                   taken back because the page failed on a piece: ${summary.takenBackForThePage.length} (not counted above).`);
  }
  console.log(`the page was loaded afresh, not just redrawn, in ${summary.pageLoadedAfresh}.`);
  console.log(`files: ${summary.brokenFiles}${summary.brokenRuns.length ? ` (${summary.brokenRuns.map((run) => `run ${run.run}: ${run.path} line ${run.line}, ${run.says}`).join("; ")})` : ""}. The app's build error was on the page after ${summary.buildErrorsSeen} runs.`);
  console.log(`cost $${summary.cost.toFixed(2)}, ${summary.outputTokens} output tokens, ${summary.seconds} s${failed ? `; stopped early: ${failed}` : ""}.`);
  console.log(`\nresults: ${out}/report.html (pictures), results.json, session/ (pi's own record)`);
  const sessions = existsSync(join(out, "session")) ? readdirSync(join(out, "session"), { recursive: true }).filter((file) => String(file).endsWith(".jsonl")) : [];
  if (sessions.length) console.log(`same measures as the live runs: node spikes/voice-in/measure/run.cjs ${join(out, "session", String(sessions[0]))} --quiet`);
  await end(failed ? 1 : 0);
} catch (error) {
  console.error(String(error.stack ?? error));
  await end(1);
}
