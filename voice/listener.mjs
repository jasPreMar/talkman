// The listening itself, in a thread of its own so that pi's screen never waits on it: the microphone, the model
// on this machine that turns sound into words, and the end of each stretch (stretch.mjs).
//
// It is told nothing while it runs, and says:
//   { kind: "ready" }                    the microphone is open and the model loaded
//   { kind: "words", text }              the words so far of the stretch being spoken
//   { kind: "settled", text, times }     a stretch is over: these are its words
//   { kind: "failed", why, detail }      it cannot listen. why: "packages" | "model" | "microphone" | "silent"
//   { kind: "over" }                     a recording played in place of the microphone has run out
import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { parentPort, workerData } from "node:worker_threads";
import { stretches } from "./stretch.mjs";

const RATE = 16000;
const PIECE = 1280; // 80 ms
const { model, file, quietMs, level } = workerData;
const require = createRequire(import.meta.url);
const say = (message) => parentPort.postMessage(message);

function load(name) {
  try {
    return require(name);
  } catch (error) {
    say({ kind: "failed", why: "packages", detail: String(error.message).split("\n")[0] });
    return null;
  }
}

/** The model in a folder, as stretch.mjs wants it. Any streaming model sherpa-onnx can read as three parts. */
function recognizerIn(sherpa, folder) {
  const files = existsSync(join(folder, "tokens.txt")) ? readdirSync(folder) : [];
  const part = (name) => files.find((f) => f.startsWith(name) && f.endsWith(".int8.onnx")) ?? files.find((f) => f.startsWith(name) && f.endsWith(".onnx"));
  if (!part("encoder") || !part("decoder") || !part("joiner")) return null;
  const recognizer = new sherpa.OnlineRecognizer({
    featConfig: { sampleRate: RATE, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: join(folder, part("encoder")), decoder: join(folder, part("decoder")), joiner: join(folder, part("joiner")) },
      tokens: join(folder, "tokens.txt"),
      numThreads: 2,
      provider: "cpu",
    },
    enableEndpoint: false,
  });
  const stream = recognizer.createStream();
  return {
    accept(samples) {
      stream.acceptWaveform({ sampleRate: RATE, samples });
      while (recognizer.isReady(stream)) recognizer.decode(stream);
    },
    text: () => recognizer.getResult(stream).text.trim(),
    reset: () => recognizer.reset(stream),
  };
}

/** Plays a recording at the speed it was spoken, in place of the microphone, with quiet after it. */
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

function microphone(decibri, hear) {
  let mic;
  try {
    mic = new decibri.Microphone({ sampleRate: RATE, channels: 1, framesPerBuffer: PIECE });
  } catch (error) {
    return say({ kind: "failed", why: "microphone", detail: error.message });
  }
  // A terminal that may not use the microphone is given no sound, or sound that is nothing but zeros.
  let pieces = 0;
  let anything = false;
  mic.on("data", (chunk) => {
    const pcm = new Int16Array(chunk.buffer, chunk.byteOffset, chunk.length >> 1);
    pieces++;
    if (!anything) anything = pcm.some((sample) => sample !== 0);
    hear(pcm);
  });
  mic.on("error", (error) => say({ kind: "failed", why: "microphone", detail: error.message }));
  setTimeout(() => {
    if (pieces === 0 || !anything) say({ kind: "failed", why: "silent", detail: pieces === 0 ? "no sound arrived" : "only silence arrived" });
  }, 4000);
}

const sherpa = load("sherpa-onnx-node");
const decibri = sherpa && !file ? load("decibri") : null;
if (sherpa && (file || decibri)) {
  const recognizer = recognizerIn(sherpa, model);
  if (!recognizer) {
    say({ kind: "failed", why: "model", detail: model });
  } else {
    const hear = stretches({
      recognizer,
      quietMs,
      level,
      rate: RATE,
      onWords: (text) => say({ kind: "words", text }),
      onSettled: (text, times) => say({ kind: "settled", text, times }),
    });
    say({ kind: "ready" });
    if (file) play(sherpa, file, hear).catch((error) => say({ kind: "failed", why: "microphone", detail: error.message }));
    else microphone(decibri, hear);
  }
}
