// Turns a saved run of the test rig (../rig) into a recording for the test here: every edit and write the
// model made, the files as they stood before each, and when each piece of its typing reached pi. It asks
// no model: everything is read from what the run saved.
//
//   node spikes/stream/record.mjs <the rig's output folder> <name> "<what the run was, in a line>"
//
// It reads the folder's results.json (the rig's events, with their times) and pi's own record of the
// session (session.jsonl, or the one file in session/), and writes recorded/<name>.json:
//
//   about   what the run was
//   model   the model that typed the calls
//   steps   one for each edit or write, in order:
//     name    the run it was made in (r07), with a letter when a run made more than one (r07b)
//     set     files that are not as the steps before left them: path -> text, or null for no such file.
//             The first step that touches a file says here how the file began. So does a step after an undo.
//     path    the file the call is to, from the app's folder
//     call    the tool call: its name and its arguments
//     gaps    the time between each update of the call's typing and the next, in ms
//     failed  true when the tool could not make the call: the file was left as it was
//     after   a short mark (made.mjs) of the file as the tool left it
//
// A step is kept only when the call can be made again from the record (made.mjs) and gives what the mode
// itself recorded the run left. Whatever is left out is said when this runs.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { made, mark } from "./made.mjs";

const [folder, name, about] = process.argv.slice(2);
if (!folder || !name || !about) {
  console.error('use: node spikes/stream/record.mjs <the rig\'s output folder> <name> "<what the run was>"');
  process.exit(2);
}
const sessions = existsSync(join(folder, "session.jsonl")) ? [join(folder, "session.jsonl")] : readdirSync(join(folder, "session")).filter((file) => file.endsWith(".jsonl")).map((file) => join(folder, "session", file));
if (sessions.length !== 1) {
  console.error(`${sessions.length} session files in ${folder}: one is wanted`);
  process.exit(2);
}
const rows = readFileSync(sessions[0], "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
const rig = JSON.parse(readFileSync(join(folder, "results.json"), "utf8"));

// Paths are kept from the folder pi was started in, which is the app's.
const cwd = rows.find((row) => row.type === "session")?.cwd ?? process.cwd();
const short = (path) => relative(cwd, resolve(cwd, path));
const WRITES = new Set(["edit", "write"]);

/** The rig's events, cut into runs: one for each thing said. */
const heard = [];
for (const event of rig.events) {
  if (event.kind === "heard") heard.push({ events: [] });
  else if (heard.length) heard.at(-1).events.push(event);
}
/** pi's record, cut the same way: the tool calls of each run in order, and what the mode says the run changed. */
const told = [];
for (const row of rows) {
  if (row.type === "custom" && row.customType === "voice-heard") told.push({ calls: [], changes: [] });
  const run = told.at(-1);
  if (!run) continue;
  if (row.type === "message" && row.message.role === "assistant") for (const part of row.message.content ?? []) if (part.type === "toolCall") run.calls.push(part);
  if (row.type === "custom" && row.customType === "talkman-history" && row.data.kind === "step") run.changes = row.data.step.changes;
}
if (heard.length !== told.length) {
  console.error(`the rig heard ${heard.length} things and pi's record has ${told.length}: they are not of the same run`);
  process.exit(2);
}

const steps = [];
const notes = [];
/** Every file a step has touched, as it truly stood, and as the steps kept so far leave it. */
const truly = new Map();
const kept = new Map();

for (const [k, { calls, changes }] of told.entries()) {
  const { events } = heard[k];
  const run = `r${String(k + 1).padStart(2, "0")}`;
  // The mode's own record says how each file stood before the run: it also knows of an undo.
  for (const change of changes) truly.set(short(change.path), change.before);
  // The n-th tool call of a run is the n-th to begin being typed and the n-th to end.
  const typings = events.flatMap((event, i) => (event.kind === "tool-typing" ? [i] : []));
  const ends = events.flatMap((event, i) => (event.kind === "tool-end" ? [i] : []));
  const mine = [];
  if (typings.length !== calls.length || ends.length !== calls.length) {
    if (calls.some((call) => WRITES.has(call.name))) notes.push(`${run}: ${calls.length} tool calls, but ${typings.length} began and ${ends.length} ended in the rig's record: left out`);
  } else {
    for (const [c, call] of calls.entries()) {
      if (!WRITES.has(call.name)) continue;
      const path = short(call.arguments.path);
      const failed = Boolean(events[ends[c]].failed);
      // Its updates run from when its typing began to the end of the reply, or to the next call's typing.
      let until = events.findIndex((event, i) => i > typings[c] && (event.kind === "reply" || event.kind === "tool-typing"));
      if (until < 0) until = ends[c];
      const times = events.slice(typings[c], until).filter((event) => event.kind === "model-output").map((event) => event.at);
      const before = truly.has(path) ? truly.get(path) : null;
      const again = { name: call.name, arguments: { ...call.arguments, path } };
      let after = before;
      if (!failed) {
        try {
          after = made(again, before);
        } catch (error) {
          notes.push(`${run}: the ${call.name} could not be made again from the record (${error.message}): left out`);
          continue;
        }
      }
      // Every file as it stood when the call was made: the others too, since the page is drawn from all of them.
      const stood = new Map(truly).set(path, before);
      truly.set(path, after);
      if (times.length < 2) {
        notes.push(`${run}: the ${call.name} has no record of its typing: left out`);
        continue;
      }
      mine.push({ name: run + (mine.length ? String.fromCharCode(97 + mine.length) : ""), path, stood, after, call: again, failed, gaps: times.slice(1).map((at, i) => at - times[i]) });
    }
  }
  // A step is kept only when the calls made again give what the mode recorded: the record is what the tool left.
  const wrong = new Set();
  for (const change of changes) {
    const path = short(change.path);
    if (truly.get(path) !== change.after) wrong.add(path);
    truly.set(path, change.after);
  }
  for (const step of mine) {
    if (wrong.has(step.path)) {
      notes.push(`${step.name}: ${step.path} made again from the calls is not what the mode recorded: left out`);
      continue;
    }
    // Whatever is not as the kept steps left it is said, so that the test starts each step from the truth.
    const set = {};
    for (const [path, text] of step.stood) {
      if (kept.has(path) && kept.get(path) === text) continue;
      set[path] = text;
      kept.set(path, text);
    }
    kept.set(step.path, step.after);
    steps.push({ name: step.name, ...(Object.keys(set).length ? { set } : {}), path: step.path, call: step.call, gaps: step.gaps, ...(step.failed ? { failed: true } : {}), after: mark(step.after) });
  }
}

const out = join(dirname(fileURLToPath(import.meta.url)), "recorded", `${name}.json`);
mkdirSync(dirname(out), { recursive: true });
const head = JSON.stringify({ about, model: rig.summary?.model ?? null });
writeFileSync(out, `${head.slice(0, -1)},"steps":[\n${steps.map((step) => JSON.stringify(step)).join(",\n")}\n]}\n`);

// Read back and made again from the start, as the test will: every mark must come out the same.
const files = new Map();
for (const step of JSON.parse(readFileSync(out, "utf8")).steps) {
  for (const [path, text] of Object.entries(step.set ?? {})) files.set(path, text);
  const before = files.get(step.path) ?? null;
  const after = step.failed ? before : made(step.call, before);
  if (mark(after) !== step.after) throw new Error(`${step.name} read back does not give the file the tool left`);
  files.set(step.path, after);
}
console.log(`${relative(process.cwd(), out)}: ${steps.length} steps (${steps.filter((step) => step.call.name === "write").length} writes, ${steps.filter((step) => step.failed).length} that failed), ${steps.reduce((sum, step) => sum + step.gaps.length + 1, 0)} updates`);
for (const note of notes) console.log(`  left out or of note: ${note}`);
