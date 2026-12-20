// A stand-in for listener.mjs, for the tests: the same messages, with no microphone and no model. What it
// "hears" is written to a file by the test, one line of JSON for each stretch ({ "text": "make it red" }); with
// "partial": true beside the text only the words so far are said, and the stretch is not over; a line with
// "end": true ends it, as a thread can end by itself. What it does is
// written to another file, so a test can see whether it is paused, resting, or on which microphone.
//
// TALKMAN_STANDIN_DIR names the folder of both. The microphone's are `said` and `state.json`; for a program
// (what the computer plays), `said-computer` and `state-computer.json`. Each start of it adds a line to
// `starts` (or `starts-computer`). With TALKMAN_STANDIN_FAIL it fails at once, with that as its `why`.
//
// It is run in place of listener.mjs where TALKMAN_VOICE_LISTENER names it.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";

// Outside a thread, as when the test runner finds it among the tests, it does nothing.
if (parentPort) run();

function run() {
  const dir = process.env.TALKMAN_STANDIN_DIR;
  const own = workerData.program ? "-computer" : "";
  const say = (message) => parentPort.postMessage(message);
  const state = { paused: workerData.paused === true, resting: false, device: workerData.device ?? null, program: workerData.program ?? null, stopped: false, dropped: [] };
  const write = () => dir && writeFileSync(join(dir, `state${own}.json`), JSON.stringify(state));

  if (dir) appendFileSync(join(dir, `starts${own}`), `${Date.now()}\n`);
  write();

  parentPort.on("message", (told) => {
    if (told?.kind === "pause" || told?.kind === "resume") state.paused = told.kind === "pause";
    if (told?.kind === "rest" || told?.kind === "wake") state.resting = told.kind === "rest";
    if (told?.kind === "rest" || told?.kind === "wake") say({ kind: "resting", on: state.resting });
    if (told?.kind === "device") state.device = told.id ?? null;
    if (told?.kind === "stop") {
      state.stopped = true;
      write();
      return setImmediate(() => process.exit(0));
    }
    write();
  });
  parentPort.unref();

  if (process.env.TALKMAN_STANDIN_FAIL) {
    say({ kind: "failed", why: process.env.TALKMAN_STANDIN_FAIL, detail: "the stand-in was told to fail" });
  } else {
    say({ kind: "ready" });
    if (!workerData.program && process.env.TALKMAN_VOICE_MICS) say({ kind: "devices", list: JSON.parse(process.env.TALKMAN_VOICE_MICS) });
    // Each new line of the file is a stretch said: heard whole unless paused or resting. One started again goes on
    // from where the last stopped reading, as a microphone hears nothing from before it was opened.
    const mark = dir && join(dir, `read${own}`);
    let read = mark && existsSync(mark) ? Number(readFileSync(mark, "utf8")) : 0;
    const said = dir && join(dir, `said${own}`);
    const look = setInterval(() => {
      if (!said || !existsSync(said)) return;
      const all = readFileSync(said, "utf8");
      if (all.length <= read) return;
      const fresh = all.slice(read);
      const end = fresh.lastIndexOf("\n");
      if (end < 0) return;
      read += end + 1;
      writeFileSync(mark, String(read));
      for (const line of fresh.slice(0, end).split("\n").filter(Boolean)) {
        const { text, partial, end: ends } = JSON.parse(line);
        // Told to end, it ends by itself, as a thread that hears can.
        if (ends) process.exit(0);
        if (state.stopped || state.paused || state.resting) {
          state.dropped.push(text);
          write();
          continue;
        }
        const at = Date.now();
        say({ kind: "words", text });
        if (partial) continue;
        say({ kind: "settled", text, times: { spoke: at, last: at, quiet: at, settled: Date.now() } });
      }
    }, 20);
    look.unref();
    // Kept going while it is wanted: the thread is ended by stop.
    setInterval(() => {}, 1 << 30);
  }
}
