// The recorded edits, each typed again as the model typed it. Asks no model. Run: node --test (in spikes/stream)
//
// Every edit and write a real model made in the saved runs of the rig (../recorded) is given again, a piece
// at a time, to the part of the mode that draws a change while it is typed (../../../pi-mode/stream). Each
// is typed twice: at the pace the run recorded, and a few letters at a time so that every stage of the
// typing is tried. For each:
//
//   - the tool that runs at the end is given the file as it truly was, whatever was drawn early
//   - whatever was written early is code that parses, and is in the file whole
//   - when the tool has run and the reply is over, the file is exactly what the tool left, no other file
//     has changed, and nothing is left lying beside
//
// And over all of them, enough are drawn early at all: a change that stopped the drawing would pass the rest.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Speculator } from "../../../pi-mode/stream/speculate.ts";
import { swapping } from "../../../pi-mode/stream/swap.ts";
import { broken } from "../../rig/broken.mjs";
import { made, mark } from "../made.mjs";
import { partial } from "../partial.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const recorded = join(here, "..", "recorded");
// What is written early is checked with the app's own TypeScript, so the edits are typed into a copy of
// the empty app, with its packages.
const blank = join(here, "..", "..", "blank-app");
// A TypeScript that Node finds somewhere else will not do: what an edit brings in from a package has to be there too.
const skip = existsSync(join(blank, "node_modules", "typescript", "package.json")) ? false : "the empty app's packages are not installed: (cd spikes/blank-app && pnpm install --frozen-lockfile)";
const ts = skip ? null : createRequire(join(blank, "package.json"))("typescript");

/** The two ways each call is typed again. */
const WAYS = ["at the pace recorded", "a few letters at a time"];
/** How many letters at a time, and how long between two pieces: long enough that every piece is tried. */
const LETTERS = 7;
const APART = 200;
/**
 * Of every ten recorded edits, at least this many are to be drawn before they are whole, whichever way they
 * are typed. It is a little under what is drawn today (the last test says how many), and is there to notice
 * the drawing stop, not to hold it to a number.
 */
const OF_TEN = 4;

const made_ = [];
after(() => {
  for (const dir of made_) rmSync(dir, { recursive: true, force: true });
});
/** A new folder that is the empty app: its own files, and its packages by a link. */
function app() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "talkman-recorded-")));
  made_.push(dir);
  for (const name of ["package.json", "tsconfig.json"]) cpSync(join(blank, name), join(dir, name));
  cpSync(join(blank, "app"), join(dir, "app"), { recursive: true });
  symlinkSync(join(blank, "node_modules"), join(dir, "node_modules"));
  return dir;
}
/** Every file of the app with its text, but for its packages and the folder early writes are made in. */
function all(dir, beside) {
  const found = new Map();
  const go = (folder) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (path === beside || path === join(dir, "node_modules")) continue;
      if (statSync(path).isDirectory()) go(path);
      else found.set(relative(dir, path), readFileSync(path, "utf8"));
    }
  };
  go(dir);
  return found;
}

/** The updates of a call's typing: when each comes, and the arguments as pi reads them by then. */
function* typing(step, way) {
  const json = JSON.stringify(step.call.arguments);
  if (way === WAYS[0]) {
    // The run kept when each update came, not what it held: the text is spread evenly over them.
    let at = 0;
    for (let k = 0; k < step.gaps.length; k += 1) {
      yield { at, args: partial(json.slice(0, Math.round((json.length * k) / step.gaps.length))), done: false };
      at += step.gaps[k];
    }
    yield { at, args: step.call.arguments, done: true };
  } else {
    let at = 0;
    for (let n = 0; n < json.length; n += LETTERS) yield { at: (at += APART), args: partial(json.slice(0, n)), done: false };
    yield { at: (at += APART), args: step.call.arguments, done: true };
  }
}

/** How many steps were typed each way, and how many of those were drawn before they were whole. */
const typed = Object.fromEntries(WAYS.map((way) => [way, 0]));
const drawn = Object.fromEntries(WAYS.map((way) => [way, 0]));

for (const file of readdirSync(recorded).filter((name) => name.endsWith(".json")).sort()) {
  const recording = JSON.parse(readFileSync(join(recorded, file), "utf8"));
  test(`${file.replace(/\.json$/, "")}: each of its ${recording.steps.length} edits ends in the file the tool left (${recording.about})`, { skip }, () => {
    const dir = app();
    const beside = join(dir, ".beside");
    const files = swapping(beside);
    const whole = (path) => join(dir, path);
    /** Every file of the app as it truly stands. */
    const truly = all(dir, beside);
    const put = (path, text) => {
      if (text === null) files.remove(whole(path));
      else files.keep(whole(path), text);
      if (text === null) truly.delete(path);
      else truly.set(path, text);
    };
    for (const step of recording.steps) {
      for (const [path, text] of Object.entries(step.set ?? {})) put(path, text);
      const before = truly.get(step.path) ?? null;
      const left = step.failed ? before : made(step.call, before);
      assert.equal(mark(left), step.after, `${step.name}: the call made again does not give the file the recording says the tool left`);
      for (const way of WAYS) {
        const said = `${step.name}, typed ${way}`;
        put(step.path, before);
        const early = [];
        const speculator = new Speculator({
          appDir: dir,
          files,
          resolve: whole,
          clock: () => 0,
          wrote: (write) => early.push({ ...write, held: files.read(write.path) }),
        });
        assert.ok(speculator.available, "the app has a TypeScript to check with");
        let clock = 0;
        /** How many times the file had been written when the call became whole. */
        let inTime = 0;
        for (const update of typing(step, way)) {
          // A piece that came too soon after the one before is tried when its time comes, if nothing came first.
          const wait = speculator.due(clock);
          if (wait !== null && clock + wait < update.at) speculator.flush((clock += wait));
          clock = update.at;
          if (update.done) inTime = early.length;
          speculator.update("call_1", step.call.name, update.args, update.done, update.at);
        }
        // The tool runs. What it reads is what the mode gives it: the file as it truly is.
        const held = speculator.held(whole(step.path));
        assert.equal(held ? held.text : files.read(whole(step.path)), before, `${said}: the tool was not given the file as it truly was`);
        if (step.failed) {
          speculator.failed("call_1", whole(step.path));
          assert.equal(files.read(whole(step.path)), before, `${said}: the call failed, and what was drawn early stayed in the file`);
        } else {
          files.keep(whole(step.path), left);
          speculator.ran("call_1", whole(step.path), left);
        }
        // The reply is over.
        speculator.takeBack();

        const pieces = early.filter((write) => write.text !== write.truly);
        for (const [k, write] of pieces.entries()) {
          assert.equal(write.path, whole(step.path), `${said}: a file the call is not to was written early`);
          assert.equal(write.truly, before, `${said}: early write ${k + 1} was told with something else than the file as it truly was`);
          assert.equal(write.held, write.text, `${said}: early write ${k + 1} was not in the file when it was said to be`);
          assert.equal(broken(ts, write.path, write.text), null, `${said}: early write ${k + 1} does not parse`);
        }
        truly.set(step.path, left);
        if (left === null) truly.delete(step.path);
        assert.equal(files.read(whole(step.path)), left, `${said}: the file is not what the tool left`);
        assert.deepEqual(all(dir, beside), truly, `${said}: another file is not as it was`);
        assert.ok(!existsSync(beside) || readdirSync(beside).length === 0, `${said}: something was left lying beside`);
        typed[way] += 1;
        // Written once the call is whole, a change shows no sooner than the tool would show it.
        if (early.slice(0, inTime).some((write) => write.text !== write.truly)) drawn[way] += 1;
      }
    }
  });
}

test("of the recorded edits, enough are drawn before they are whole", { skip }, (t) => {
  for (const way of WAYS) {
    t.diagnostic(`typed ${way}: ${drawn[way]} of ${typed[way]} edits were drawn before they were whole`);
    assert.ok(typed[way] > 0, "there are recorded edits");
    assert.ok(drawn[way] * 10 >= typed[way] * OF_TEN, `typed ${way}, ${drawn[way]} of ${typed[way]} edits were drawn early: fewer than ${OF_TEN} in 10`);
  }
});
