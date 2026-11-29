"use client";

import { useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { Timeline } from "@/lib/timeline";

type Props = {
  timeline: Timeline;
  replaying: boolean;
  onScrub: (index: number) => void;
  onReplay: () => void;
  onStopReplay: () => void;
};

const MAX_TICKS = 160;

export function Scrubber({ timeline, replaying, onScrub, onReplay, onStopReplay }: Props) {
  const track = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const count = timeline.states.length;
  const last = Math.max(count - 1, 1);
  const state = timeline.states[timeline.view];
  const percent = (timeline.view / last) * 100;

  const indexAt = (clientX: number) => {
    const rect = track.current!.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.round(ratio * (count - 1));
  };

  const showLabel = dragging || replaying || !timeline.following;

  return (
    <div className="flex items-center gap-2 px-1">
      <button
        type="button"
        onClick={replaying ? onStopReplay : onReplay}
        aria-label={replaying ? "Stop replay" : "Replay from the start"}
        className="grid size-7 shrink-0 place-items-center rounded-full text-neutral-600 hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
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
        className="relative h-7 flex-1 cursor-pointer touch-none select-none rounded-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
      >
        <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-black/10" />
        <div
          className="absolute left-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-neutral-900"
          style={{ width: `${percent}%` }}
        />
        {count <= MAX_TICKS &&
          timeline.states.map((s, index) => (
            <div
              key={s.id}
              className={`absolute top-1/2 h-2 w-px -translate-y-1/2 ${
                index <= timeline.view ? "bg-neutral-900" : "bg-black/25"
              } ${s.kind === "jump" ? "opacity-40" : ""}`}
              style={{ left: `${(index / last) * 100}%` }}
            />
          ))}
        <div
          className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-neutral-900 shadow ring-2 ring-white"
          style={{ left: `${percent}%` }}
        />
        {showLabel && state && (
          <div
            className="pointer-events-none absolute bottom-full mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-neutral-900 px-2 py-1 text-xs font-medium text-white shadow"
            style={{ left: `clamp(3rem, ${percent}%, calc(100% - 3rem))` }}
          >
            {state.label}
          </div>
        )}
      </div>

      <div className="w-14 shrink-0 text-right text-xs tabular-nums text-neutral-500">
        {timeline.view + 1} / {count}
      </div>
    </div>
  );
}
