// One timed run: latency, turns and struggle, from pi's record. Counts five minutes from the first words heard.
const fs = require("fs");
const lines = fs.readFileSync(process.argv[2], "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const quiet = process.argv.includes("--quiet");
const heard = lines.filter((l) => l.type === "custom" && l.customType === "voice-heard").map((l) => l.data);
const t0 = heard[0].arrived, cut = t0 + 5 * 60 * 1000 + 3000;
const msgs = lines.filter((l) => l.type === "message" && Date.parse(l.timestamp) >= t0 - 2000);
const t = (m) => Date.parse(m.timestamp);
const parts = (m) => (typeof m.message.content === "string" ? [{ type: "text", text: m.message.content }] : m.message.content || []);
const text = (m) => parts(m).filter((p) => p.type === "text").map((p) => p.text).join(" ").replace(/​/g, "").trim();
const raw = (m) => parts(m).filter((p) => p.type === "text").map((p) => p.text).join("\n");
const calls = (m) => parts(m).filter((p) => p.type === "toolCall");
const srt = (a) => a.filter(Number.isFinite).sort((x, y) => x - y);
const med = (a) => { const s = srt(a); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const p90 = (a) => { const s = srt(a); return s.length ? s[Math.min(s.length - 1, Math.floor(0.9 * s.length))] : NaN; };
const f = (n) => (Number.isFinite(n) ? n.toFixed(1) : "-");
// each message the model got, the pieces of speech in it, and how its run ended
let hi = 0; const turns = [];
for (let i = 0; i < msgs.length; i++) {
  if (msgs[i].message.role !== "user") continue;
  const want = raw(msgs[i]).split("\n").map((x) => x.trim()).filter(Boolean); const pieces = [];
  for (const w of want) { const k = heard.findIndex((h, n) => n >= hi && h.text.trim() === w); if (k >= 0) { pieces.push(heard[k]); hi = k + 1; } }
  let edits = 0, names = [], said = "", failed = 0, modelTime = 0, nCalls = 0, done = null, files = new Set(), thrown = 0;
  for (let j = i + 1; j < msgs.length && msgs[j].message.role !== "user"; j++) {
    const m = msgs[j].message;
    if (m.role === "assistant" && m.stopReason === "aborted") { thrown += (m.durationMs || 0) / 1000; continue; }
    if (m.role === "assistant") { nCalls++; modelTime += (m.durationMs || 0) / 1000; for (const c of calls(msgs[j])) { names.push(c.name); if (c.name === "edit" || c.name === "write") { edits++; files.add(c.arguments?.path); } } if (text(msgs[j])) said = text(msgs[j]); }
    if (m.role === "toolResult" && m.isError) failed++;
    if (!done && m.role === "toolResult" && (m.toolName === "edit" || m.toolName === "write") && !m.isError) done = msgs[j];
  }
  const last = pieces.length ? pieces.at(-1) : null;
  turns.push({ first: pieces[0] || null, thrown, at: t(msgs[i]), you: raw(msgs[i]).replace(/\n/g, " / "), pieces: pieces.length, names, edits, said, failed, nCalls, modelTime,
    whole: done && last?.last ? (t(done) - last.last) / 1000 : NaN, took: done ? (t(done) - t(msgs[i])) / 1000 : NaN,
    waited: last ? (t(msgs[i]) - last.arrived) / 1000 : NaN, changed: !!done, inTime: t(msgs[i]) <= cut });
}
// A reply that was stopped because more of the thought arrived: the words after it say so.
turns.forEach((r, n) => { r.takenBack = !r.changed && turns[n + 1]?.first?.given === "stopped"; });
// A thought said in pieces: the wait is counted from the last word of its last piece, as for any other.
const all = turns.filter((r) => r.inTime), inT = all.filter((r) => !r.takenBack), ch = inT.filter((r) => r.changed);
const model = [...new Set(msgs.filter((m) => m.message.role === "assistant").map((m) => m.message.model))].join(",");
const asst = msgs.filter((m) => m.message.role === "assistant" && t(m) <= cut + 20000);
const editCalls = asst.filter((m) => calls(m).some((c) => c.name === "edit" || c.name === "write"));
const out = {
  model, minutes: ((Math.min(cut, heard.at(-1).arrived) - t0) / 60000).toFixed(1),
  piecesHeard: heard.filter((h) => h.arrived <= cut).length, messages: inT.length, changes: ch.length,
  wholeMedian: f(med(ch.map((r) => r.whole))), wholeSlow: f(p90(ch.map((r) => r.whole))),
  tookMedian: f(med(ch.map((r) => r.took))), tookSlow: f(p90(ch.map((r) => r.took))),
  editCallMedian: f(med(editCalls.map((m) => m.message.durationMs / 1000))), editTokens: med(editCalls.map((m) => m.message.usage.output)), thinkingTokens: med(editCalls.map((m) => m.message.usage.reasoning || 0)),
  // The whole session's cost, as the provider would bill it, not only the five minutes.
  cost: lines.filter((l) => l.type === "message").reduce((a, l) => a + (l.message.usage?.cost?.total || 0), 0).toFixed(2),
  modelCalls: asst.length, looks: asst.filter((m) => calls(m).some((c) => ["read", "grep", "find"].includes(c.name))).length,
  repliesInWords: inT.filter((r) => !r.changed && r.said).length, silent: inT.filter((r) => !r.changed && !r.said && !r.names.includes("undo")).length,
  undoTool: inT.filter((r) => r.names.includes("undo")).length, undoThenRedo: inT.filter((r) => r.names.includes("undo") && r.names.includes("redo")).length,
  failedEdits: inT.reduce((a, r) => a + r.failed, 0), multiEdit: ch.filter((r) => r.edits > 1).length,
  waitedBehindRun: inT.filter((r) => r.waited > 0.15).length, waitedMedian: f(med(inT.filter((r) => r.waited > 0.15).map((r) => r.waited))), waitedMost: f(Math.max(0, ...inT.filter((r) => r.waited > 0.15).map((r) => r.waited))),
  mergedMessages: inT.filter((r) => r.pieces > 1).length,
  takenBack: all.filter((r) => r.takenBack).length, thrownAwaySeconds: f(all.reduce((a, r) => a + r.thrown, 0)),
  changesAfterTakeBack: ch.filter((r) => r.first?.given === "stopped").length,
};
console.log(JSON.stringify(out, null, 1));
if (!quiet) for (const r of turns) console.log(`${new Date(r.at).toISOString().slice(14, 19)} ${r.inTime ? " " : "x"} ${(r.takenBack ? "taken back" : r.changed ? "CHANGED " + f(r.whole) + "s" : r.names.length ? "[" + r.names.join(",") + "]" : r.said ? "words" : "silent").padEnd(14)} ${r.you.slice(0, 150)}${r.said ? "   => " + r.said.slice(0, 110) : ""}`);
