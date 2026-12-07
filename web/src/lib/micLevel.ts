// How loud the microphone has been over the last second or so.
//
// Speech-to-text says nothing of the last second of speech until it has finished a phrase.
// So when the talk key is let go, nothing it has said tells whether words are still on their
// way, and Pablo waits a fixed time in case they are. The microphone knows: it was either
// carrying a voice a moment ago or it was not. This is sent with the letting go and kept
// with the session, so the wait can be set by what happened and not by a guess.

export const LEVEL_STEP_MS = 50;
export const LEVEL_STEPS = 24;
const SAMPLE_MS = 20;
/** Readings further apart than this mean the page was not measuring (a hidden tab is slowed down). */
const STALE_MS = 150;

export type Heard = { at: number; level: number };

/**
 * The loudest the microphone was in each step of `LEVEL_STEP_MS` before `now`, oldest
 * first: 0 is silence and 1 as loud as it gets, to three places.
 */
export function loudest(heard: Heard[], now: number): number[] {
  const levels = new Array<number>(LEVEL_STEPS).fill(0);
  for (const { at, level } of heard) {
    const ago = now - at;
    if (ago < 0 || ago >= LEVEL_STEPS * LEVEL_STEP_MS) continue;
    const step = LEVEL_STEPS - 1 - Math.floor(ago / LEVEL_STEP_MS);
    levels[step] = Math.max(levels[step], Math.round(Math.min(1, Math.max(0, level)) * 1000) / 1000);
  }
  return levels;
}

export type Meter = { recent(): number[]; stop(): void };

/** Listen to how loud a microphone is. `recent` is empty when it could not be measured. */
export function listen(track: MediaStreamTrack): Meter | null {
  try {
    const AudioContextClass =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return null;
    const context = new AudioContextClass();
    // A context made before the page has been interacted with starts paused.
    void context.resume();
    const source = context.createMediaStreamSource(new MediaStream([track]));
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    let heard: Heard[] = [];
    const timer = setInterval(() => {
      analyser.getFloatTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += sample * sample;
      heard.push({ at: performance.now(), level: Math.sqrt(sum / samples.length) });
      if (heard.length > 240) heard = heard.slice(-120);
    }, SAMPLE_MS);
    return {
      recent() {
        const now = performance.now();
        const last = heard.at(-1);
        return last && now - last.at < STALE_MS ? loudest(heard, now) : [];
      },
      stop() {
        clearInterval(timer);
        source.disconnect();
        void context.close();
      },
    };
  } catch {
    // Not being able to measure must never get in the way of talking.
    return null;
  }
}
