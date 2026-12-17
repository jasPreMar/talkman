import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { talkmanHome } from "../home.ts";
import { talkmanHome as heard } from "../../voice/home.mjs";

const home = () => mkdtempSync(join(tmpdir(), "home-"));

for (const [who, where] of [["the mode", talkmanHome], ["the hearing", heard]] as const) {
  test(`${who} keeps its things in ~/.talkman on a machine that has neither folder`, () => {
    const at = home();
    assert.equal(where(at), join(at, ".talkman"));
  });

  test(`${who} uses the folder of the old name where only that one is there`, () => {
    const at = home();
    mkdirSync(join(at, ".pablo"));
    assert.equal(where(at), join(at, ".pablo"));
  });

  test(`${who} uses ~/.talkman once it is there, whatever else is`, () => {
    const at = home();
    mkdirSync(join(at, ".pablo"));
    mkdirSync(join(at, ".talkman"));
    assert.equal(where(at), join(at, ".talkman"));
  });
}
