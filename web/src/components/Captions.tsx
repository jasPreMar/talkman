"use client";

import { useEffect, useRef, useState } from "react";
import type { Caption } from "@/lib/usePablo";

type Props = {
  captions: Caption[];
  /** While looking at the past: the words that caused the state on screen. */
  cause: string | null;
  /** What those words turned into: a state's name, or the work under way. */
  result: { text: string; working: boolean; detail?: string } | null;
};

const VISIBLE_MS = 6000;
/** Rough width of one italic character, for fitting the newest words on the line. */
const CHAR_PX = 7.4;
const LABEL_CHAR_PX = 6.6;

/**
 * One quiet line in Pablo's own bar: what the designer said, then what it
 * became. It never sits on the design, whatever the design is.
 */
export function Captions({ captions, cause, result }: Props) {
  // Starts at 0 so nothing time-dependent is read during prerender.
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (captions.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [captions.length]);

  // The line shows the newest words, so it needs to know how many fit.
  const line = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  useEffect(() => {
    const element = line.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const labelWidth = result ? Math.min(width * 0.45, result.text.length * LABEL_CHAR_PX + 28) : 0;
  const maxChars = Math.max(12, Math.floor((width - labelWidth) / CHAR_PX));

  const live = captions.filter((c) => now - c.at < VISIBLE_MS).slice(-3);
  let lines = cause !== null ? (cause ? [{ key: "cause", text: cause }] : []) : live;

  // One line only: keep the newest words, drop the oldest.
  while (lines.length > 1 && lines.reduce((n, l) => n + l.text.length + 1, 0) > maxChars) {
    lines = lines.slice(1);
  }
  const last = lines.at(-1);
  const current = last && last.text.length > maxChars ? `…${last.text.slice(1 - maxChars)}` : last?.text;

  return (
    <div ref={line} className="flex h-6 items-center justify-center gap-2">
      <p aria-live="off" className="min-w-0 truncate font-serif text-[15px] italic leading-6">
        {lines.slice(0, -1).map((line) => (
          <span key={line.key} className="text-neutral-400">
            {line.text}{" "}
          </span>
        ))}
        {current && <span className="text-neutral-900">{current}</span>}
      </p>
      {result && (
        <span
          role={result.working ? "status" : undefined}
          title={result.detail || undefined}
          className="max-w-[45%] shrink-0 truncate rounded-md bg-neutral-900 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-white"
        >
          {result.text}
          {result.working && <span className="motion-safe:animate-pulse">…</span>}
        </span>
      )}
    </div>
  );
}
