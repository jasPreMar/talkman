// What start.mjs leaves in the app's folder, with a pretend development server that only writes a file and ends:
// then everything ends. No pi, no browser. Run: node --test (in spikes/hosted)
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const START = join(import.meta.dirname, "..", "start.mjs");
const NEXT = "<!-- BEGIN:nextjs-agent-rules -->\n\n## Rules\n\n<!-- END:nextjs-agent-rules -->\n";

/** Runs start.mjs in a folder that has `before` as its AGENTS.md, with a server that adds `added` to it. Gives what is there after. */
function after(before, added) {
  const app = mkdtempSync(join(tmpdir(), "talkman-start-"));
  try {
    const rules = join(app, "AGENTS.md");
    if (before !== null) writeFileSync(rules, before);
    writeFileSync(join(app, "added"), added);
    const ran = spawnSync(process.execPath, [START, "--dev", "cat added >> AGENTS.md; exit 1", "--dev-port", "1", "--port", "0"], { cwd: app, encoding: "utf8", timeout: 20_000 });
    assert.match(ran.stdout, /The app's server ended/);
    return existsSync(rules) ? readFileSync(rules, "utf8") : null;
  } finally {
    rmSync(app, { recursive: true, force: true });
  }
}

test("the AGENTS.md that Next.js writes goes when it was not there before", () => {
  assert.equal(after(null, NEXT), null);
});

test("an AGENTS.md that was there stays, and so does one with anything of someone's in it", () => {
  assert.equal(after("# Mine\n", NEXT), `# Mine\n${NEXT}`);
  assert.equal(after(NEXT, ""), NEXT);
  assert.equal(after(null, `${NEXT}\nMine\n`), `${NEXT}\nMine\n`);
  assert.equal(after(null, `${NEXT}\nMine\n${NEXT}`), `${NEXT}\nMine\n${NEXT}`);
});
