// When a stretch of speech ends, and what is handed on then. A pretend model stands in for the real one:
// it writes a word only once it has heard the half second that follows it, as real models trail the voice.
import assert from "node:assert/strict";
import { test } from "node:test";
import { stretches } from "../stretch.mjs";

const RATE = 16000;
const PIECE = 1280; // 80 ms

/** A model that writes "w1 w2 ..." one word for each loud piece, each word 0.5 s of sound late. */
function pretend() {
  let loud = []; // the sample at which each loud piece ended
  let heard = 0;
  let resets = 0;
  return {
    get resets() {
      return resets;
    },
    accept(samples) {
      if (samples.some((s) => Math.abs(s) > 0.1)) loud.push(heard + samples.length);
      heard += samples.length;
    },
    text() {
      return loud.filter((at) => heard - at >= RATE * 0.5).map((_at, i) => `w${i + 1}`).join(" ");
    },
    reset() {
      loud = [];
      heard = 0;
      resets++;
    },
  };
}

const piece = (isLoud) => new Int16Array(PIECE).fill(isLoud ? 8000 : 0);

/** Plays pieces 80 ms apart on a clock of its own, and gives what came out and when. */
function play(pattern, options = {}) {
  let clock = 1000;
  const model = pretend();
  const out = [];
  const hear = stretches({
    recognizer: model,
    quietMs: 400,
    level: 0.015,
    rate: RATE,
    now: () => clock,
    onWords: (text) => out.push({ kind: "words", at: clock, text }),
    onSettled: (text, times) => out.push({ kind: "settled", at: clock, text, times }),
    ...options,
  });
  for (const mark of pattern) {
    clock += 80;
    hear(piece(mark === "#"));
  }
  return { out, model, settled: out.filter((o) => o.kind === "settled"), words: out.filter((o) => o.kind === "words") };
}

test("words are shown as they come, before the stretch is over", () => {
  const { words, settled } = play("##########"); // 0.8 s of voice, still going
  assert.ok(words.length >= 2, "words came while the voice was going");
  assert.equal(words.at(-1).text, "w1 w2 w3");
  assert.equal(settled.length, 0);
});

test("a stretch ends once the quiet asked for has passed, with every word, though the model trails the voice", () => {
  const { settled } = play("#####" + ".".repeat(12)); // 0.4 s of voice, then quiet
  assert.equal(settled.length, 1);
  // The last loud piece ended at 1400. Five quiet pieces later is the first moment 400 ms of quiet have passed.
  assert.equal(settled[0].at, 1800);
  // The pretend model would not have written the last words for another 100 ms and more. It was made to.
  assert.equal(settled[0].text, "w1 w2 w3 w4 w5");
});

test("a pause shorter than the quiet asked for ends nothing", () => {
  const { settled } = play("###" + "...." + "###" + ".".repeat(8)); // a 0.32 s pause inside
  assert.equal(settled.length, 1);
  assert.equal(settled[0].text, "w1 w2 w3 w4 w5 w6");
});

test("after a stretch the model starts afresh: the next stretch holds only its own words", () => {
  const { settled, model } = play("###" + ".".repeat(8) + "##" + ".".repeat(8));
  assert.deepEqual(settled.map((s) => s.text), ["w1 w2 w3", "w1 w2"]);
  assert.equal(model.resets, 2);
});

test("quiet with nothing said ends nothing, however long", () => {
  const { settled, out } = play(".".repeat(100));
  assert.equal(settled.length, 0);
  assert.equal(out.length, 0);
});

test("a noise the model makes no words of is not handed on", () => {
  const silent = { accept() {}, text: () => "", reset() {} };
  const { settled } = play("##" + ".".repeat(8), { recognizer: silent });
  assert.equal(settled.length, 0);
});

test("each stretch carries its times: first words, last change of words, last voice, and when it settled", () => {
  const { settled } = play("#####" + ".".repeat(8));
  const { spoke, last, quiet, settled: at } = settled[0].times;
  assert.equal(quiet, 1400, "the voice was last heard when the last loud piece came");
  assert.equal(at, 1800);
  assert.ok(spoke > 1000 && spoke <= last && last <= at, JSON.stringify(settled[0].times));
});

test("a longer quiet can be asked for", () => {
  const { settled } = play("###" + ".".repeat(6) + "###" + ".".repeat(12), { quietMs: 800 });
  assert.equal(settled.length, 1);
});

test("let go in the middle of a stretch, what was half heard is dropped: the next stretch starts clean", () => {
  let clock = 1000;
  const model = pretend();
  const settled = [];
  const hear = stretches({ recognizer: model, quietMs: 400, level: 0.015, rate: RATE, now: () => clock, onSettled: (text) => settled.push(text) });
  const run = (pattern) => {
    for (const mark of pattern) {
      clock += 80;
      hear(piece(mark === "#"));
    }
  };
  run("########"); // words are on their way, and the stretch is not over
  hear.letGo();
  run(".".repeat(12)); // the quiet that would have ended it
  assert.deepEqual(settled, []);
  run("###" + ".".repeat(12));
  assert.deepEqual(settled, ["w1 w2 w3"]);
});
