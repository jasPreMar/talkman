// The run's phase: where pi's run is, followed from pi's own events, one for each pi.
import assert from "node:assert/strict";
import { test } from "node:test";
import { next, phaseOf, started } from "../phase.ts";
import { fakePi } from "./fakepi.ts";

const update = (type: string) => ({ type: "message_update", assistantMessageEvent: { type } });
const ended = (role: string) => ({ type: "message_end", message: { role } });

/** pi with one extension that follows the run, and a way to start a run that can be stopped. */
function oneRun() {
  const pi = fakePi();
  const run = phaseOf(pi.extension());
  let aborted = 0;
  const begin = () => pi.fire("agent_start", { type: "agent_start" }, { abort: () => (aborted += 1) });
  return { pi, run, begin, aborted: () => aborted };
}

test("the phases go one way within a run, and only a settle goes back", () => {
  assert.equal(next("idle", "asked"), "asked");
  assert.equal(next("asked", "started"), "thinking");
  assert.equal(next("idle", "started"), "thinking");
  assert.equal(next("thinking", "wrote"), "writing");
  assert.equal(next("thinking", "acted"), "acting");
  assert.equal(next("writing", "acted"), "acting");
  assert.equal(next("acting", "wrote"), "acting");
  assert.equal(next("writing", "asked"), "writing");
  assert.equal(next("acting", "settled"), "idle");
  assert.equal(next("asked", "settled"), "idle");
  assert.equal(started("idle"), false);
  assert.equal(started("asked"), false);
  for (const phase of ["thinking", "writing", "acting"] as const) assert.equal(started(phase), true);
});

test("asked of an idle pi, then started: counted, timed, and it can be stopped", async () => {
  const { run, begin } = oneRun();
  assert.equal(run.phase, "idle");
  assert.equal(run.count, 0);
  run.ask();
  assert.equal(run.phase, "asked");
  assert.equal(run.stop(), false, "a run that has not started has nothing to stop");
  assert.equal(run.stopping, false);
  const before = Date.now();
  await begin();
  assert.equal(run.phase, "thinking");
  assert.equal(run.count, 1);
  assert.ok(run.began >= before && run.began <= Date.now());
});

test("the model begins to write at text or a tool call, not at its thinking; it acts at its reply's end or a tool", async () => {
  const { pi, run, begin } = oneRun();
  await begin();
  await pi.fire("message_update", update("thinking_delta"));
  assert.equal(run.phase, "thinking");
  await pi.fire("message_update", update("text_delta"));
  assert.equal(run.phase, "writing");
  await pi.fire("message_end", ended("user"));
  assert.equal(run.phase, "writing", "a message of the person's is not the model acting");
  await pi.fire("message_end", ended("assistant"));
  assert.equal(run.phase, "acting");
  await pi.fire("message_update", update("toolcall_start"));
  assert.equal(run.phase, "acting");

  await pi.fire("agent_settled");
  await begin();
  await pi.fire("message_update", update("toolcall_delta"));
  assert.equal(run.phase, "writing");
  await pi.fire("agent_settled");
  await begin();
  await pi.fire("tool_execution_start");
  assert.equal(run.phase, "acting");
});

test("a settle goes back to idle and keeps the count; the next run counts on from it", async () => {
  const { pi, run, begin } = oneRun();
  await begin();
  await pi.fire("message_end", ended("assistant"));
  await pi.fire("agent_settled");
  assert.equal(run.phase, "idle");
  assert.equal(run.count, 1);
  assert.equal(run.stop(), false, "nothing is under way to be stopped");
  await pi.fire("agent_settled");
  assert.equal(run.count, 1, "a settle counts no run");
  await begin();
  assert.equal(run.count, 2);
  assert.equal(run.phase, "thinking", "a new run starts again from its beginning");
});

test("a stop asked stops the run under way through what it began with, and holds until it settles", async () => {
  const { pi, run, begin, aborted } = oneRun();
  await begin();
  await pi.fire("message_update", update("text_delta"));
  assert.equal(run.stop(), true);
  assert.equal(aborted(), 1);
  assert.equal(run.stopping, true);
  assert.equal(run.phase, "writing", "where the run had got to is kept while it stops");
  // What the stopped reply still says moves it on, as pi says it.
  await pi.fire("message_end", ended("assistant"));
  assert.equal(run.phase, "acting");
  assert.equal(run.stopping, true);
  await pi.fire("agent_settled");
  assert.equal(run.stopping, false);
  await begin();
  assert.equal(run.stopping, false);
});

test("the extensions of one pi share one: it is made once, and its handlers run before theirs", async () => {
  const pi = fakePi();
  const first = pi.extension();
  const second = pi.extension();
  const mine = phaseOf(first);
  let seen = "";
  // A handler of the first extension, registered after the phase, already sees the run started.
  first.on("agent_start", async () => void (seen = mine.phase));
  const theirs = phaseOf(second);
  assert.equal(theirs, mine);
  assert.equal(pi.count("agent_start"), 2, "one handler for the phase, one for the first extension's own");
  theirs.ask();
  assert.equal(mine.phase, "asked");
  await pi.fire("agent_start", { type: "agent_start" }, { abort: () => {} });
  assert.equal(seen, "thinking");
  assert.equal(theirs.count, 1);

  // Another pi has its own.
  const other = phaseOf(fakePi().extension());
  assert.notEqual(other, mine);
  assert.equal(other.phase, "idle");
});
