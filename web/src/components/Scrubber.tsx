"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLast, Pause, Play } from "lucide-react";
import type { Timeline } from "@/lib/timeline";

type Props = {
  timeline: Timeline;
  replaying: boolean;
  /** Work is under way: the playhead pulses where the next state will land. */
  busy: boolean;
  onScrub: (index: number) => void;
  onReplay: () => void;
  onStopReplay: () => void;
  /** Clear the session and start a new design. */
  /** Clears everything and starts again. Not offered for a file of a real project. */
  onNew?: () => void;
};

const MAX_TICKS = 160;

/** History as a video scrubber: drag it, step it with the arrow keys, or play it. */
export function Scrubber({ timeline, replaying, busy, onScrub, onReplay, onStopReplay, onNew }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    if (!confirming) return;
    // Left alone, the question goes away again.
    const timer = setTimeout(() => setConfirming(false), 5000);
    return () => clearTimeout(timer);
  }, [confirming]);
  const count = timeline.states.length;
  const last = Math.max(count - 1, 1);
  const state = timeline.states[timeline.view];
  const percent = (timeline.view / last) * 100;

  const indexAt = (clientX: number) => {
    const rect = track.current!.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.round(ratio * (count - 1));
  };

  const pulsing = busy && !dragging && !replaying && timeline.following;

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={replaying ? onStopReplay : onReplay}
        disabled={count < 2}
        aria-label={replaying ? "Stop replay" : "Replay from the start"}
        title={replaying ? "Stop replay" : "Replay from the start"}
        className="grid size-7 shrink-0 place-items-center rounded-full text-neutral-600 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white disabled:opacity-30"
      >
        {replaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}
      </button>

      <div
        ref={track}
        role="slider"
        tabIndex={0}
        aria-label="History"
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={timeline.view + 1}
        aria-valuetext={state ? `${state.label}, ${timeline.view + 1} of ${count}` : undefined}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          setDragging(true);
          onScrub(indexAt(event.clientX));
        }}
        onPointerMove={(event) => {
          if (dragging) onScrub(indexAt(event.clientX));
        }}
        onPointerUp={() => setDragging(false)}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") onScrub(timeline.view - 1);
          else if (event.key === "ArrowRight") onScrub(timeline.view + 1);
          else if (event.key === "Home") onScrub(0);
          else if (event.key === "End") onScrub(count - 1);
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
        className="relative h-7 flex-1 cursor-pointer touch-none select-none rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white"
      >
        <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-black/10 dark:bg-white/15" />
        <div
          className="absolute left-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-neutral-900 dark:bg-white"
          style={{ width: `${percent}%` }}
        />
        {count <= MAX_TICKS &&
          timeline.states.map((s, index) => (
            <div
              key={s.id}
              className={`absolute top-1/2 h-2 w-px -translate-y-1/2 ${
                index <= timeline.view ? "bg-neutral-900 dark:bg-white" : "bg-black/25 dark:bg-white/30"
              } ${s.kind === "jump" ? "opacity-40" : ""}`}
              style={{ left: `${(index / last) * 100}%` }}
            />
          ))}
        <div
          className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${percent}%` }}
        >
          {pulsing && (
            <span className="absolute inset-0 animate-ping rounded-full bg-neutral-900/40 dark:bg-white/40 motion-reduce:hidden" />
          )}
          <span className="relative block size-3 rounded-full bg-neutral-900 dark:bg-white shadow ring-2 ring-white dark:ring-neutral-900" />
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-1">
        {!timeline.following && !replaying && (
          <button
            type="button"
            onClick={() => onScrub(count - 1)}
            aria-label="Go to the latest state"
            title="Latest (End)"
            className="grid size-6 place-items-center rounded-full text-neutral-900 dark:text-neutral-100 hover:bg-black/5 dark:hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white"
          >
            <ChevronLast size={15} />
          </button>
        )}
        {onNew && (
          <>
            {/* Starting over lives here, out of the way. It asks once more before clearing. */}
            {confirming ? (
              <button
                type="button"
                onClick={onNew}
                title="This clears the design and its history"
                className="h-7 rounded-full bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600"
              >
                Clear everything
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className="h-7 rounded-full bg-black/5 dark:bg-white/10 px-3 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-black/10 dark:hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white"
              >
                Start new
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
