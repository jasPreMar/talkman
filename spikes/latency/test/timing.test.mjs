// The timing aid, run in the real pi against the scripted stand-in: one run with an edit leaves one entry
// in the session that holds the moments of the request and of the tool, in order.
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { start } from "../../../pi-mode/test/rpc.mjs";

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));

const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)]));

test("a run with an edit leaves its moments in the session, in order", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "timing-app-"));
  const home = mkdtempSync(join(tmpdir(), "timing-home-"));
  mkdirSync(join(cwd, "app"));
  writeFileSync(join(cwd, "app", "page.tsx"), "export default () => <p>one</p>;\n");
  const script = [{ says: "two", then: [{ edit: { path: "app/page.tsx", oldText: "one", newText: "two" } }] }];
  const pi = await start({ cwd, home, script, session: true, delay: 40, args: ["--talkman", "-e", join(HERE, "timing.ts")] });
  try {
    await pi.prompt("make it say two");
  } finally {
    await pi.stop();
  }
  const lines = files(home).filter((file) => file.endsWith(".jsonl") && file.includes("sessions")).flatMap((file) => readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)));
  const kept = lines.filter((line) => line.type === "custom" && line.customType === "run-timing").map((line) => line.data);
  assert.equal(kept.length, 1);
  const [run] = kept;
  assert.equal(run.asks.length, 1, "the mode ends the run at its edit, so the model is asked once");
  const [ask] = run.asks;
  assert.ok(run.start <= ask.sent);
  assert.ok(ask.stream - ask.sent >= 40, "the stand-in waits 40 ms before it answers");
  assert.ok(ask.call >= ask.stream && ask.end >= ask.call);
  assert.deepEqual(ask.calls.map((call) => call.name), ["edit"]);
  assert.ok(ask.calls[0].chars > 10);
  assert.equal(ask.tools.length, 1);
  assert.ok(ask.tools[0].start >= ask.end - 5 && ask.tools[0].end >= ask.tools[0].start);
  assert.ok(run.settled >= ask.tools[0].end);
  assert.match(readFileSync(join(cwd, "app", "page.tsx"), "utf8"), /two/);
  rmSync(cwd, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});
