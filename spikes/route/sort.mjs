// Sorts the changes in pi's saved sessions by how big they were, by rules alone: nothing is asked of a model.
//
// It answers two things about sending each ask to the right size of model (pi-mode/route):
//   how many past changes were small enough that a small, fast model is the natural one for them, and
//   how often the rule (pi-mode/route/rule.ts), reading only the words, would have sent each kind where.
//
//   node spikes/route/sort.mjs SESSIONS_FOLDER_OR_FILE... [--json] [--list]
//
// A change is one step of Talkman's history: everything from the words that led to it up to the files changing.
// What it is sized by is what the files and pi's record show: lines that changed, files touched, tokens the
// model wrote, whether it looked through files first, and whether it wrote a file out whole.
//   small   one file, at most 12 lines changed, at most 400 tokens written, no looking first, nothing written whole
//   large   over 80 lines changed, or 3 files or more, or over 2,000 tokens written
//   middle  the rest
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { decide } from "../../pi-mode/route/rule.ts";

const LOOKS = new Set(["read", "find", "grep", "ls", "bash"]);

/** How many lines were taken away plus how many were put in, between two texts. */
export function linesChanged(before, after) {
  const count = new Map();
  for (const line of (before ?? "").split("\n")) count.set(line, (count.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of (after ?? "").split("\n")) {
    const left = count.get(line) ?? 0;
    if (left > 0) count.set(line, left - 1);
    else added += 1;
  }
  let removed = 0;
  for (const left of count.values()) removed += left;
  return added + removed;
}

/** The lines a change took away (-) and put in (+), cut short: enough to see what kind of change it was. */
export function diffOf(changes, most = 24, wide = 140) {
  const lines = [];
  for (const file of changes) {
    const before = (file.before ?? "").split("\n");
    const after = (file.after ?? "").split("\n");
    const was = new Map();
    for (const line of before) was.set(line, (was.get(line) ?? 0) + 1);
    const is = new Map();
    for (const line of after) is.set(line, (is.get(line) ?? 0) + 1);
    for (const line of before) if ((is.get(line) ?? 0) > 0) is.set(line, is.get(line) - 1); else lines.push(`- ${line.trim().slice(0, wide)}`);
    for (const line of after) if ((was.get(line) ?? 0) > 0) was.set(line, was.get(line) - 1); else lines.push(`+ ${line.trim().slice(0, wide)}`);
  }
  const kept = lines.filter((line) => line.length > 2);
  return kept.length > most ? [...kept.slice(0, most), `… and ${kept.length - most} more lines`].join("\n") : kept.join("\n");
}

/** The part of the most-changed file around where it changed, as it stood after the change: what is being worked on. */
export function aroundOf(changes, above = 40, below = 80, most = 6000) {
  let chosen = null;
  for (const file of changes) {
    if (file.after === null || file.after === undefined) continue;
    const lines = linesChanged(file.before, file.after);
    if (!chosen || lines > chosen.lines) chosen = { file, lines };
  }
  if (!chosen) return "";
  const before = (chosen.file.before ?? "").split("\n");
  const after = chosen.file.after.split("\n");
  let at = 0;
  while (at < after.length && at < before.length && after[at] === before[at]) at += 1;
  if (chosen.file.before === null) at = 0;
  return after.slice(Math.max(0, at - above), at + below).join("\n").slice(0, most);
}

export function sizeOf(change) {
  if (change.lines > 80 || change.files >= 3 || change.tokens > 2000) return "large";
  if (change.files <= 1 && change.lines <= 12 && change.tokens <= 400 && change.looks === 0 && !change.whole) return "small";
  return "middle";
}

const textOf = (content) => (typeof content === "string" ? content : (content ?? []).map((part) => (part.type === "text" ? part.text : "")).join("\n"));

/** The changes in one session file. */
export function changesIn(text) {
  const changes = [];
  const fresh = () => ({ asked: [], tokens: 0, ms: 0, requests: 0, stopped: 0, looks: 0, edits: 0, writes: 0, thought: false, model: "" });
  let run = fresh();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    const message = entry.message;
    if (entry.type === "message" && message?.role === "user") run.asked.push(textOf(message.content));
    if (entry.type === "message" && message?.role === "assistant") {
      run.requests += 1;
      if (message.stopReason === "aborted") run.stopped += 1;
      run.tokens += message.usage?.output ?? 0;
      run.ms += message.durationMs ?? 0;
      run.model = message.model ?? run.model;
      for (const part of message.content ?? []) {
        if (part.type === "thinking") run.thought = true;
        if (part.type !== "toolCall") continue;
        if (LOOKS.has(part.name)) run.looks += 1;
        if (part.name === "edit") run.edits += 1;
        if (part.name === "write") run.writes += 1;
      }
    }
    if (entry.type === "custom" && entry.customType === "talkman-history" && entry.data?.kind === "step") {
      const made = entry.data.step?.changes ?? [];
      const change = {
        asked: run.asked.join(" ").trim(),
        files: made.length,
        lines: made.reduce((sum, file) => sum + linesChanged(file.before, file.after), 0),
        // A file that was there already and was written out again, not edited.
        whole: run.writes > 0 && made.some((file) => file.before !== null),
        tokens: run.tokens,
        seconds: run.ms / 1000,
        requests: run.requests,
        stopped: run.stopped,
        looks: run.looks,
        thought: run.thought,
        model: run.model,
      };
      // What the change before this one was: what a judge could be shown beside the words.
      const last = changes[changes.length - 1];
      changes.push({ ...change, size: sizeOf(change), tier: decide(change.asked).tier, diff: diffOf(made), around: aroundOf(made), before: last ? { asked: last.asked, diff: last.diff, around: last.around } : null });
      run = fresh();
    }
  }
  return changes;
}

const middle = (numbers) => {
  const sorted = [...numbers].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};
const share = (part, whole) => (whole ? `${Math.round((100 * part) / whole)}%` : "0%");

function filesOf(path) {
  if (statSync(path).isDirectory()) return readdirSync(path).filter((name) => name.endsWith(".jsonl")).map((name) => join(path, name));
  return [path];
}

if (import.meta.main ?? process.argv[1]?.endsWith("sort.mjs")) {
  const args = process.argv.slice(2);
  const paths = args.filter((arg) => !arg.startsWith("--")).flatMap(filesOf);
  const changes = paths.flatMap((path) => changesIn(readFileSync(path, "utf8")));
  if (args.includes("--json")) {
    console.log(JSON.stringify(changes));
  } else {
    console.log(`${changes.length} changes in ${paths.length} sessions\n`);
    const sizes = ["small", "middle", "large"];
    const tiers = ["fast", "standard", "deep"];
    console.log("By what the files show:");
    for (const size of sizes) {
      const of = changes.filter((change) => change.size === size);
      const time = of.reduce((sum, change) => sum + change.seconds, 0);
      const all = changes.reduce((sum, change) => sum + change.seconds, 0);
      console.log(`  ${size.padEnd(7)} ${String(of.length).padStart(4)}  ${share(of.length, changes.length).padStart(4)} of changes, ${share(time, all).padStart(4)} of model time   typical: ${middle(of.map((c) => c.lines))} lines, ${middle(of.map((c) => c.tokens))} tokens, ${middle(of.map((c) => c.seconds)).toFixed(1)} s`);
    }
    console.log("\nWhere the rule would send each, reading only the words (rows: what it turned out to be):");
    console.log(`  ${"".padEnd(7)} ${tiers.map((tier) => tier.padStart(9)).join("")}`);
    for (const size of sizes) console.log(`  ${size.padEnd(7)} ${tiers.map((tier) => String(changes.filter((change) => change.size === size && change.tier === tier).length).padStart(9)).join("")}`);
    const small = changes.filter((change) => change.size === "small");
    const fast = changes.filter((change) => change.tier === "fast");
    console.log(`\nOf the small changes, the rule sends ${share(small.filter((c) => c.tier === "fast").length, small.length)} to the fast tier.`);
    console.log(`Of what the rule sends to the fast tier, ${share(fast.filter((c) => c.size === "small").length, fast.length)} were small, ${share(fast.filter((c) => c.size === "middle").length, fast.length)} middle, ${share(fast.filter((c) => c.size === "large").length, fast.length)} large.`);
    console.log(`\nThe model thought before ${share(changes.filter((c) => c.thought).length, changes.length)} of changes, and looked through files before ${share(changes.filter((c) => c.looks).length, changes.length)}.`);
    if (args.includes("--list")) for (const change of changes) console.log(`${change.size.padEnd(7)}${change.tier.padEnd(9)}${String(change.lines).padStart(4)} lines ${String(change.tokens).padStart(5)} tok  ${change.asked.slice(0, 110).replace(/\n/g, " ")}`);
  }
}
