// Tries a model as the judge of how big a change an ask will need, on changes from saved sessions.
// THIS ASKS A REAL MODEL, which costs money: run it only on Jason's say.
//
//   ANTHROPIC_API_KEY=… node spikes/route/judge.mjs SESSIONS_FOLDER [--n 200] [--model claude-haiku-5-5] [--out FILE]
//
// A sample of changes is drawn, the same each time, with as many small as middle ones and every kind of large
// one it can get. Each is put to the judge twice: once with the words alone, and once with the words and the
// change before them (what was asked, and the lines that changed). The judge answers small, middle or large,
// and that is set against what the change turned out to be (see sort.mjs for what the sizes mean), beside
// what the rule (pi-mode/route/rule.ts) says of the same words.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { changesIn } from "./sort.mjs";

const SIZES = ["small", "middle", "large"];
const TIER_SIZE = { fast: "small", standard: "middle", deep: "large" };

const ROLE = `A designer is looking at a user interface running in their browser and thinking out loud. Each thought is turned into a change to the interface's code. You are told a thought. Say how big the change to the code will be.

small: a tweak to one thing that is already there. A value, a colour, a size, a spacing, a word, showing or hiding one thing. A line or two of code.
middle: more than a tweak. A new element or a few, several things changed at once, something rearranged, options shown side by side, a new behaviour.
large: a new section, page or component, or much of the screen reworked.

A thought is often a few words that only make sense beside what was just done: when you are shown the change before it, read the thought as carrying on from that. A thought that asks for nothing to be seen is small.

Answer with one word: small, middle or large.`;

/** What the judge is asked about a change. `seen` adds the change before it. */
export function question(change, seen) {
  const parts = [];
  if (seen && change.before) parts.push(`The thought before this one:\n${change.before.asked.slice(-600) || "(nothing)"}\n\nWhat changed in the code for it:\n${change.before.diff || "(nothing)"}`);
  if (seen && !change.before) parts.push("This is the first thought. The screen is empty.");
  parts.push(`The thought:\n${change.asked.slice(-1500) || "(nothing)"}`);
  return parts.join("\n\n");
}

/** A sample of the changes, the same each time: as many small as middle, and the large ones up to a fifth. */
export function sample(changes, n, seed = 7) {
  let state = seed;
  const random = () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648);
  const shuffled = (list) => list.map((item) => [random(), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
  const of = (size) => shuffled(changes.filter((change) => change.size === size && change.asked));
  const large = of("large").slice(0, Math.floor(n / 5));
  const each = Math.floor((n - large.length) / 2);
  return [...of("small").slice(0, each), ...of("middle").slice(0, each), ...large];
}

async function ask(model, key, text) {
  const started = performance.now();
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
    // No thinking: a judge has to be quick, and a model that thinks first spends its few tokens on that.
    body: JSON.stringify({ model, max_tokens: 8, thinking: { type: "disabled" }, system: ROLE, messages: [{ role: "user", content: text }] }),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`${response.status} ${JSON.stringify(body).slice(0, 300)}`);
  const said = (body.content ?? []).map((part) => part.text ?? "").join("").toLowerCase();
  // An answer that names no size is counted as middle, the safe side of small, and is told apart by `said`.
  return { size: SIZES.find((size) => said.includes(size)) ?? "middle", said, ms: performance.now() - started, in: body.usage?.input_tokens ?? 0, out: body.usage?.output_tokens ?? 0 };
}

/** How a judge did: of what it called each size, what it turned out to be. */
export function score(rows, pick) {
  const table = Object.fromEntries(SIZES.map((was) => [was, Object.fromEntries(SIZES.map((said) => [said, 0]))]));
  for (const row of rows) table[row.size][pick(row)] += 1;
  const called = (said) => SIZES.reduce((sum, was) => sum + table[was][said], 0);
  const were = (was) => SIZES.reduce((sum, said) => sum + table[was][said], 0);
  const share = (part, whole) => (whole ? Math.round((100 * part) / whole) : 0);
  return {
    table,
    right: share(SIZES.reduce((sum, size) => sum + table[size][size], 0), rows.length),
    smallFound: share(table.small.small, were("small")),
    calledSmallWasSmall: share(table.small.small, called("small")),
    largeCalledSmall: share(table.large.small, were("large")),
    largeFound: share(table.large.large, were("large")),
  };
}

if (process.argv[1]?.endsWith("judge.mjs")) {
  const args = process.argv.slice(2);
  const option = (name, otherwise) => (args.includes(name) ? args[args.indexOf(name) + 1] : otherwise);
  const model = option("--model", "claude-haiku-5-5");
  const n = Number(option("--n", 200));
  const folder = args.find((arg, i) => !arg.startsWith("--") && !args[i - 1]?.startsWith("--"));
  const paths = statSync(folder).isDirectory() ? readdirSync(folder).filter((name) => name.endsWith(".jsonl")).sort().map((name) => join(folder, name)) : [folder];
  const chosen = sample(paths.flatMap((path) => changesIn(readFileSync(path, "utf8"))), n, Number(option("--seed", 7)));
  // --dump FILE writes the sample and asks nothing: what another judge (see jev.ts) is then put to.
  if (option("--dump", null)) {
    writeFileSync(option("--dump"), JSON.stringify(chosen.map((change) => ({ asked: change.asked.slice(-1500), size: change.size, rule: TIER_SIZE[change.tier], before: change.before ? { asked: change.before.asked.slice(-600), change: change.before.diff, around: change.before.around } : undefined }))));
    process.exit(0);
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error("ANTHROPIC_API_KEY is not set.");
  const rows = [];
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < chosen.length) {
      const change = chosen[next++];
      const words = await ask(model, key, question(change, false));
      const seen = await ask(model, key, question(change, true));
      rows.push({ asked: change.asked.slice(0, 200), size: change.size, lines: change.lines, tokens: change.tokens, rule: TIER_SIZE[change.tier], words, seen });
    }
  }));
  const calls = rows.flatMap((row) => [row.words, row.seen]);
  const times = calls.map((call) => call.ms).sort((a, b) => a - b);
  const result = {
    model,
    changes: rows.length,
    of: Object.fromEntries(SIZES.map((size) => [size, rows.filter((row) => row.size === size).length])),
    rule: score(rows, (row) => row.rule),
    wordsAlone: score(rows, (row) => row.words.size),
    wordsAndLastChange: score(rows, (row) => row.seen.size),
    ms: { middle: Math.round(times[Math.floor(times.length / 2)]), slow: Math.round(times[Math.floor(times.length * 0.9)]) },
    unanswered: calls.filter((call) => !SIZES.some((size) => call.said.includes(size))).length,
    tokens: { in: calls.reduce((sum, call) => sum + call.in, 0), out: calls.reduce((sum, call) => sum + call.out, 0) },
  };
  const out = option("--out", null);
  if (out) writeFileSync(out, JSON.stringify({ ...result, rows }, null, 1));
  console.log(JSON.stringify(result, null, 1));
}
