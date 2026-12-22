// The listening itself, in a thread of its own so that pi's screen never waits on it: the microphone, the model
// on this machine that turns sound into words, and the end of each stretch (stretch.mjs).
//
// What it hears is the microphone, or a recording played in its place (`file`), or what a program writes to its
// output (`program`): that is how the computer's own sound is heard, through the tap in tap/. The microphone
// itself may be a program's output too (`micProgram`), as when the person's is on another machine and their
// sound comes over a line: it is started and stopped where a real microphone is opened and closed.
//
// It is told { kind: "stop" }: the sound is let go and the thread ends by itself, between one piece
// of sound and the next. Ended from outside in the middle of a piece, the model can bring the whole of pi down.
// And { kind: "pause" } and { kind: "resume" }, for when another pi is the one that hears: paused, the sound
// stays open, so that hearing again is at once, but none of it is turned into words, and what was half heard
// is dropped. And { kind: "rest" } and { kind: "wake" }: resting, the microphone is closed, and opened again on
// waking, so that the machine shows it is not in use while nobody hears; the model stays loaded. And
// { kind: "device", id }: the microphone is opened again, that one (null is the machine's own choice).
//
// It says:
//   { kind: "ready" }                    the microphone is open and the model loaded
//   { kind: "words", text }              the words so far of the stretch being spoken
//   { kind: "settled", text, times }     a stretch is over: these are its words
//   { kind: "failed", why, detail }      it cannot listen. why: "packages" | "model" | "microphone" | "silent" | "program"
//   { kind: "over" }                     a recording played in place of the microphone has run out
//   { kind: "resting", on }              the microphone was closed for a rest, or opened again
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { pieces } from "./pieces.mjs";
import { stretches } from "./stretch.mjs";

// Only what is used here of the two packages that hear, so that the check needs neither of them.
/**
 * @typedef {{ acceptWaveform(wave: { sampleRate: number, samples: Float32Array }): void }} Stream
 * @typedef {{ createStream(): Stream, isReady(stream: Stream): boolean, decode(stream: Stream): void, getResult(stream: Stream): { text: string }, reset(stream: Stream): void }} OnlineRecognizer
 * @typedef {{ OnlineRecognizer: new (config: object) => OnlineRecognizer, readWave(path: string): { sampleRate: number, samples: Float32Array } }} Sherpa
 * @typedef {{ on(event: "data", listener: (chunk: Buffer) => void): void, on(event: "error", listener: (error: Error) => void): void, stop(): void }} Microphone
 * @typedef {{ Microphone: (new (options: object) => Microphone) & { devices(): unknown } }} Decibri
 * @typedef {(pcm: Int16Array) => void} Hear
 */

const RATE = 16000;
const PIECE = 1280; // 80 ms
const { model, file, program, micProgram, quietMs, level } = workerData;
const require = createRequire(import.meta.url);
/** This runs only as a thread, which always has a parent. */
const parent = /** @type {import("node:worker_threads").MessagePort} */ (parentPort);
/** @param {{ kind: string, [more: string]: unknown }} message */
const say = (message) => parent.postMessage(message);

/** What lets go of the sound: the microphone closed, the program stopped. @type {(() => void)[]} */
const lettingGo = [];
let stopped = false;
/** Paused from the start when told so, and whenever told since. */
let paused = workerData.paused === true;
/** Resting: the microphone is closed for now. */
let resting = false;
/** The microphone asked for, by its id; none is the machine's own choice. @type {string | undefined} */
let device = workerData.device;
/** What drops a half-heard stretch, once there is something that hears. */
let letGo = () => {};
/** What opens the microphone again, and what closes it, once there is one. */
let reopen = () => {};
let close = () => {};
parent.on("message", (/** @type {{ kind?: string, id?: string | null } | null} */ told) => {
  if (told?.kind === "pause" || told?.kind === "resume") {
    paused = told.kind === "pause";
    if (paused) letGo();
    return;
  }
  if ((told?.kind === "rest" || told?.kind === "wake") && !stopped) {
    if ((told.kind === "rest") === resting) return;
    resting = told.kind === "rest";
    letGo();
    // With the microphone closed nothing else keeps this thread going: being told things does, until it wakes.
    if (resting) parent.ref();
    else parent.unref();
    if (resting) close();
    else reopen();
    return say({ kind: "resting", on: resting });
  }
  if (told?.kind === "device" && !stopped) {
    device = told.id ?? undefined;
    if (!resting) {
      close();
      reopen();
    }
    return;
  }
  if (told?.kind !== "stop" || stopped) return;
  stopped = true;
  for (const letGo of lettingGo) {
    try {
      letGo();
    } catch {}
  }
  setImmediate(() => process.exit(0));
});
// Being listened to does not by itself keep this thread going: a recording that has run out ends it as before.
parent.unref();

/**
 * @param {string} name
 * @returns {unknown}
 */
function load(name) {
  try {
    return require(name);
  } catch (error) {
    say({ kind: "failed", why: "packages", detail: String(/** @type {Error} */ (error).message).split("\n")[0] });
    return null;
  }
}

/**
 * The model in a folder, as stretch.mjs wants it. Any streaming model sherpa-onnx can read as three parts.
 * @param {Sherpa} sherpa
 * @param {string} folder
 * @returns {import("./stretch.mjs").Recognizer | null}
 */
function recognizerIn(sherpa, folder) {
  const files = existsSync(join(folder, "tokens.txt")) ? readdirSync(folder) : [];
  /** @param {string} name */
  const part = (name) => files.find((f) => f.startsWith(name) && f.endsWith(".int8.onnx")) ?? files.find((f) => f.startsWith(name) && f.endsWith(".onnx"));
  const encoder = part("encoder");
  const decoder = part("decoder");
  const joiner = part("joiner");
  if (!encoder || !decoder || !joiner) return null;
  const recognizer = new sherpa.OnlineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: join(folder, encoder), decoder: join(folder, decoder), joiner: join(folder, joiner) },
      tokens: join(folder, "tokens.txt"),
      numThreads: 2,
      provider: "cpu",
    },
    enableEndpoint: false,
  });
  let stream = recognizer.createStream();
  return {
    accept(samples) {
      stream.acceptWaveform({ sampleRate: RATE, samples });
      while (recognizer.isReady(stream)) recognizer.decode(stream);
    },
    text: () => recognizer.getResult(stream).text.trim(),
    // Reset, a stream still holds the sound the model has not come to yet: let go in the middle of a word, that
    // would be heard at the start of what is said next. So then it is given a stream with nothing in it.
    reset(dropped) {
      if (dropped) stream = recognizer.createStream();
      else recognizer.reset(stream);
    },
  };
}

/**
 * Plays a recording at the speed it was spoken, in place of the microphone, with quiet after it.
 * @param {Sherpa} sherpa
 * @param {string} path
 * @param {Hear} hear
 */
async function play(sherpa, path, hear) {
  const wave = sherpa.readWave(path);
  if (wave.sampleRate !== RATE) throw new Error(`The recording must be ${RATE} Hz, and this one is ${wave.sampleRate}.`);
  const total = wave.samples.length + RATE * 1.5;
  const start = performance.now();
  for (let at = 0; at < total; at += PIECE) {
    const due = start + ((at + PIECE) / RATE) * 1000; // a piece exists only once it has been spoken
    const wait = due - performance.now();
    if (wait > 0) await new Promise((done) => setTimeout(done, wait));
    const pcm = new Int16Array(PIECE);
    for (let i = 0; i < PIECE && at + i < wave.samples.length; i++) pcm[i] = Math.max(-1, Math.min(1, wave.samples[at + i])) * 32767;
    hear(pcm);
  }
  say({ kind: "over" });
}

/**
 * @param {Decibri} decibri
 * @param {Hear} hear
 * @returns {void}
 */
function microphone(decibri, hear) {
  /** @type {Microphone} */
  let mic;
  try {
    // The microphone asked for, by the name it is known by on this machine; with none asked for, the machine's own choice.
    mic = new decibri.Microphone({ sampleRate: RATE, channels: 1, framesPerBuffer: PIECE, ...(device ? { device: { id: device } } : {}) });
  } catch (error) {
    return say({ kind: "failed", why: "microphone", detail: /** @type {Error} */ (error).message });
  }
  // Closed for a rest, or to open another: what it still sends is not heard, and it says nothing more.
  let shut = false;
  close = () => {
    shut = true;
    clearTimeout(quiet);
    try {
      mic.stop();
    } catch {}
  };
  reopen = () => microphone(decibri, hear);
  // A terminal that may not use the microphone is given no sound, or sound that is nothing but zeros.
  let pieces = 0;
  let anything = false;
  mic.on("data", (chunk) => {
    if (shut) return;
    const pcm = new Int16Array(chunk.buffer, chunk.byteOffset, chunk.length >> 1);
    pieces++;
    if (!anything) anything = pcm.some((sample) => sample !== 0);
    hear(pcm);
  });
  mic.on("error", (error) => stopped || shut || say({ kind: "failed", why: "microphone", detail: error.message }));
  lettingGo.push(() => mic.stop());
  const quiet = setTimeout(() => {
    if (shut || stopped) return;
    if (pieces === 0 || !anything) say({ kind: "failed", why: "silent", detail: pieces === 0 ? "no sound arrived" : "only silence arrived" });
  }, 4000);
}

/**
 * Runs a program and hears what it writes to its output. Quiet from it is no trouble: the computer is often
 * playing nothing. The program is stopped when this thread is, and for a rest. `why` is what kind of trouble it
 * is when it cannot go on.
 * @param {string} path
 * @param {Hear} hear
 * @param {"program" | "microphone"} why
 */
function output(path, hear, why) {
  let said = "";
  const child = spawn(path, [], { stdio: ["ignore", "pipe", "pipe"] });
  // Stopped for a rest: what it still writes is not heard, and that it ends is no trouble.
  let shut = false;
  close = () => {
    shut = true;
    child.kill();
  };
  reopen = () => output(path, hear, why);
  const cut = pieces(PIECE, hear);
  child.stdout.on("data", (bytes) => shut || cut(bytes));
  child.stderr.on("data", (words) => (said = `${said}${words}`.slice(-400)));
  child.on("error", (error) => shut || say({ kind: "failed", why, detail: error.message }));
  // Not before all it said has been read: its last words are why it ended.
  child.on("close", (code) => stopped || shut || say({ kind: "failed", why, detail: said.trim() || `it stopped (${code})` }));
}

const sherpa = /** @type {Sherpa | null} */ (load("sherpa-onnx-node"));
const decibri = /** @type {Decibri | null} */ (sherpa && !file && !program && !micProgram ? load("decibri") : null);
if (sherpa && (file || program || micProgram || decibri)) {
  const recognizer = recognizerIn(sherpa, model);
  if (!recognizer) {
    say({ kind: "failed", why: "model", detail: model });
  } else {
    const taken = stretches({
      recognizer,
      quietMs,
      level,
      rate: RATE,
      onWords: (text) => say({ kind: "words", text }),
      onSettled: (text, times) => say({ kind: "settled", text, times }),
    });
    letGo = () => taken.letGo();
    /** Nothing more is heard once this has been told to stop, and nothing while it is paused. */
    /** @type {Hear} */
    const hear = (pcm) => stopped || paused || resting || taken(pcm);
    say({ kind: "ready" });
    // The microphones there are, for whoever wants to choose: those that can be asked for by a name that lasts.
    if (!program && !micProgram) {
      try {
        const list = process.env.TALKMAN_VOICE_MICS ? JSON.parse(process.env.TALKMAN_VOICE_MICS) : decibri ? decibri.Microphone.devices() : null;
        if (Array.isArray(list)) say({ kind: "devices", list: list.filter((one) => one && one.id && one.name).map((one) => ({ id: String(one.id), name: String(one.name), isDefault: one.isDefault === true })) });
      } catch {
        // None can be said: the machine's own choice is used.
      }
    }
    if (program || micProgram) {
      // However often it was started again, the one that runs now is stopped with this thread.
      lettingGo.push(() => close());
      process.on("exit", () => close());
    }
    if (program) output(program, hear, "program");
    else if (micProgram) output(micProgram, hear, "microphone");
    else if (file) play(sherpa, file, hear).catch((error) => say({ kind: "failed", why: "microphone", detail: error.message }));
    else if (decibri) microphone(decibri, hear);
  }
}
