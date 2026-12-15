"use client";

// A starting point for Pablo's toolbar: it lies over the page, at the bottom, in the centre.
import { useEffect, useRef, useState } from "react";

const BUTTONS = ["Point", "Hand", "Draw", "Mute", "Speaker", "Undo"];

const TIPS: Record<string, [string, string]> = {
  Point: ["Point", "⌥V"],
  Draw: ["Pencil", "⌥P"],
  Hand: ["Inspect", "⌥I"],
  Mute: ["Microphone", "⌥M"],
  Speaker: ["Hear the computer", "⌥C"],
  Undo: ["Undo", "⌘Z"],
  Redo: ["Redo", "⇧⌘Z"],
  Close: ["End Pablo", "⌥Esc"],
};

export function Toolbar({ position = "bottom-4", context = false }: { position?: string; context?: boolean }) {
  const [muted, setMuted] = useState(false);
  const [silent, setSilent] = useState(false);
  const [tool, setTool] = useState<"Point" | "Draw" | "Hand">("Point");
  const drawing = tool === "Draw";
  const pointing = tool === "Point";
  const panning = tool === "Hand";
  const [undone, setUndone] = useState(0);
  const [saved, setSaved] = useState(false);
  const [status, setStatus] = useState(false);
  const buttons = [...(undone > 0 ? [...BUTTONS, "Redo"] : BUTTONS), "Close"];
  const click = (name: string) => {
    if (name === "Mute") setMuted((m) => !m);
    if (name === "Speaker") setSilent((s) => !s);
    if (name === "Draw" || name === "Point" || name === "Hand") setTool(name);
    if (name === "Undo") setUndone((n) => n + 1);
    if (name === "Redo") setUndone((n) => Math.max(0, n - 1));
  };
  // While Option is held the tool is Inspect, and it goes back to the one before when Option is let go.
  const before = useRef<typeof tool | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Alt" && !e.repeat && !e.metaKey && !e.ctrlKey) {
        if (before.current === null) before.current = tool;
        setTool("Hand");
        return;
      }
      if (!e.altKey || e.metaKey || e.ctrlKey) return;
      const name = { KeyL: "Transcript", KeyV: "Point", KeyI: "Hand", KeyP: "Draw", KeyM: "Mute", KeyC: "Speaker" }[e.code];
      if (!name) return;
      e.preventDefault();
      if (name === "Transcript") setStatus((s) => !s);
      else if (name === "Point" || name === "Draw" || name === "Hand") {
        before.current = name;
        setTool(name);
        return;
      } else click(name);
      if (name !== "Point" && name !== "Draw" && name !== "Hand" && before.current !== null) setTool(before.current);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key !== "Alt" || before.current === null) return;
      setTool(before.current);
      before.current = null;
    };
    const blur = () => {
      if (before.current === null) return;
      setTool(before.current);
      before.current = null;
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  });
  return (
    <div className={`fixed ${position} left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full bg-white/90 p-1 text-sm text-neutral-900 shadow-sm shadow-black/5 ring-1 ring-black/10 dark:bg-neutral-900/90 dark:text-white dark:ring-white/10`}>
      <span className="flex self-stretch">
      {status && (
        <div className="absolute bottom-full left-0 right-0 mb-2 overflow-hidden rounded-2xl bg-[#0c0c0c] font-mono text-[11px] leading-relaxed text-neutral-300 shadow-lg ring-1 ring-white/10">
          <div className="flex items-center gap-1.5 border-b border-white/10 px-3 py-1.5 text-neutral-500">
            <span className="size-1.5 rounded-full bg-green-500" />
            pi · pablo
            <button type="button" onClick={() => setStatus(false)} aria-label="Close" className="-mr-1 ml-auto cursor-pointer rounded p-0.5 text-neutral-500 hover:bg-white/10 hover:text-white">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-3">
                <path d="M6 6l12 12" />
                <path d="M18 6 6 18" />
              </svg>
            </button>
          </div>
          <div className="flex flex-col gap-1 px-3 py-2">
            {[
              ["you", "Add a pencil icon"],
              ["pi", "✓ Changed toolbar"],
              ["you", "When I click it, it toggles on"],
              ["pi", "✓ Changed toolbar"],
              ["you", "Make the status dot a button"],
              ["pi", "✓ Changed toolbar"],
            ].map(([who, said], i) => (
              <div key={i} className={who === "you" ? "text-white" : "text-green-400"}>
                {who === "you" && <span className="mr-1.5 text-neutral-500">&gt;</span>}
                {said}
              </div>
            ))}
            <div className="text-white">
              <span className="mr-1.5 text-neutral-500">&gt;</span>
              <span className="inline-block h-3 w-1.5 translate-y-0.5 animate-pulse bg-neutral-300" />
            </div>
          </div>
        </div>
      )}
      <button type="button" onClick={() => setStatus((s) => !s)} aria-expanded={status} aria-label="Pablo: Listening" className={`group relative flex cursor-pointer items-center self-stretch rounded-full px-3 hover:bg-black/10 active:bg-black/15 dark:hover:bg-white/15 dark:active:bg-white/25 ${status ? "bg-black/10 dark:bg-white/15" : ""}`}>
        <span className="size-2 rounded-full bg-green-500" />
        {!status && (
          <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 mb-2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-md bg-green-500 px-2 py-1 text-xs text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
            Listening
            <kbd className="rounded bg-white/20 px-1 font-sans text-[10px] text-white/80">⌥L</kbd>
          </span>
        )}
      </button>
      </span>
      {context && (
        <>
          <span className="flex flex-col px-2 leading-tight">
            <span className="text-[10px] uppercase tracking-wide text-neutral-900/50 dark:text-white/50">Looking at</span>
            <span className="text-xs font-medium">Home page · Profile card</span>
          </span>
          <span className="h-4 w-px bg-black/15 dark:bg-white/20" />
        </>
      )}
      {buttons.map((name) => (
        <span key={name} className={`flex items-center gap-1 ${name === "Point" ? "relative rounded-l-full bg-black/5 dark:bg-white/10" : name === "Hand" ? "-ml-1 bg-black/5 pl-1 dark:bg-white/10" : name === "Draw" ? "-ml-1 rounded-r-full bg-black/5 pl-1 dark:bg-white/10" : ""}`}>
        {name === "Undo" && <span className="h-4 w-px bg-black/15 dark:bg-white/20" />}
        {name === "Point" && (
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 w-8 rounded-full bg-blue-500 transition-transform duration-200 ease-out"
            style={{ transform: `translateX(${["Point", "Hand", "Draw"].indexOf(tool) * 36}px)` }}
          />
        )}
        <span className="group relative flex">
        <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 mb-2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-md bg-neutral-900 px-2 py-1 text-xs text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100 dark:bg-white dark:text-neutral-900">
          {TIPS[name][0]}
          <kbd className="rounded bg-white/15 px-1 font-sans text-[10px] text-white/70 dark:bg-black/10 dark:text-neutral-900/60">{TIPS[name][1]}</kbd>
        </span>
        <button type="button" onClick={() => click(name)} aria-pressed={name === "Mute" ? muted : name === "Speaker" ? silent : name === "Draw" ? drawing : name === "Point" ? pointing : name === "Hand" ? panning : undefined} className={name === "Close" ? "cursor-pointer rounded-full bg-red-500 px-2 py-1.5 text-white hover:bg-red-600 active:bg-red-700" : (name === "Draw" && drawing) || (name === "Point" && pointing) || (name === "Hand" && panning) ? "cursor-pointer rounded-full px-2 py-1.5 text-white transition-colors duration-200" : "cursor-pointer rounded-full px-2 py-1.5 text-neutral-900/70 hover:bg-black/10 hover:text-neutral-900 active:bg-black/15 dark:text-white/80 dark:hover:bg-white/15 dark:hover:text-white dark:active:bg-white/25"}>
          {name === "Undo" || name === "Redo" ? (
            <svg aria-label={name} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`size-4 ${name === "Redo" ? "-scale-x-100" : ""}`}>
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            </svg>
          ) : name === "Close" ? (
            <svg aria-label="Close" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M6 6l12 12" />
              <path d="M18 6 6 18" />
            </svg>
          ) : name === "Point" ? (
            <svg aria-label="Point" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M4 3l7 17 2.5-7.5L21 10z" />
            </svg>
          ) : name === "Draw" ? (
            <svg aria-label="Draw" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
            </svg>
          ) : name === "Hand" ? (
            <svg aria-label="Inspect" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M12.034 12.681a.498.498 0 0 1 .647-.647l9 3.5a.5.5 0 0 1-.033.943l-3.444 1.068a1 1 0 0 0-.66.66l-1.067 3.443a.5.5 0 0 1-.943.033z" />
              <path d="M21 11V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6" />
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
          ) : name === "Speaker" ? (
            <svg aria-label={silent ? "Turn sound on" : "Turn sound off"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`size-4 ${silent ? "text-red-500" : ""}`}>
              <rect x="2" y="3" width="20" height="14" rx="2" />
              <path d="M8 21h8" />
              <path d="M12 17v4" />
              {silent && <path d="M3 3l18 18" />}
            </svg>
          ) : (
            name
          )}
        </button>
        </span>
        </span>
      ))}
      {context && (
        <>
          <span className="h-4 w-px bg-black/15 dark:bg-white/20" />
          <button type="button" onClick={() => setSaved(true)} className="cursor-pointer rounded-full bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-900 dark:hover:bg-white/80">
            {saved ? "Saved" : "Save"}
          </button>
        </>
      )}
    </div>
  );
}
