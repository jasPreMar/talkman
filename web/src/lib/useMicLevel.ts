"use client";

import { useEffect, type RefObject } from "react";

/**
 * Drives a CSS variable, `--level` from 0 to 1, on an element from the
 * microphone's loudness, so the designer can see they are being heard. It
 * writes to the element directly: this changes many times a second and must
 * not re-render anything.
 */
export function useMicLevel(track: MediaStreamTrack | null, target: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = target.current;
    if (!track || !element) return;

    const AudioContextClass =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;

    const context = new AudioContextClass();
    const source = context.createMediaStreamSource(new MediaStream([track]));
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);

    let frame = 0;
    let level = 0;
    const tick = () => {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) {
        const centered = (sample - 128) / 128;
        sum += centered * centered;
      }
      const loudness = Math.min(1, Math.sqrt(sum / samples.length) * 6);
      // Rise at once, fall gently, so speech reads as movement and not flicker.
      level = loudness > level ? loudness : level * 0.88;
      element.style.setProperty("--level", level.toFixed(3));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      element.style.removeProperty("--level");
      source.disconnect();
      void context.close();
    };
  }, [track, target]);
}
