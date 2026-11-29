"use client";

import { useEffect, useState } from "react";
import type { Caption } from "@/lib/usePablo";

type Props = {
  captions: Caption[];
  /** While scrubbing or replaying: the words that caused the state on screen. */
  override: string | null;
};

const VISIBLE_MS = 6000;

/** The designer's words, sitting quietly above the design. */
export function Captions({ captions, override }: Props) {
  // Starts at 0 so nothing time-dependent is read during prerender.
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (captions.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [captions.length]);

  const live = captions.filter((c) => now - c.at < VISIBLE_MS).slice(-3);
  const lines = override !== null ? (override ? [{ key: "cause", text: override }] : []) : live;
  if (lines.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-x-0 top-[9vh] z-10 flex justify-center px-6">
      <div
        aria-live="off"
        className="max-w-xl rounded-2xl bg-white/70 px-5 py-2.5 text-center font-serif text-lg italic leading-snug backdrop-blur-md"
      >
        {lines.map((line, index) => (
          <span
            key={line.key}
            className={index === lines.length - 1 ? "text-neutral-900" : "text-neutral-400"}
          >
            {line.text}{" "}
          </span>
        ))}
      </div>
    </div>
  );
}
