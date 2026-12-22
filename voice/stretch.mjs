// Decides when a stretch of speech is over, and hands its words on at that moment.
//
// The model is never asked when a stretch ends. That is decided here, from how loud the sound is: once the voice
// has been quiet for long enough, the stretch is over. A model's words trail the voice, because it waits to hear
// what follows a sound before it writes it. Waiting for real silence to pass through it would cost that time. So
// at the end of a stretch the model is given silence all at once, writes its last words now, and starts afresh.
//
// Nothing here knows where the sound comes from or which model reads it.

/**
 * How loud a piece of sound is, from 0 to 1.
 * @param {ArrayLike<number>} pcm
 */
export function loudness(pcm) {
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) sum += (pcm[i] / 32768) ** 2;
  return Math.sqrt(sum / (pcm.length || 1));
}

/**
 * Gives a function to call with each piece of sound (Int16Array, one channel), in order.
 *
 * `recognizer` has `accept(Float32Array)`, `text()` for the words so far, and `reset()` to start afresh: with
 * `true`, in the middle of what was being said, so that sound not yet turned into words is let go too.
 * `quietMs` is the quiet that ends a stretch, and `level` how loud a piece must be to count as voice.
 * `onWords(text)` is called when the words so far change, and `onSettled(text, times)` when a stretch is over.
 * The function given has `letGo()`, which drops what is half heard.
 * The times are on `now`'s clock: `spoke` the first words, `last` their last change, `quiet` the last voice,
 * `settled` the moment of handing on.
 *
 * @typedef {{ accept(samples: Float32Array): void, text(): string, reset(dropped?: boolean): void }} Recognizer
 * @typedef {{ spoke: number, last: number, quiet: number, settled: number }} Times
 * @typedef {((pcm: Int16Array) => void) & { letGo(): void }} Hear
 * @param {{ recognizer: Recognizer, quietMs?: number, level?: number, flushSeconds?: number, rate?: number, now?: () => number, onWords?: (text: string) => void, onSettled: (text: string, times: Times) => void }} options
 * @returns {Hear}
 */
export function stretches({ recognizer, quietMs = 400, level = 0.015, flushSeconds = 1, rate = 16000, now = Date.now, onWords = () => {}, onSettled }) {
  const hush = new Float32Array(Math.round(rate * flushSeconds));
  let voiced = false; // voice has been heard since the last stretch was handed on
  let lastVoice = 0;
  let text = "";
  let spoke = 0;
  let last = 0;

  /** Lets go of what is half heard, as when no one is to be given it: the next stretch starts clean. */
  hear.letGo = () => {
    recognizer.reset(true);
    voiced = false;
    text = "";
    spoke = 0;
    last = 0;
  };
  return hear;

  /** @param {Int16Array} pcm */
  function hear(pcm) {
    const at = now();
    if (loudness(pcm) > level) {
      voiced = true;
      lastVoice = at;
    }
    const samples = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
    recognizer.accept(samples);
    const heard = recognizer.text();
    if (heard !== text) {
      text = heard;
      if (!spoke) spoke = at;
      last = at;
      if (text) onWords(text);
    }
    if (!voiced || at - lastVoice < quietMs) return;
    recognizer.accept(hush);
    const whole = recognizer.text();
    if (whole !== text) {
      if (!spoke) spoke = at;
      last = at;
    }
    recognizer.reset();
    const times = { spoke, last, quiet: lastVoice, settled: now() };
    voiced = false;
    text = "";
    spoke = 0;
    last = 0;
    if (whole) onSettled(whole, times);
  }
}
