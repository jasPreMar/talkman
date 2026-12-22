#!/usr/bin/env node
// Measures the hearing through the browser, end to end and free: a recording played as the browser's microphone,
// over the one address, into the listener and its model here, into pi with the scripted stand-in. It says, for each
// stretch of speech, how long after its last loud piece left the browser the words were in pi, and how much of a
// processor the listener used.
//
//   node spikes/hosted/measure-voice.mjs [folder of the model] [recording] [how many stretches]
//
// The browser, the app's server and pi run on this machine too, and take their share of it. The browser and this machine
// have one clock, so the times can be compared.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { availableParallelism, cpus } from "node:os";
import { join } from "node:path";
import { talkmanHome } from "../../voice/home.mjs";
import { begin } from "./rig.mjs";
import { spoken } from "./spoken.mjs";

const model = process.argv[2] ?? join(talkmanHome(), "models", "nemotron-560");
const recording = process.argv[3] ?? join(model, "test_wavs", "0.wav");
const wanted = Number(process.argv[4] ?? 6);
const TICK = Number(execFileSync("getconf", ["CLK_TCK"], { encoding: "utf8" }));
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

const all = await begin({ devPort: 3414, page: "export default function Page() {\n  return <h1>Hello</h1>;\n}\n", script: [], args: ["--session-dir", "sessions"], env: { TALKMAN_VOICE_MODEL: model } });
try {
  mkdirSync(join(all.dir, "sessions"), { recursive: true });
  const wav = join(all.home, "spoken.wav");
  const { length } = spoken(recording, wav);
  const browser = await all.browse([`--unsafely-treat-insecure-origin-as-secure=${all.address}`, "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", `--use-file-for-fake-audio-capture=${wav}`], "chromium");
  const page = await browser.newPage();
  // When each piece of sound left the browser, and how loud it was: judged as the listener judges it.
  await page.addInitScript(() => {
    window.__sent = [];
    const send = WebSocket.prototype.send;
    WebSocket.prototype.send = function (data) {
      if (data instanceof ArrayBuffer && data.byteLength === 2560) {
        const samples = new Int16Array(data);
        window.__sent.push([Date.now(), Math.sqrt(samples.reduce((sum, one) => sum + (one / 32768) ** 2, 0) / samples.length)]);
      }
      return send.call(this, data);
    };
  });
  await page.goto(`${all.address}/`);
  await all.until("the page shows a microphone that is off", () => page.evaluate(() => window.__talkman?.state?.hearing === "off"));
  const pressed = Date.now();
  await page.evaluate(() => window.__talkman.say("voice"));

  /** The listener's program, and mic.mjs it runs once the model is loaded. */
  const ear = () => JSON.parse(readFileSync(join(all.home, "running", "ear.json"), "utf8")).pid;
  const used = (pid) => {
    const fields = readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" ");
    return (Number(fields[11]) + Number(fields[12])) / TICK;
  };
  const pid = await all.until("the listener is there", () => {
    try {
      return ear();
    } catch {
      return null;
    }
  });
  await all.until("the model is loaded", () => readdirSync("/proc").some((one) => /^\d+$/.test(one) && (() => { try { return readFileSync(`/proc/${one}/stat`, "utf8").split(") ")[1].split(" ")[1] === String(pid); } catch { return false; } })()), 120_000);
  const loaded = Date.now();

  const heard = () =>
    readdirSync(join(all.dir, "sessions"), { recursive: true })
      .filter((name) => String(name).endsWith(".jsonl"))
      .flatMap((name) => readFileSync(join(all.dir, "sessions", String(name)), "utf8").trim().split("\n"))
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter((entry) => entry.customType === "voice-heard")
      .map((entry) => entry.data);
  // How much of a processor the listener used, ten times a second.
  const samples = [];
  let was = [Date.now(), used(pid)];
  while (heard().length < wanted) {
    await pause(100);
    const now = [Date.now(), used(pid)];
    samples.push({ at: now[0], for: now[0] - was[0], used: (now[1] - was[1]) * 1000 });
    was = now;
    if (now[0] - loaded > wanted * length * 2000 + 60_000) throw new Error(`Only ${heard().length} stretches were heard.\n${all.out()}`);
  }
  const sent = await page.evaluate(() => window.__sent);
  const LOUD = 0.015;
  const voiced = sent.filter(([, loud]) => loud > LOUD).map(([at]) => at);
  console.log(`${cpus()[0].model}, ${availableParallelism()} processors. Model: ${model}`);
  console.log(`From the microphone pressed to the listener ready: ${((loaded - pressed) / 1000).toFixed(1)} s`);
  const rows = heard().map(({ text, quiet, settled, arrived }) => {
    // The last loud piece before the quiet that ended the stretch: speech may have gone on before its words were given.
    const last = voiced.filter((at, i) => at <= quiet + 5 && (voiced[i + 1] ?? Infinity) - at > 380).at(-1);
    return { text, "end of speech left the browser → words in pi (ms)": arrived - last, "of that, browser → listener (ms)": quiet - last, "quiet waited for and last words written (ms)": settled - quiet };
  });
  for (const { text, ...times } of rows) console.log(`${JSON.stringify(times)} ${text}`);
  const share = (some) => some.reduce((sum, one) => sum + one.used, 0) / some.reduce((sum, one) => sum + one.for, 0);
  const speech = (one) => sent.some(([at, loud]) => loud > LOUD && Math.abs(at - one.at) < 400);
  console.log(`The listener's use of a processor (100% is one whole): ${(share(samples) * 100).toFixed(0)}% over ${(samples.reduce((sum, one) => sum + one.for, 0) / 1000).toFixed(0)} s; while there is speech ${(share(samples.filter(speech)) * 100).toFixed(0)}%, in the quiet between ${(share(samples.filter((one) => !speech(one))) * 100).toFixed(0)}%`);
  console.log(`Its memory: ${/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))[1] >> 10} MB`);
} finally {
  await all.stop();
}
process.exit(0);
