"use client";

import { useEffect, useState } from "react";
import type { Caption } from "@/lib/usePablo";

type Props = {
  captions: Caption[];
  /** While looking at the past: the words that caused the state on screen. */
  cause: string | null;
  /** What those words turned into: a state's name, or the work under way. */
  result: { text: string; working: boolean; detail?: string } | null;
};

const VISIBLE_MS = 6000;
/** About two lines of the bubble. Older words drop off the front. */
const MAX_CHARS = 110;

/**
 * The designer's own words, as a speech bubble rising from the bar, with what
 * they became tagged beneath it. It appears while they speak and goes away.
 */
export function Captions({ captions, cause, result }: Props) {
  // Starts at 0 so nothing time-dependent is read during prerender.
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (captions.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [captions.length]);

  const live = captions.filter((c) => now - c.at < VISIBLE_MS).slice(-3);
  let lines = cause !== null ? (cause ? [{ key: "cause", text: cause }] : []) : live;

  // Keep the newest words, drop the oldest.
  while (lines.length > 1 && lines.reduce((n, l) => n + l.text.length + 1, 0) > MAX_CHARS) {
    lines = lines.slice(1);
  }
  const last = lines.at(-1);
  const current = last && last.text.length > MAX_CHARS ? `…${last.text.slice(1 - MAX_CHARS)}` : last?.text;

  if (!current && !result) return null;

  return (
    <div className="flex max-w-[min(34rem,100%)] flex-col items-center gap-1.5">
      {current && (
        <p
          aria-live="off"
          className="relative rounded-2xl border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 px-4 py-2 text-center font-serif text-[15px] italic leading-snug shadow-lg"
        >
          {lines.slice(0, -1).map((line) => (
            <span key={line.key} className="text-neutral-400 dark:text-neutral-500">
              {line.text}{" "}
            </span>
          ))}
          <span className="text-neutral-900 dark:text-neutral-100">{current}</span>
          {/* The tail points down at the bar, where the designer's voice comes from. */}
          <span className="absolute -bottom-[5px] left-1/2 size-2.5 -translate-x-1/2 rotate-45 border-b border-r border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900" />
        </p>
      )}
      {result && (
        <span
          role={result.working ? "status" : undefined}
          title={result.detail || undefined}
          className="max-w-full truncate rounded-md bg-neutral-900 dark:bg-white px-1.5 py-0.5 text-[11px] font-medium leading-4 text-white dark:text-neutral-900 shadow"
        >
          {result.text}
          {result.working && <span className="motion-safe:animate-pulse">…</span>}
        </span>
      )}
    </div>
  );
}
