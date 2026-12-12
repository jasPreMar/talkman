// The listening page's own script, run here without a browser: a stand-in for the browser's speech-to-text, a clock
// that is moved by hand, and a record of what the page posts to pi. The microphone itself is not tested.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const PAGE = readFileSync(join(dirname(dirname(fileURLToPath(import.meta.url))), "listen.html"), "utf8");
const SCRIPT = PAGE.slice(PAGE.indexOf("<script>") + "<script>".length, PAGE.lastIndexOf("</script>"));

/** Opens the page. `at(ms)` moves the clock on, running what falls due; `heard` is what was posted to pi. */
function open() {
  let now = 1_000_000;
  let next = 1;
  const timers = new Map();
  const set = (fn, ms, every) => {
    timers.set(next, { fn, due: now + ms, every: every ? ms : 0 });
    return next++;
  };
  const at = (ms) => {
    const end = now + ms;
    for (;;) {
      const due = [...timers.entries()].filter(([, timer]) => timer.due <= end).sort((a, b) => a[1].due - b[1].due)[0];
      if (!due) break;
      const [id, timer] = due;
      now = timer.due;
      if (timer.every) timer.due += timer.every;
      else timers.delete(id);
      timer.fn();
    }
    now = end;
  };

  const heard = [];
  const listeners = [];
  class Recognition {
    constructor() {
      listeners.push(this);
      this.started = false;
      this.ended = false;
    }
    start() {
      this.started = true;
    }
    /** The browser's own end: it gives up what it had, and says it is over a moment later. */
    finish() {
      if (this.ended) return;
      this.ended = true;
      set(() => this.onend?.(), 1);
    }
    stop() {
      this.finish();
    }
    abort() {
      this.aborted = true;
      this.finish();
    }
    /** The browser gives words: not yet settled on, or final. */
    says(text, final = false) {
      const result = [{ transcript: text }];
      result.isFinal = final;
      this.onresult?.({ resultIndex: 0, results: [result] });
    }
  }

  const element = () => ({ textContent: "", className: "", children: [], prepend() {}, remove() {} });
  const context = {
    window: { webkitSpeechRecognition: Recognition },
    document: { body: { dataset: {} }, hidden: true, getElementById: element, createElement: element, addEventListener() {} },
    location: { search: "?t=key" },
    navigator: { language: "en-US" },
    URLSearchParams,
    Date: { now: () => now },
    setTimeout: (fn, ms = 0) => set(fn, ms, false),
    setInterval: (fn, ms) => set(fn, ms, true),
    clearInterval: (id) => timers.delete(id),
    clearTimeout: (id) => timers.delete(id),
    fetch: (address, options) => {
      if (String(address).startsWith("/heard")) heard.push(JSON.parse(options.body));
      return Promise.resolve({ ok: true });
    },
  };
  vm.runInNewContext(SCRIPT, context);
  const listening = () => {
    const live = listeners.at(-1);
    assert.ok(live.started, "the page started listening");
    if (!live.told) {
      live.told = true;
      live.onstart?.();
    }
    return live;
  };
  return { at, heard, listeners, listening };
}

test("words the browser settles on are sent once, as they were", () => {
  const page = open();
  const browser = page.listening();
  browser.says("make it");
  page.at(400);
  browser.says("make it round");
  page.at(700);
  browser.says("make it round", true);
  page.at(10_000);
  assert.deepEqual(page.heard.map((sent) => sent.text), ["make it round"]);
  assert.equal(page.listeners.length, 1, "listening was never started again");
});

test("words the browser shows and then never settles on are sent after a few seconds, and listening starts again", () => {
  const page = open();
  const browser = page.listening();
  browser.says("it is supposed to be kind of a rounded");
  page.at(1_500);
  assert.deepEqual(page.heard, [], "a second and a half is still the browser making up its mind");
  page.at(2_500);
  assert.deepEqual(page.heard.map((sent) => sent.text), ["it is supposed to be kind of a rounded"]);
  assert.equal(page.heard[0].times.stalled, true, "it is marked as having been given up on");
  assert.ok(browser.aborted, "the listening that froze was ended");
  page.at(2_000);
  assert.equal(page.listeners.length, 2, "and listening was started again");
  const again = page.listening();
  again.says("square", true);
  assert.deepEqual(page.heard.map((sent) => sent.text), ["it is supposed to be kind of a rounded", "square"], "the frozen words were sent once only");
});

test("words that are still changing are not cut off, however long the thought", () => {
  const page = open();
  const browser = page.listening();
  let said = "one";
  for (let i = 0; i < 20; i++) {
    said += " more";
    browser.says(said);
    page.at(900);
  }
  assert.deepEqual(page.heard, []);
  browser.says(said, true);
  assert.deepEqual(page.heard.map((sent) => sent.text), [said]);
  assert.equal(page.listeners.length, 1);
});

test("silence is not a freeze: with no words waiting, listening is left alone", () => {
  const page = open();
  page.listening();
  page.at(60_000);
  assert.deepEqual(page.heard, []);
  assert.equal(page.listeners.length, 1);
});

test("the silences inside a stretch of speech are sent with it, so the shortest pause worth acting on can be found", () => {
  const page = open();
  const browser = page.listening();
  browser.says("make");
  page.at(120);
  browser.says("make it");
  page.at(450);
  browser.says("make it round");
  page.at(80);
  browser.says("make it round and");
  page.at(900);
  browser.says("make it round and blue", true);
  // Only silences long enough to be a pause are kept, in milliseconds, in the order they came.
  assert.deepEqual(Array.from(page.heard[0].times.quiets), [450, 900]);
  // The next stretch starts its own list.
  browser.says("smaller");
  page.at(300);
  browser.says("smaller", true);
  assert.deepEqual(Array.from(page.heard[1].times.quiets), [300]);
});
