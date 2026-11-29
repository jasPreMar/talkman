"use client";

import { useEffect, useRef } from "react";
import { CornerUpLeft, Wrench, X } from "lucide-react";
import type { LogEntry } from "@/lib/usePablo";
import type { Timeline } from "@/lib/timeline";

type Props = {
  open: boolean;
  log: LogEntry[];
  timeline: Timeline;
  onClose: () => void;
  onJump: (index: number) => void;
};

/** The full record of the session: what was said, and every change it caused. */
export function ChatPanel({ open, log, timeline, onClose, onJump }: Props) {
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) end.current?.scrollIntoView({ block: "end" });
  }, [open, log.length]);

  if (!open) return null;
  const viewedId = timeline.states[timeline.view]?.id;

  return (
    <aside
      aria-label="Session log"
      className="absolute bottom-3 left-3 top-3 z-30 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-black/10 bg-white/90 shadow-[0_8px_30px_rgba(0,0,0,0.12)] backdrop-blur-xl"
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-black/5 pl-4 pr-2">
        <h2 className="text-sm font-semibold text-neutral-900">Session</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Hide the session log"
          className="grid size-8 place-items-center rounded-full text-neutral-500 hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-neutral-900"
        >
          <X size={16} />
        </button>
      </header>

      <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
        {log.length === 0 && (
          <p className="px-1 py-6 text-center text-neutral-500">
            Nothing yet. What you say and every change it causes will appear here.
          </p>
        )}
        {log.map((entry) => {
          if (entry.kind === "user") {
            return (
              <p key={entry.id} className="ml-8 rounded-2xl rounded-br-md bg-neutral-900 px-3 py-2 text-white">
                {entry.text}
              </p>
            );
          }
          if (entry.kind === "say") {
            return (
              <p key={entry.id} className="mr-8 rounded-2xl rounded-bl-md bg-black/5 px-3 py-2 text-neutral-900">
                {entry.text}
              </p>
            );
          }
          if (entry.kind === "note") {
            return (
              <p key={entry.id} className="px-1 text-xs text-neutral-500">
                {entry.text}
              </p>
            );
          }
          const index = timeline.states.findIndex((s) => s.id === entry.stateId);
          const active = entry.stateId === viewedId;
          return (
            <button
              key={entry.id}
              type="button"
              disabled={index < 0}
              onClick={() => onJump(index)}
              className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[13px] focus-visible:outline-2 focus-visible:outline-neutral-900 ${
                active
                  ? "border-neutral-900 bg-white text-neutral-900"
                  : "border-black/10 text-neutral-600 hover:border-black/25 hover:text-neutral-900"
              }`}
            >
              {entry.stateKind === "jump" ? (
                <CornerUpLeft size={13} className="shrink-0 text-neutral-400" />
              ) : entry.stateKind === "repair" ? (
                <Wrench size={13} className="shrink-0 text-neutral-400" />
              ) : (
                <span className="size-1.5 shrink-0 rounded-full bg-current" />
              )}
              <span className="min-w-0 flex-1 truncate">{entry.label}</span>
              <span className="shrink-0 text-xs tabular-nums text-neutral-400">{index + 1}</span>
            </button>
          );
        })}
        <div ref={end} />
      </div>
    </aside>
  );
}
