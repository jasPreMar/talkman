"use client";

// A starting point for Pablo's toolbar: it lies over the page, at the bottom, in the centre.
import { useState } from "react";

const BUTTONS = ["Point", "Mute", "Undo"];

export function Toolbar({ position = "bottom-4" }: { position?: string }) {
  const [muted, setMuted] = useState(false);
  const [undone, setUndone] = useState(0);
  const buttons = undone > 0 ? [...BUTTONS, "Redo"] : BUTTONS;
  const click = (name: string) => {
    if (name === "Mute") setMuted((m) => !m);
    if (name === "Undo") setUndone((n) => n + 1);
    if (name === "Redo") setUndone((n) => Math.max(0, n - 1));
  };
  return (
    <div className={`fixed ${position} left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full bg-white/90 p-1 text-sm text-neutral-900 shadow-sm shadow-black/5 ring-1 ring-black/10 dark:bg-neutral-900/90 dark:text-white dark:ring-white/10`}>
      <span className="group relative flex items-center self-stretch pl-3 pr-2">
        <span aria-label="Pablo: Listening" className="size-2 rounded-full bg-green-500" />
        <span role="tooltip" className="pointer-events-none absolute bottom-full left-1 mb-2 whitespace-nowrap rounded-md bg-neutral-900 px-2 py-1 text-xs text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100 dark:bg-white dark:text-neutral-900">
          Listening
        </span>
      </span>
      <span className="h-4 w-px bg-black/15 dark:bg-white/20" />
      {buttons.map((name) => (
        <span key={name} className="flex items-center gap-1">
        {name === "Undo" && <span className="h-4 w-px bg-black/15 dark:bg-white/20" />}
        <button type="button" onClick={() => click(name)} aria-pressed={name === "Mute" ? muted : undefined} className="cursor-pointer rounded-full px-2 py-1.5 text-neutral-900/70 hover:bg-black/10 hover:text-neutral-900 active:bg-black/15 dark:text-white/80 dark:hover:bg-white/15 dark:hover:text-white dark:active:bg-white/25">
          {name === "Undo" || name === "Redo" ? (
            <svg aria-label={name} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`size-4 ${name === "Redo" ? "-scale-x-100" : ""}`}>
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            </svg>
          ) : name === "Point" ? (
            <svg aria-label="Point" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M4 3l7 17 2.5-7.5L21 10z" />
            </svg>
          ) : name === "Draw" ? (
            <svg aria-label="Draw" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
            </svg>
          ) : name === "Text" ? (
            <svg aria-label="Text" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M5 5h14" />
              <path d="M12 5v15" />
            </svg>
          ) : name === "Mute" ? (
            <svg aria-label={muted ? "Unmute" : "Mute"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`size-4 ${muted ? "text-red-500" : ""}`}>
              <rect x="9" y="2" width="6" height="12" rx="3" />
              <path d="M5 10v1a7 7 0 0 0 14 0v-1" />
              <path d="M12 18v4" />
              {muted && <path d="M3 3l18 18" />}
            </svg>
          ) : (
            name
          )}
        </button>
        </span>
      ))}
    </div>
  );
}
