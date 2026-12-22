// The person's own microphone, from the page to the program the listener runs for its microphone: the sound door of
// the one address, mic.mjs, and what the page's script makes of the sound. No pi, no browser, no model.
// Run: node --test (in spikes/hosted)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, request as ask } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import vm from "node:vm";
import { startProxy } from "../proxy.mjs";

const MIC = join(import.meta.dirname, "..", "mic.mjs");
const PAGE_SCRIPT = join(import.meta.dirname, "..", "mic-page.js");

const open = [];
afterEach(async () => {
  for (const close of open.splice(0).reverse()) await close();
});
const pause = (ms) => new Promise((done) => setTimeout(done, ms));
async function eventually(test, ms = 5000) {
  const until = Date.now() + ms;
  for (;;) {
    const found = await test();
    if (found || Date.now() > until) return found;
    await pause(10);
  }
}

/** The one address in front of a small app, with its sound door at a socket of its own. */
async function address(more = {}) {
  const dir = mkdtempSync(join(tmpdir(), "talkman-sound-"));
  open.push(() => rmSync(dir, { recursive: true, force: true }));
  const app = createServer((request, response) => {
    response.writeHead(200, { "Content-Type": "text/html" });
    response.end("<html><head></head></html>");
  });
  await new Promise((done) => app.listen(0, "127.0.0.1", done));
  open.push(() => {
    app.closeAllConnections();
    app.close();
  });
  const sound = join(dir, "mic.sock");
  const start = async (port = 0) => {
    const proxy = await startProxy({ port, host: "127.0.0.1", app: app.address().port, pi: null, sound, ...more });
    open.push(() => proxy.close());
    return proxy;
  };
  return { sound, start, proxy: await start() };
}

/** mic.mjs, as the listener runs it: what it wrote to its output, what it said last, and how it ended. */
function mic(sound) {
  const child = spawn(MIC, [], { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, TALKMAN_HOSTED_SOUND: sound } });
  const parts = [];
  let said = "";
  let code;
  child.stdout.on("data", (part) => parts.push(part));
  child.stderr.on("data", (part) => (said += part));
  child.on("close", (one) => (code = one));
  open.push(() => child.kill());
  return { bytes: () => Buffer.concat(parts), said: () => said, code: () => code };
}

/** A page's line for sound. */
async function page(proxy, options) {
  const line = new WebSocket(`ws://127.0.0.1:${proxy.port}/__talkman-mic`, options);
  line.binaryType = "arraybuffer";
  const how = { line, closed: null };
  line.onclose = (event) => (how.closed = event.code);
  open.push(() => line.close());
  await new Promise((done) => {
    line.addEventListener("open", done);
    line.addEventListener("close", done);
  });
  return how;
}

/** A piece of sound: 1280 samples, each its own number, none of them 0. */
const piece = (n) => {
  const samples = Buffer.alloc(2560);
  for (let i = 0; i < 1280; i++) samples.writeInt16LE(((n * 1280 + i) % 32767) + 1, i * 2);
  return samples;
};

/** Waits until mic.mjs is at the door, by sending sound that is not looked at until some of it comes out. */
async function reaches(one, line, mark = piece(20)) {
  const was = one.bytes().length;
  assert.ok(
    await eventually(async () => {
      line.send(mark);
      await pause(50);
      return one.bytes().length > was;
    }),
    `no sound came out: ${one.said()}`,
  );
  await pause(100);
}

test("what the page sends comes out of mic.mjs whole and in order", async () => {
  const { proxy, sound } = await address();
  const one = mic(sound);
  const { line } = await page(proxy);
  await reaches(one, line);
  const sent = Buffer.concat(Array.from({ length: 12 }, (_, n) => piece(n)));
  for (let n = 0; n < 12; n++) line.send(piece(n));
  // One big message too: its length is written another way.
  const big = Buffer.concat(Array.from({ length: 40 }, (_, n) => piece(n)));
  line.send(big);
  // Whole, and with nothing between: what was sent before to find the way may still be coming.
  assert.ok(await eventually(() => one.bytes().includes(Buffer.concat([sent, big]))));
});

test("when the sound stops coming, a second of quiet follows it, so that what was said last is over", async () => {
  const { proxy, sound } = await address();
  const one = mic(sound);
  const { line } = await page(proxy);
  await reaches(one, line);
  line.close();
  await pause(2500);
  const after = one.bytes();
  let quiet = 0;
  while (quiet < after.length && after[after.length - 1 - quiet] === 0) quiet++;
  assert.ok(quiet >= 16000 * 2 * 0.8 && quiet <= 16000 * 2 * 1.2, `${quiet} bytes of quiet`);
});

test("one page's sound is passed at a time: the latest to come", async () => {
  const { proxy, sound } = await address();
  const one = mic(sound);
  const first = await page(proxy);
  await reaches(one, first.line);
  const second = await page(proxy);
  // The first is told that another took its place, and not that the line broke.
  assert.ok(await eventually(() => first.closed === 4001), `closed with ${first.closed}`);
  second.line.send(piece(3));
  assert.ok(await eventually(() => one.bytes().includes(piece(3))));
});

test("mic.mjs waits for a door that is not there yet, and finds it again when the one address was started again", async () => {
  const place = await address();
  const one = mic(place.sound);
  await reaches(one, (await page(place.proxy)).line);
  place.proxy.close();
  await pause(300);
  assert.equal(one.code(), undefined, one.said());
  const again = await place.start();
  const { line } = await page(again);
  await reaches(one, line);
  line.send(piece(5));
  assert.ok(await eventually(() => one.bytes().includes(piece(5))));
});

const say = (proxy, words, headers = {}) =>
  new Promise((done, fail) => {
    const one = ask({ host: "127.0.0.1", port: proxy.port, path: "/__talkman-mic", method: "POST", headers }, (response) => {
      response.resume();
      done(response.statusCode);
    });
    one.on("error", fail);
    one.end(words);
  });

test("a page that cannot hear says why, and mic.mjs ends with that, also when it starts only after", async () => {
  const { proxy, sound } = await address();
  assert.equal(await say(proxy, "the browser was not allowed to"), 204);
  const one = mic(sound);
  assert.ok(await eventually(() => one.code() !== undefined), "it did not end");
  assert.equal(one.code(), 1);
  assert.equal(one.said().trim(), "the browser was not allowed to");
  // Told once: the next to start waits for sound.
  const next = mic(sound);
  await pause(400);
  assert.equal(next.code(), undefined);
  assert.equal(await say(proxy, "no microphone was found"), 204);
  assert.ok(await eventually(() => next.code() === 1));
  // A page whose sound comes after all has no trouble any more.
  await say(proxy, "old trouble");
  const { line } = await page(proxy);
  const last = mic(sound);
  await reaches(last, line);
  assert.equal(last.code(), undefined);
});

test("with a key, no sound is taken without it", async () => {
  const { proxy, sound } = await address({ key: "s3cret" });
  const one = mic(sound);
  const refused = await page(proxy);
  assert.equal(refused.closed, 1006);
  assert.equal(await say(proxy, "trouble"), 403);
  await pause(300);
  assert.equal(one.code(), undefined);
  assert.equal(one.bytes().length, 0);
  const { line } = await page(proxy, { headers: { cookie: "talkman_key=s3cret" } });
  await reaches(one, line);
});

test("a page is given the script for the microphone only where there is a sound door", async () => {
  const { proxy } = await address();
  const get = async (at, path) => (await fetch(`http://127.0.0.1:${at.port}${path}`, { headers: { accept: "text/html" } })).text();
  assert.match(await get(proxy, "/"), /<script src="\/__talkman\/talkman\.js" async><\/script><script src="\/__talkman-mic\.js" async><\/script><\/head>/);
  assert.equal(await get(proxy, "/__talkman-mic.js"), readFileSync(PAGE_SCRIPT, "utf8"));
  const without = (await address({ sound: undefined })).proxy;
  assert.doesNotMatch(await get(without, "/"), /talkman-mic/);
});

/** The page's script as the browser runs it for the sound itself, at the rate the sound comes at. */
function processor(sampleRate) {
  const made = {};
  const out = [];
  class AudioWorkletProcessor {
    port = { postMessage: (buffer) => out.push(new Uint8Array(buffer)) };
  }
  vm.runInNewContext(readFileSync(PAGE_SCRIPT, "utf8"), { AudioWorkletProcessor, sampleRate, registerProcessor: (name, one) => (made.one = one) });
  const one = new made.one();
  return {
    /** Plays `seconds` of a tone, in the browser's blocks of 128, and gives the samples that come out. */
    tone(hertz, seconds) {
      const total = Math.floor((sampleRate * seconds) / 128) * 128;
      for (let at = 0; at < total; at += 128) one.process([[Float32Array.from({ length: 128 }, (_, i) => 0.5 * Math.sin((2 * Math.PI * hertz * (at + i)) / sampleRate))]], [[]]);
      assert.ok(out.every((bytes) => bytes.length === 2560), "each piece is 80 ms");
      const bytes = Buffer.concat(out.map((one) => Buffer.from(one)));
      return Array.from({ length: bytes.length / 2 }, (_, i) => bytes.readInt16LE(i * 2) / 32768);
    },
  };
}
const loud = (samples) => Math.sqrt(samples.reduce((sum, one) => sum + one * one, 0) / samples.length);

for (const rate of [16000, 44100, 48000, 96000, 8000]) {
  test(`sound that comes at ${rate} is sent at 16000, the same tone at the same loudness`, () => {
    const samples = processor(rate).tone(1000, 2);
    // Two seconds of it, less the piece not yet full.
    assert.ok(samples.length > 16000 * 1.9 && samples.length <= 16000 * 2, `${samples.length} samples`);
    const middle = samples.slice(1600, 1600 + 16000);
    let turns = 0;
    for (let i = 1; i < middle.length; i++) if (middle[i - 1] < 0 && middle[i] >= 0) turns++;
    assert.ok(Math.abs(turns - 1000) <= 1, `${turns} waves in a second`);
    assert.ok(Math.abs(loud(middle) - 0.5 / Math.SQRT2) < 0.01, `loudness ${loud(middle)}`);
    // It is that tone and nothing else: what is left with the tone taken out is next to nothing.
    const [sin, cos] = [Math.sin, Math.cos].map((wave) => (middle.reduce((sum, one, i) => sum + one * wave((2 * Math.PI * 1000 * i) / 16000), 0) * 2) / middle.length);
    const left = middle.map((one, i) => one - sin * Math.sin((2 * Math.PI * 1000 * i) / 16000) - cos * Math.cos((2 * Math.PI * 1000 * i) / 16000));
    assert.ok(loud(left) < 0.003, `left over: ${loud(left)}`);
  });
}

test("a tone too high to be sent is left out, and does not come back as another one", () => {
  assert.ok(loud(processor(48000).tone(11000, 1).slice(1600)) < 0.003);
});

/** The page's script on a pretend page: what the browser has is made up, and time passes only when told to. */
function pretend() {
  const timers = [];
  let time = 0;
  const all = {};
  const listen = (type, fn) => (all[type] ??= []).push(fn);
  const lines = [];
  const microphones = [];
  let follower;
  class WebSocket {
    static OPEN = 1;
    readyState = 1;
    constructor(url) {
      this.url = url;
      lines.push(this);
    }
    close() {
      this.closed = true;
    }
  }
  const document = { visibilityState: "visible", currentScript: { src: "http://preview.test/__talkman-mic.js" }, addEventListener: listen, querySelector: () => null };
  const window = { isSecureContext: true, __talkman: { follow: (fn) => (follower = fn) } };
  const context = {
    window,
    document,
    WebSocket,
    location: { origin: "http://preview.test" },
    addEventListener: listen,
    fetch: async () => {},
    navigator: {
      mediaDevices: {
        async getUserMedia() {
          const track = { live: true, stop: () => (track.live = false) };
          microphones.push(track);
          return { getTracks: () => [track] };
        },
      },
    },
    AudioContext: class {
      state = "running";
      audioWorklet = { addModule: async () => {} };
      createMediaStreamSource = () => ({ connect() {} });
      resume = async () => {};
      close = async () => {};
    },
    AudioWorkletNode: class {
      port = {};
      connect() {}
    },
    setTimeout: (fn, ms) => timers.push({ fn, at: time + ms }),
    clearTimeout: (id) => id && (timers[id - 1].fn = null),
  };
  vm.runInNewContext(readFileSync(PAGE_SCRIPT, "utf8"), context);
  return {
    lines,
    opened: () => microphones.length,
    live: () => microphones.filter((one) => one.live).length,
    /** pi says how things stand, or is out of reach with null. */
    async pi(state) {
      follower(state);
      await pause(5);
    },
    async pass(ms) {
      time += ms;
      for (const one of timers) {
        if (!one.fn || one.at > time) continue;
        const { fn } = one;
        one.fn = null;
        fn();
      }
      await pause(5);
    },
    async seen(on) {
      document.visibilityState = on ? "visible" : "hidden";
      for (const fn of all.visibilitychange) fn();
      await pause(5);
    },
    async click() {
      for (const fn of all.pointerdown) fn();
      await pause(5);
    },
  };
}
const HEARS = {};
const OFF = { hearing: "off" };

test("the page's microphone is open while pi listens, and at no other time", async () => {
  const page = pretend();
  await page.pi(OFF);
  await page.pi({ hearing: "none" });
  assert.equal(page.opened(), 0);
  await page.pi(HEARS);
  await page.pi({ speaking: true });
  assert.equal(page.opened(), 1);
  assert.equal(page.live(), 1);
  assert.equal(page.lines[0].url, "ws://preview.test/__talkman-mic");
  await page.pi(OFF);
  assert.equal(page.live(), 0);
  assert.equal(page.lines[0].closed, true);
});

test("out of sight for half a minute the microphone is closed, and opened again when the page is seen", async () => {
  const page = pretend();
  await page.pi(HEARS);
  await page.seen(false);
  await page.pass(29_000);
  assert.equal(page.live(), 1);
  await page.pass(2000);
  assert.equal(page.live(), 0);
  await page.seen(true);
  assert.equal(page.live(), 1);
  // Looked away from for a moment, it stays the same one.
  await page.seen(false);
  await page.pass(1000);
  await page.seen(true);
  await page.pass(60_000);
  assert.equal(page.opened(), 2);
  assert.equal(page.live(), 1);
});

test("a page out of sight when pi starts to listen opens no microphone until it is seen", async () => {
  const page = pretend();
  await page.seen(false);
  await page.pi(HEARS);
  assert.equal(page.opened(), 0);
  await page.seen(true);
  assert.equal(page.live(), 1);
});

test("a page whose place another took closes its microphone, and takes the place back only when it is turned to", async () => {
  const page = pretend();
  await page.pi(HEARS);
  page.lines[0].onclose({ code: 4001 });
  await page.pass(60_000);
  assert.equal(page.live(), 0);
  await page.pi({ speaking: true });
  assert.equal(page.live(), 0);
  await page.click();
  assert.equal(page.live(), 1);
});

test("a line that breaks is opened again with the same microphone, and pi out of reach for a moment closes nothing", async () => {
  const page = pretend();
  await page.pi(HEARS);
  page.lines[0].onclose({ code: 1006 });
  await page.pass(1000);
  assert.equal(page.lines.length, 2);
  await page.pi(null);
  await page.pass(3000);
  await page.pi(HEARS);
  await page.pass(10_000);
  assert.equal(page.opened(), 1);
  assert.equal(page.live(), 1);
  // Gone for longer, pi hears nothing, and the microphone is closed.
  await page.pi(null);
  await page.pass(6000);
  assert.equal(page.live(), 0);
});
