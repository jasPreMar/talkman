// Throwaway test. The same asks, on the same app, with the same model:
// a short coding-agent loop (pi) against today's Pablo first try.
//
//   node run.mjs --mock                 no credits: a stand-in model, proves the plumbing
//   node run.mjs                        real: the one-page app, pi and today's Pablo, through LiveKit Inference
//   node run.mjs --hard                 real: the harder app (several files, pointing, vague asks)
//   node run.mjs --model openai/gpt-6-luna --only 1,2,3 --variants pi,pi-full,today
//
// For every ask the runner itself watches the files and the page, so both
// versions are timed the same way: when a file first changed, when the screen
// first changed, when the run ended, and whether the page then passes the ask's check.
import { spawn, execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { createServer } from "vite";
import { asks as easyAsks, helpers } from "./asks.mjs";
import { asks as hardAsks } from "./asks-hard.mjs";
import { startMock } from "./mock.mjs";
import { PARTS, SNAPSHOT } from "./page.mjs";
import { makePi } from "./pi.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const mock = flag("mock");
const hard = flag("hard");
const appDir = join(here, hard ? "app-hard" : "app");
const srcDir = join(appDir, "src");
const startDir = join(here, "starts", hard ? "hard" : "easy");
const FILE = "src/App.tsx";
const agentDir = join(here, "..", "..", "agent");
const python = join(agentDir, ".venv", "bin", "python");
const modelId = value("model", "deepseek-ai/deepseek-v4.1-flash");
const variants = value("variants", "pi,today").split(",");
const only = value("only", mock ? (hard ? "1" : "1,3") : "").split(",").filter(Boolean).map(Number);
const chosen = (hard ? hardAsks : easyAsks).map((ask, i) => ({ ...ask, n: i + 1 })).filter((ask) => !only.length || only.includes(ask.n));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const seconds = (ms) => (ms == null ? null : Math.round(ms / 10) / 100);
const median = (list) => {
  const sorted = list.filter((x) => x != null).sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null;
};
const fmt = (s) => (s == null ? "  –  " : `${s.toFixed(2)}s`);

const files = (dir) => readdirSync(dir, { recursive: true }).map(String).filter((name) => statSync(join(dir, name)).isFile()).sort();
/** When each source file was last written: changes when any of them is written, added or removed. */
const written = () => files(srcDir).map((name) => `${name}:${statSync(join(srcDir, name)).mtimeMs}`).join("|");
/** Put the source back as it started, touching only what differs. */
function restore() {
  mkdirSync(srcDir, { recursive: true });
  const want = files(startDir);
  for (const name of files(srcDir)) if (!want.includes(name)) rmSync(join(srcDir, name));
  for (const name of want) {
    const to = join(srcDir, name);
    if (!existsSync(to) || readFileSync(to, "utf8") !== readFileSync(join(startDir, name), "utf8")) cpSync(join(startDir, name), to);
  }
}

async function main() {
  mkdirSync(join(here, "results"), { recursive: true });
  restore();

  const server = await createServer({ root: appDir, configFile: join(appDir, "vite.config.mjs"), server: { port: 5199 } });
  await server.listen();
  const url = server.resolvedUrls.local[0];
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: "chrome" }));
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(url);
  await page.waitForSelector("h1");
  const snap = () => page.evaluate(SNAPSHOT).catch(() => ({ look: "", blank: true, error: "" }));
  const start = (await snap()).look;

  const stand = mock ? await startMock(appDir) : null;
  const real = mock ? null : JSON.parse(execFileSync(python, ["-c", TOKEN], { cwd: agentDir, encoding: "utf8" }));
  const baseUrl = mock ? stand.url : real.url;
  const apiKey = mock ? "mock" : real.token;

  const made = [];
  for (const name of variants) {
    if (name === "pi" || name === "pi-full") made.push(await makePi({ appDir, file: FILE, model: modelId, baseUrl, apiKey, agentDir: join(here, ".pi-agent"), stopEarly: name === "pi" }));
    else if (name === "today") made.push(await makeToday(mock ? `local:${modelId}` : modelId, baseUrl));
    else throw new Error(`no such variant: ${name}`);
  }
  console.log(
    `${mock ? "Stand-in model, no credits." : `Real model ${modelId} through LiveKit Inference: this spends credits.`} ${hard ? "Harder app" : "One-page app"}, ${chosen.length} asks, ${made.map((v) => v.name).join(" and ")}.\n`,
  );

  /** Put the app back as it started and wait for the page to show it. */
  async function reset() {
    restore();
    for (let tries = 0; tries < 3; tries++) {
      const until = Date.now() + 3000;
      while (Date.now() < until) {
        const now = await snap();
        if (now.look === start && !now.error) return;
        await sleep(50);
      }
      await page.reload();
      await page.waitForSelector("h1").catch(() => {});
    }
    throw new Error("the app did not come back to its starting state");
  }

  const rows = [];
  for (const variant of made) {
    for (const ask of chosen) {
      await reset();
      await sleep(200);
      const partsBefore = ask.region ? await page.evaluate(PARTS(ask.region)) : null;
      const wrote0 = written();
      let last = start;
      let firstWrite = null;
      let firstSeen = null;
      let watching = true;
      const t0 = Date.now();
      const watcher = (async () => {
        while (watching) {
          if (firstWrite == null && written() !== wrote0) firstWrite = Date.now() - t0;
          if (firstSeen == null) {
            const now = await snap();
            if (now.look !== start && !now.error && !now.blank) firstSeen = Date.now() - t0;
          }
          await sleep(30);
        }
      })();
      /** What an edit did on screen, against how the page looked before that edit. */
      const screen = async () => {
        const until = Date.now() + 1500;
        let now = await snap();
        while (Date.now() < until && now.look === last && !now.error) {
          await sleep(40);
          now = await snap();
        }
        if (now.error) return { ok: false, text: `The page broke after this edit: ${now.error}\nFix it.` };
        if (now.blank) return { ok: false, text: "The page is blank after this edit. Something throws when it draws. Fix it." };
        if (now.look === last) return { ok: false, text: "Nothing changed on screen after this edit: the designer sees the page exactly as before. Work out why, then make the change so that it shows." };
        last = now.look;
        return { ok: true, text: "" };
      };
      const outcome = await variant.run(ask, screen);
      const done = Date.now() - t0;
      await sleep(800);
      watching = false;
      await watcher;
      const end = await snap();
      let ok = false;
      let note = "";
      if (!end.error && !end.blank) {
        try {
          if (ask.region) {
            const after = await page.evaluate(PARTS(ask.region));
            const changed = !!after && after.inside !== partsBefore.inside;
            const kept = !!after && after.outside === partsBefore.outside;
            ok = changed && kept;
            if (!ok) note = !after ? "that part is gone" : !changed ? "that part did not change" : "it changed things outside that part";
          } else {
            ok = !!(await page.evaluate(`(() => { const h = ${helpers}; ${ask.check} })()`));
          }
        } catch (err) {
          note = `check could not run: ${String(err.message).split("\n")[0]}`;
        }
      }
      const row = {
        variant: variant.name,
        n: ask.n,
        kind: ask.kind ?? "",
        say: ask.say,
        ok,
        broke: !!(end.error || end.blank),
        edit_s: seconds(firstWrite),
        seen_s: seconds(firstSeen),
        done_s: seconds(done),
        calls: outcome.calls,
        edits: outcome.edits,
        gaveUp: !!outcome.gaveUp,
        failed: outcome.failed ?? [],
        ...(outcome.other?.length ? { other: outcome.other } : {}),
        ...(outcome.files?.length ? { files: outcome.files } : {}),
        ...(outcome.steps?.length ? { steps: outcome.steps } : {}),
        ...(note ? { note } : {}),
        ...(end.error ? { error: end.error.slice(0, 200) } : {}),
      };
      rows.push(row);
      const marks = [...row.failed, ...(row.other ?? []), ...(note ? [note] : []), ...(row.error ? [row.error] : [])];
      console.log(
        `${row.variant.padEnd(18)} ${String(row.n).padStart(2)} ${(row.kind || "").padEnd(9)} ${row.ok ? "ok   " : row.broke ? "BROKE" : "no   "} seen ${fmt(row.seen_s)}  done ${fmt(row.done_s)}  calls ${row.calls}  ${row.say}${marks.length ? `\n${" ".repeat(33)}! ${marks.join(" | ").slice(0, 260)}` : ""}`,
      );
    }
  }

  console.log("\nSummary");
  for (const variant of made) {
    const mine = rows.filter((row) => row.variant === variant.name);
    const kinds = [...new Set(mine.map((row) => row.kind).filter(Boolean))];
    console.log(
      `${variant.name.padEnd(18)} right ${mine.filter((row) => row.ok).length} of ${mine.length}   first change on screen: median ${fmt(median(mine.map((r) => r.seen_s)))}, slowest ${fmt(Math.max(...mine.map((r) => r.seen_s ?? 0)))}   until it stopped: median ${fmt(median(mine.map((r) => r.done_s)))}, slowest ${fmt(Math.max(...mine.map((r) => r.done_s ?? 0)))}   no change at all: ${mine.filter((r) => r.seen_s == null).length}   broke the page: ${mine.filter((r) => r.broke).length}   model calls per ask: ${(mine.reduce((sum, r) => sum + (r.calls || 0), 0) / mine.length).toFixed(1)}`,
    );
    if (kinds.length) console.log(`${" ".repeat(19)}${kinds.map((kind) => `${kind} ${mine.filter((r) => r.kind === kind && r.ok).length}/${mine.filter((r) => r.kind === kind).length}`).join("   ")}`);
  }
  const out = join(here, "results", `${new Date().toISOString().replace(/[:.]/g, "-")}${hard ? "-hard" : ""}${mock ? "-mock" : ""}.json`);
  writeFileSync(out, JSON.stringify({ model: modelId, mock, hard, rows }, null, 2));
  console.log(`\nSaved ${relative(process.cwd(), out)}`);

  for (const variant of made) await variant.close();
  restore();
  stand?.close();
  await browser.close();
  await server.close();
}

// A short-lived pass for LiveKit Inference, made the way Pablo's agent makes it, from the agent's own keys.
// Only the pass is handed over, in memory. Nothing is printed or written.
const TOKEN = `
import json, os
from dotenv import load_dotenv
load_dotenv(".env.local")
from livekit.agents.inference._utils import create_access_token, get_default_inference_url
print(json.dumps({"url": get_default_inference_url(), "token": create_access_token(os.environ["LIVEKIT_API_KEY"], os.environ["LIVEKIT_API_SECRET"], ttl=3600)}))
`;

/** Today's Pablo first try, run by the agent's own Python (see today.py). */
async function makeToday(model, baseUrl) {
  const child = spawn(python, [join(here, "today.py"), model], {
    cwd: agentDir,
    env: { ...process.env, PYTHONPATH: agentDir, PABLO_LOCAL_URL: baseUrl },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const lines = createInterface({ input: child.stdout });
  let onLine = () => {};
  lines.on("line", (line) => {
    try {
      onLine(JSON.parse(line));
    } catch {
      /* not ours */
    }
  });
  await new Promise((resolve, reject) => {
    onLine = (message) => message.ev === "ready" && resolve();
    child.on("exit", (code) => reject(new Error(`today.py stopped (${code})`)));
  });
  return {
    name: "today (first try)",
    run(ask) {
      return new Promise((resolve) => {
        onLine = (message) => message.ev === "done" && resolve(message);
        child.stdin.write(`${JSON.stringify({ say: ask.say, root: appDir, path: FILE, point: ask.point ?? null })}\n`);
      });
    },
    async close() {
      child.stdin.end();
      child.kill();
    },
  };
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
