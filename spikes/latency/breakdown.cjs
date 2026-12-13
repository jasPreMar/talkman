// Where the time went in a session, stage by stage, from pi's own record of it.
//
//   node spikes/latency/breakdown.cjs <session file> [--json] [--all]
//
// A change is one thing said that ended in a file being edited. Its wait is cut into stages, in order:
//
//   hearing   the microphone went quiet -> the browser settled on the words     (voice sessions only)
//   posting   settled -> the words reached pi
//   queued    reached pi -> given to the model as a message (waiting behind a run under way)
//   starting  message -> the first request to the model was sent
//   looking   every request before the one that made the edit (reads, failed edits), with their tools
//   first     the editing request was sent -> the model's first output        (needs timing.ts)
//   leading   first output -> the tool call began (reasoning, words)          (needs timing.ts)
//   writing   the tool call began -> the reply was over                       (needs timing.ts)
//   model     the whole editing request, when timing.ts was not loaded
//   tool      the edit tool ran: the file was written
//
// What follows the write (the dev server's reload and the paint) is not in pi's record: reload.mjs times it.
// Rough, like the other measuring scripts, and for reading the numbers, not for building on.
const fs = require("fs");

const file = process.argv[2];
if (!file) {
  console.error("usage: node breakdown.cjs <session file> [--json] [--all]");
  process.exit(1);
}
const asJson = process.argv.includes("--json");
const showAll = process.argv.includes("--all");
const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);

const heard = lines.filter((l) => l.type === "custom" && l.customType === "voice-heard").map((l) => l.data);
const timed = lines.filter((l) => l.type === "custom" && l.customType === "run-timing").flatMap((l) => l.data.asks || []);
const msgs = lines.filter((l) => l.type === "message" && l.message && l.message.role !== "system");
const at = (m) => Date.parse(m.timestamp);
const parts = (m) => (typeof m.message.content === "string" ? [{ type: "text", text: m.message.content }] : m.message.content || []);
const textOf = (m) => parts(m).filter((p) => p.type === "text").map((p) => p.text).join("\n");
const callsOf = (m) => parts(m).filter((p) => p.type === "toolCall");
const WRITES = new Set(["edit", "write"]);

const sorted = (a) => a.filter(Number.isFinite).sort((x, y) => x - y);
const pick = (a, q) => { const s = sorted(a); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN; };
const med = (a) => pick(a, 0.5);
const p90 = (a) => pick(a, 0.9);
const mean = (a) => { const s = sorted(a); return s.length ? s.reduce((x, y) => x + y, 0) / s.length : NaN; };
const sec = (ms) => (Number.isFinite(ms) ? (ms / 1000).toFixed(2) : "-");

/** The timing kept for the request that began at this moment, if timing.ts was loaded. */
const timingOf = (start) => {
  let best = null;
  for (const ask of timed) if (Math.abs(ask.sent - start) < 400 && (!best || Math.abs(ask.sent - start) < Math.abs(best.sent - start))) best = ask;
  return best;
};

let hi = 0;
const turns = [];
for (let i = 0; i < msgs.length; i++) {
  if (msgs[i].message.role !== "user") continue;
  const want = textOf(msgs[i]).split("\n").map((x) => x.trim()).filter(Boolean);
  const pieces = [];
  for (const w of want) {
    const k = heard.findIndex((h, n) => n >= hi && String(h.text).trim() === w);
    if (k >= 0) { pieces.push(heard[k]); hi = k + 1; }
  }
  const last = pieces.length ? pieces[pieces.length - 1] : null;
  const turn = { said: textOf(msgs[i]).replace(/\n/g, " / "), userAt: at(msgs[i]), voice: !!last, asks: [], changed: false, aborted: 0, abortedMs: 0, words: "" };
  if (last) {
    // "quiet" is when the microphone last heard something loud; it can be stale or missing, so it is only
    // trusted when it falls between the first words and the settling.
    const quiet = last.quiet && last.quiet <= last.settled && last.quiet >= (last.spoke || 0) - 500 ? last.quiet : 0;
    turn.spokeEnd = quiet || last.last || last.settled || last.arrived;
    turn.hearing = (last.settled || last.arrived) - turn.spokeEnd;
    turn.hearingFromLastWord = last.last ? (last.settled || last.arrived) - last.last : NaN;
    turn.posting = last.settled ? last.arrived - last.settled : 0;
    turn.queued = Math.max(0, turn.userAt - last.arrived);
    turn.given = last.given;
    turn.stalled = !!last.stalled;
  }
  for (let j = i + 1; j < msgs.length && msgs[j].message.role !== "user"; j++) {
    const m = msgs[j].message;
    if (m.role === "assistant") {
      if (m.stopReason === "aborted") { turn.aborted++; turn.abortedMs += m.durationMs || 0; continue; }
      const calls = callsOf(msgs[j]);
      const ask = { start: m.timestamp, ms: m.durationMs, out: m.usage?.output, reasoning: m.usage?.reasoning || 0, input: m.usage?.input, cacheRead: m.usage?.cacheRead, cacheWrite: m.usage?.cacheWrite,
        names: calls.map((c) => c.name), chars: calls.filter((c) => WRITES.has(c.name)).reduce((a, c) => a + JSON.stringify(c.arguments || {}).length, 0), tools: [], model: m.model, t: timingOf(m.timestamp) };
      if (textOf(msgs[j]).trim()) turn.words = textOf(msgs[j]).trim();
      turn.asks.push(ask);
    }
    if (m.role === "toolResult" && turn.asks.length) {
      const ask = turn.asks[turn.asks.length - 1];
      ask.tools.push({ name: m.toolName, ms: m.durationMs, error: m.isError, at: at(msgs[j]) });
      if (!turn.changed && WRITES.has(m.toolName) && !m.isError) {
        turn.changed = true;
        turn.doneAt = at(msgs[j]);
        turn.editAsk = turn.asks.length - 1;
      }
    }
  }
  turns.push(turn);
}

// The stages of each change.
for (const turn of turns.filter((t) => t.changed)) {
  const edit = turn.asks[turn.editAsk];
  const first = turn.asks[0];
  turn.starting = first.start - turn.userAt;
  // Everything from the first request to the sending of the one that made the edit.
  turn.looking = edit.start - first.start;
  turn.lookAsks = turn.editAsk;
  const t = edit.t;
  if (t && t.end) {
    const firstOut = Math.min(...[t.thinking, t.text, t.call, t.stream].filter(Number.isFinite));
    turn.first = firstOut - t.sent;
    turn.leading = (t.call ?? t.end) - firstOut;
    turn.writing = t.end - (t.call ?? t.end);
    turn.model = t.end - t.sent;
  } else {
    turn.model = edit.ms;
  }
  const wrote = edit.tools.filter((tool) => WRITES.has(tool.name));
  turn.tool = wrote.reduce((a, tool) => a + (tool.ms || 0), 0);
  turn.out = edit.out;
  turn.reasoning = edit.reasoning;
  turn.chars = edit.chars;
  turn.fromMessage = turn.doneAt - turn.userAt;
  turn.whole = turn.voice ? turn.doneAt - turn.spokeEnd : turn.fromMessage;
  // What the stages above do not account for: pi's own work between them.
  turn.other = turn.fromMessage - turn.starting - turn.looking - (turn.model || 0) - turn.tool;
  turn.rate = turn.writing > 200 && edit.out ? (edit.out - (edit.reasoning || 0)) / (turn.writing / 1000) : edit.ms > 500 && edit.out ? edit.out / (edit.ms / 1000) : NaN;
}

const changes = turns.filter((t) => t.changed);
const hasTiming = changes.some((t) => Number.isFinite(t.first));
const voice = changes.some((t) => t.voice);
const stages = [
  ...(voice ? [["hearing", "mic quiet -> words settled"], ["posting", "settled -> reached pi"], ["queued", "waited behind a run"]] : []),
  ["starting", "message -> first request sent"],
  ["looking", "requests before the edit"],
  ...(hasTiming ? [["first", "sent -> model's first output"], ["leading", "first output -> tool call begins"], ["writing", "writing the edit"]] : [["model", "the editing request, whole"]]),
  ["tool", "edit tool ran"],
  ["other", "pi between stages"],
  ["whole", voice ? "mic quiet -> file written" : "message -> file written"],
];
const total = mean(changes.map((t) => t.whole));
const table = stages.map(([key, what]) => {
  const values = changes.map((t) => t[key]).filter(Number.isFinite);
  return { stage: key, what, n: values.length, median: med(values), p90: p90(values), mean: mean(values), max: Math.max(...values, 0), share: key === "whole" ? 1 : values.reduce((a, b) => a + b, 0) / changes.length / total };
});

const others = turns.filter((t) => !t.changed);
const summary = {
  file: file.split("/").pop(),
  model: [...new Set(turns.flatMap((t) => t.asks.map((a) => a.model)))].filter(Boolean).join(","),
  timing: hasTiming,
  messages: turns.length,
  changes: changes.length,
  noChange: { takenBackOrStopped: others.filter((t) => t.aborted && !t.asks.length).length, wordsOnly: others.filter((t) => t.asks.length && t.words && !t.asks.some((a) => a.names.length)).length, toolsButNoEdit: others.filter((t) => t.asks.some((a) => a.names.length)).length, silentReply: others.filter((t) => t.asks.length && !t.words && !t.asks.some((a) => a.names.length)).length },
  thrownAwaySeconds: sec(turns.reduce((a, t) => a + t.abortedMs, 0)),
  changesWithLooking: changes.filter((t) => t.lookAsks > 0).length,
  failedEdits: turns.reduce((a, t) => a + t.asks.reduce((b, ask) => b + ask.tools.filter((tool) => WRITES.has(tool.name) && tool.error).length, 0), 0),
  outputTokensMedian: med(changes.map((t) => t.out)),
  outputTokensP90: p90(changes.map((t) => t.out)),
  reasoningTokensMedian: med(changes.map((t) => t.reasoning)),
  editCharsMedian: med(changes.map((t) => t.chars)),
  tokensPerSecondMedian: Number(med(changes.map((t) => t.rate)).toFixed(0)),
  inputTokensMedian: med(changes.map((t) => (t.asks[t.editAsk].input || 0) + (t.asks[t.editAsk].cacheRead || 0) + (t.asks[t.editAsk].cacheWrite || 0))),
  cacheMisses: changes.filter((t) => !(t.asks[t.editAsk].cacheRead > 0)).length,
  stalledHearing: turns.filter((t) => t.stalled).length,
  hearingFromLastWordMedian: sec(med(changes.map((t) => t.hearingFromLastWord))),
};

// How much of a change's wait is explained by how much the model wrote: wait = a + b * tokens.
const xy = changes.filter((t) => Number.isFinite(t.out) && Number.isFinite(t.model)).map((t) => [t.out, t.model]);
if (xy.length > 3) {
  const mx = mean(xy.map((p) => p[0])), my = mean(xy.map((p) => p[1]));
  const sxy = xy.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0), sxx = xy.reduce((a, p) => a + (p[0] - mx) ** 2, 0), syy = xy.reduce((a, p) => a + (p[1] - my) ** 2, 0);
  const slope = sxy / sxx;
  summary.modelTimeFit = { fixedSeconds: sec(my - slope * mx), msPerOutputToken: Number(slope.toFixed(1)), r2: Number(((sxy * sxy) / (sxx * syy)).toFixed(2)) };
}

if (asJson) {
  console.log(JSON.stringify({ summary, table, changes: changes.map(({ asks, ...rest }) => ({ ...rest, names: asks.map((a) => a.names) })), others: others.map((t) => ({ said: t.said, aborted: t.aborted, words: t.words.slice(0, 200), names: t.asks.map((a) => a.names) })) }, null, 1));
  process.exit(0);
}

console.log(JSON.stringify(summary, null, 1));
console.log("\nseconds, over the " + changes.length + " changes");
console.log("stage      median    p90   mean    max  share  what");
for (const row of table) console.log(`${row.stage.padEnd(9)} ${sec(row.median).padStart(7)} ${sec(row.p90).padStart(6)} ${sec(row.mean).padStart(6)} ${sec(row.max).padStart(6)} ${(Number.isFinite(row.share) ? Math.round(row.share * 100) + "%" : "-").padStart(6)}  ${row.what}`);

const line = (t) => `${sec(t.whole).padStart(6)}s  ${stages.filter(([k]) => k !== "whole").map(([k]) => `${k} ${sec(t[k])}`).join(" | ")} | ${t.out ?? "-"} tok${t.reasoning ? ` (${t.reasoning} reasoning)` : ""}, ${t.chars} chars${t.lookAsks ? `, ${t.lookAsks} request(s) first: ${t.asks.slice(0, t.editAsk).map((a) => a.names.join("+") || "words").join(", ")}` : ""}\n         "${t.said.slice(0, 140)}"`;
const slow = [...changes].sort((a, b) => b.whole - a.whole);
console.log(`\n${showAll ? "every change, slowest first" : "the five slowest changes"}`);
for (const t of showAll ? slow : slow.slice(0, 5)) console.log(line(t));
console.log("\nsaid, with no change to a file");
for (const t of others) console.log(`  ${t.aborted && !t.asks.length ? "stopped  " : t.asks.some((a) => a.names.length) ? "[" + t.asks.flatMap((a) => a.names).join(",") + "]" : t.words ? "words    " : "silent   "} "${t.said.slice(0, 110)}"${t.words ? "  => " + t.words.slice(0, 90) : ""}`);
