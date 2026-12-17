// The speed script, run whole against the stand-in.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "speed", "run.mjs");

test("against the stand-in it times every request, both ways, and says what changed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "talkman-pi-speed-"));
  try {
    const out = join(dir, "times.json");
    const { stdout } = await run("node", [SCRIPT, "--standin", "--out", out], { timeout: 120_000 });
    const result = JSON.parse(readFileSync(out, "utf8"));
    assert.equal(result.model, "the scripted stand-in");
    assert.deepEqual(result.ways.map((way) => way.name), ["plain", "talkman"]);
    for (const way of result.ways) {
      assert.equal(way.rows.length, 6);
      const [heading, , , question, both] = way.rows;
      assert.deepEqual(heading.changed, ["components/Header.jsx"]);
      assert.equal(heading.calls, way.name === "talkman" ? 1 : 2, "plain pi asks the model again after an edit; in the mode the run ends at the edit");
      assert.equal(heading.writes, 1);
      assert.ok(heading.firstWrite > 0 && heading.firstWrite <= heading.settled);
      assert.deepEqual(question.changed, []);
      assert.equal(question.firstWrite, null);
      assert.deepEqual(both.changed, ["app/styles.css"]);
      assert.ok(way.middle.firstWrite > 0);
      assert.equal(way.middle.of, 4, "the middle is of the requests that wrote a file");
    }
    const [plain, talkman] = result.ways;
    assert.equal(plain.rows[0].said, null, "plain pi says nothing of its own");
    assert.equal(talkman.rows[0].said, "Changed components/Header.jsx.", "the mode was on, and said what changed");
    assert.equal(talkman.rows[3].said, null);
    assert.match(stdout, /plain/);
    assert.match(stdout, /talkman/);
    assert.match(stdout, /make the heading say Choose your plan/);
    assert.match(stdout, /stand-in/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--only runs one way", async () => {
  const dir = mkdtempSync(join(tmpdir(), "talkman-pi-speed-"));
  try {
    const out = join(dir, "times.json");
    await run("node", [SCRIPT, "--standin", "--only", "talkman", "--out", out], { timeout: 120_000 });
    assert.deepEqual(JSON.parse(readFileSync(out, "utf8")).ways.map((way) => way.name), ["talkman"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("without the stand-in or a model named, it asks nothing and says what it needs", async () => {
  await assert.rejects(run("node", [SCRIPT], { timeout: 30_000 }), (error) => {
    assert.match(error.stderr, /--standin/);
    assert.match(error.stderr, /--provider/);
    return true;
  });
});

test("a request that fails ends the run, and what was timed before it is still given", async () => {
  const dir = mkdtempSync(join(tmpdir(), "talkman-pi-speed-"));
  try {
    const out = join(dir, "times.json");
    // One request is given longer than the wait allows: the stand-in is told to take its time.
    const { stdout } = await run("node", [SCRIPT, "--standin", "--only", "talkman", "--out", out, "--wait", "150", "--slow", "400"], { timeout: 120_000 });
    const [way] = JSON.parse(readFileSync(out, "utf8")).ways;
    assert.equal(way.rows.length, 1);
    assert.match(way.rows[0].error, /did not answer/);
    assert.match(stdout, /did not answer/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
