"use client";

import { useEffect, useRef, useState } from "react";
import type { Caption } from "@/lib/useTalkman";
import { TALK_POINTER } from "../../frame/cursors";

type Props = {
  captions: Caption[];
  /** Where the design's frame is on the page: the pointer's place inside it is reported relative to it. */
  canvas: () => DOMRect | undefined;
  /** Registers for the pointer's place inside the design's frame. */
  onFrameCursor: (handler: (at: { x: number; y: number } | null) => void) => void;
  /** The microphone is open: Talkman draws the pointer itself, with the voice's glow. */
  talking: boolean;
  /** The pointer over the design was put away for not moving: it points at nothing, and is not drawn. */
  idle: boolean;
};

const VISIBLE_MS = 6000;
/** About three lines of the bubble. Older words drop off the front. */
const MAX_CHARS = 110;
/** The bubble sits down and to the right of the pointer's tip, clear of the pointer itself. */
const OFFSET = { x: 16, y: 20 };
const EDGE = 8;

/**
 * The designer's own words, in a bubble beside their pointer, the way a
 * cursor chat shows who is saying what and where. It appears while they
 * speak and goes away a few seconds after.
 */
export function CursorWords({ captions, canvas, onFrameCursor, talking, idle }: Props) {
  const bubble = useRef<HTMLParagraphElement>(null);
  const pointer = useRef<HTMLDivElement>(null);
  /** Where the pointer was last seen. Null until it has moved at all. */
  const at = useRef<{ x: number; y: number } | null>(null);
  // Starts at 0 so nothing time-dependent is read during prerender.
  const [now, setNow] = useState(0);

  useEffect(() => {
    if (captions.length === 0) return;
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [captions.length]);

  let lines = captions.filter((c) => now - c.at < VISIBLE_MS).slice(-3);
  // Keep the newest words, drop the oldest.
  while (lines.length > 1 && lines.reduce((n, l) => n + l.text.length + 1, 0) > MAX_CHARS) lines = lines.slice(1);
  const last = lines.at(-1);
  const current = last && last.text.length > MAX_CHARS ? `…${last.text.slice(1 - MAX_CHARS)}` : last?.text;

  useEffect(() => {
    const place = () => {
      if (pointer.current) {
        const tip = at.current;
        pointer.current.style.visibility = tip ? "visible" : "hidden";
        if (tip) pointer.current.style.transform = `translate(${tip.x - TALK_POINTER.x}px, ${tip.y - TALK_POINTER.y}px)`;
      }
      const element = bubble.current;
      if (!element) return;
      // Before the pointer has been seen anywhere, the words sit above the toolbar.
      const point = at.current ?? { x: window.innerWidth / 2 - element.offsetWidth / 2 - OFFSET.x, y: window.innerHeight - 150 };
      const x = Math.max(EDGE, Math.min(point.x + OFFSET.x, window.innerWidth - element.offsetWidth - EDGE));
      const y = Math.max(EDGE, Math.min(point.y + OFFSET.y, window.innerHeight - element.offsetHeight - EDGE));
      element.style.transform = `translate(${x}px, ${y}px)`;
    };
    const onMove = (event: PointerEvent) => {
      at.current = { x: event.clientX, y: event.clientY };
      place();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    // Over the design the pointer belongs to the design's frame, which says where it is.
    onFrameCursor((inFrame) => {
      const frame = canvas();
      if (!inFrame || !frame) return;
      at.current = { x: frame.left + inFrame.x, y: frame.top + inFrame.y };
      place();
    });
    place();
    return () => {
      window.removeEventListener("pointermove", onMove);
      onFrameCursor(() => {});
    };
    // Placed again whenever the words change, since the bubble's size changes with them.
  }, [canvas, onFrameCursor, current, lines.length, talking, idle]);

  return (
    <>
      {talking && !idle && (
        <div ref={pointer} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 z-40 size-8 will-change-transform">
          {/* The glow of a voice, around the pointer's tip. */}
          <span
            className="absolute left-0 top-0 size-7 -translate-x-1/4 -translate-y-1/4 rounded-full opacity-30 motion-safe:animate-ping"
            style={{ background: TALK_POINTER.colour }}
          />
          <span
            className="absolute left-0 top-0 size-7 -translate-x-1/4 -translate-y-1/4 rounded-full opacity-20"
            style={{ background: TALK_POINTER.colour }}
          />
          {/* eslint-disable-next-line @next/next/no-img-element -- a tiny inline drawing, not a picture to optimise */}
          <img src={TALK_POINTER.src} alt="" width={32} height={32} className="absolute left-0 top-0" />
        </div>
      )}
      {current && (
    <p
      ref={bubble}
      aria-live="off"
      className="pointer-events-none fixed left-0 top-0 z-40 max-w-72 rounded-2xl rounded-tl-sm bg-violet-600 px-3 py-1.5 text-[13px] leading-snug text-white shadow-lg will-change-transform"
    >
      {lines.slice(0, -1).map((line) => (
        <span key={line.key} className="text-white/60">
          {line.text}{" "}
        </span>
      ))}
      {current}
    </p>
      )}
    </>
  );
}
