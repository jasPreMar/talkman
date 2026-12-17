#!/usr/bin/env node
// Times a change: from sending what is asked to the file being written, and how many times the model was asked.
//
//   node speed/run.mjs --standin                        the scripted stand-in: checks the wiring, costs nothing
//   node speed/run.mjs --provider NAME --model ID       a real model, as pi is signed in to it. This spends money.
//
// It drives pi over its RPC mode on a copy of a small app, sending each request in turn in one session, and
// does it two ways: plain pi, and pi with Talkman mode on. What changed is worked out by comparing files.
//
//   --app DIR         the app to work on (default: the sample here). It is copied, never changed.
//   --requests FILE   a JSON list of what to ask (default: requests.json here)
//   --only WAY        plain or talkman
//   --thinking LEVEL  passed on to pi
//   --pi BIN          the pi to run (default: the one in this repo if it has one, else the installed pi)
//   --out FILE        where to write the numbers as JSON
//   --wait MS         how long one request may take (default: half a minute for the stand-in, ten minutes for a model)
//   --slow MS         makes the stand-in take this long over each answer
//
// The time to the first write is taken from pi's edit and write tools. Where a file changed some other way
// (plain pi may write with its shell), it is the time the folder was first seen to change.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { notices, PACKAGE, piBin, start } from "../test/rpc.mjs";
import { middle, timesOf } from "./measure.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const WAYS = ["plain", "talkman"];
const SKIP = new Set(["node_modules", ".git", ".next", "dist", "build"]);

const { values } = parseArgs({
  options: {
    standin: { type: "boolean", default: false },
    provider: { type: "string" },
    model: { type: "string" },
    thinking: { type: "string" },
    app: { type: "string", default: join(here, "sample") },
    requests: { type: "string", default: join(here, "requests.json") },
    only: { type: "string" },
    pi: { type: "string", default: piBin() },
    out: { type: "string" },
    wait: { type: "string" },
    slow: { type: "string", default: "0" },
  },
});

if (!values.standin && !(values.provider && values.model)) {
  process.stderr.write("Say what answers: --standin for the scripted stand-in (free), or --provider NAME --model ID for a real model (this spends money).\n");
  process.exit(2);
}
if (values.only && !WAYS.includes(values.only)) {
  process.stderr.write(`--only takes ${WAYS.join(" or ")}.\n`);
  process.exit(2);
}

/** Every file under a folder with what it holds, by its path from the folder. */
function filesIn(root, dir = root, found = new Map()) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) filesIn(root, path, found);
    else found.set(relative(root, path), readFileSync(path, "utf8"));
  }
  return found;
}

/** The files that differ between two readings, made and removed ones included. */
function changedBetween(before, after) {
  const paths = new Set([...before.keys(), ...after.keys()]);
  return [...paths].filter((path) => before.get(path) !== after.get(path)).sort();
}

const requests = JSON.parse(readFileSync(values.requests, "utf8"));
const script = values.standin ? JSON.parse(readFileSync(join(here, "standin.json"), "utf8")) : undefined;
const model = values.standin ? "the scripted stand-in" : `${values.provider}/${values.model}`;
const chosen = values.standin ? [] : ["--provider", values.provider, "--model", values.model];
if (values.thinking) chosen.push("--thinking", values.thinking);
const wait = Number(values.wait ?? (values.standin ? 30_000 : 600_000));

async function timed(way) {
  const cwd = mkdtempSync(join(tmpdir(), "talkman-pi-speed-app-"));
  cpSync(values.app, cwd, { recursive: true, filter: (path) => !SKIP.has(path.split("/").pop()) });
  const pi = await start({ cwd, script, bin: values.pi, extension: way === "talkman" ? PACKAGE : null, args: [...chosen, ...(way === "talkman" ? ["--talkman"] : [])], wait, delay: Number(values.slow) });
  // When the folder was first seen to change since a request was sent.
  let seen = null;
  const watcher = watch(cwd, { recursive: true }, () => (seen ??= performance.now()));
  const rows = [];
  try {
    for (const request of requests) {
      const before = filesIn(cwd);
      seen = null;
      try {
        const { sent, records } = await pi.prompt(request);
        const times = timesOf(sent, records);
        const changed = changedBetween(before, filesIn(cwd));
        if (times.firstWrite === null && changed.length && seen !== null) times.firstWrite = Math.round(seen - sent);
        // What the mode said when the run ended. Plain pi says nothing of its own.
        rows.push({ request, ...times, changed, said: notices(records).at(-1) ?? null });
      } catch (error) {
        // What was timed so far is still worth having. Nothing after this can be trusted, so the run ends here.
        rows.push({ request, error: String(error.message ?? error).split("\n")[0] });
        break;
      }
    }
  } finally {
    watcher.close();
    await pi.stop().catch(() => {});
    rmSync(cwd, { recursive: true, force: true });
  }
  // The middle is of the requests that wrote a file, for every column, so the columns are of the same runs.
  const wrote = rows.filter((row) => row.firstWrite != null);
  const of = (key) => middle(wrote.map((row) => row[key]));
  return { name: way, rows, middle: { of: wrote.length, firstWord: of("firstWord"), firstWrite: of("firstWrite"), settled: of("settled"), calls: of("calls") } };
}

const ms = (number) => (number == null ? "–" : `${Math.round(number)} ms`);
const cut = (words, width) => (words.length > width ? `${words.slice(0, width - 1)}…` : words);

function table(way) {
  const head = ["asked", "first word", "first write", "the end", "calls", "changed"];
  const lines = way.rows.map((row) =>
    row.error ? [cut(row.request, 44), "–", "–", "–", "–", `failed: ${cut(row.error, 60)}`] : [cut(row.request, 44), ms(row.firstWord), ms(row.firstWrite), ms(row.settled), String(row.calls), row.changed.join(", ") || "nothing"],
  );
  lines.push([`the middle, of the ${way.middle.of} that wrote a file`, ms(way.middle.firstWord), ms(way.middle.firstWrite), ms(way.middle.settled), String(way.middle.calls ?? "–"), ""]);
  const widths = head.map((title, column) => Math.max(title.length, ...lines.map((line) => line[column].length)));
  const row = (cells) => cells.map((cell, column) => cell.padEnd(widths[column])).join("  ").trimEnd();
  return [`${way.name}`, row(head), row(widths.map((width) => "-".repeat(width))), ...lines.map(row)].join("\n");
}

const ways = [];
for (const way of WAYS) {
  if (values.only && values.only !== way) continue;
  ways.push(await timed(way));
}
const result = { model, at: new Date().toISOString(), app: values.app, ways };
process.stdout.write(`Answered by ${model}.${values.standin ? " These times are the wiring's, not a model's." : ""}\n\n${ways.map(table).join("\n\n")}\n`);
if (values.out) writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`);
