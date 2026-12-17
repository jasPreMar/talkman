"use client";

import { useEffect, useRef } from "react";

const BARS = 26;
const STEP_MS = 45;
const MAX_HEIGHT = 18;

/**
 * The designer's voice as a scrolling row of bars: the newest moment enters on
 * the right. It sits inside the text box while Talkman is listening, in place of
 * the placeholder. Heights are written straight to the DOM, since they change
 * many times a second and must not re-render anything.
 */
export function Waveform({ track }: { track: MediaStreamTrack | null }) {
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = host.current;
    if (!track || !element) return;
    const AudioContextClass =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    const context = new AudioContextClass();
    // A context made before the page has been interacted with starts paused.
    void context.resume();
    const source = context.createMediaStreamSource(new MediaStream([track]));
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    const levels = new Array<number>(BARS).fill(0);
    const bars = [...element.children] as HTMLElement[];

    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < STEP_MS) return;
      last = now;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) {
        const centered = (sample - 128) / 128;
        sum += centered * centered;
      }
      levels.push(Math.min(1, Math.sqrt(sum / samples.length) * 6));
      levels.shift();
      bars.forEach((bar, i) => {
        bar.style.height = `${Math.max(2, levels[i] * MAX_HEIGHT)}px`;
      });
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      bars.forEach((bar) => {
        bar.style.height = "2px";
      });
      source.disconnect();
      void context.close();
    };
  }, [track]);

  return (
    <div
      ref={host}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center gap-[3px] text-neutral-800 dark:text-neutral-200"
    >
      {Array.from({ length: BARS }, (_, i) => (
        <span key={i} className="w-[2px] rounded-full bg-current" style={{ height: 2 }} />
      ))}
    </div>
  );
}
