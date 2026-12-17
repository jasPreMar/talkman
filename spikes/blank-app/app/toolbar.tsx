"use client";

// A starting point for Talkman's toolbar: it lies over the page, at the bottom, in the centre.
import { useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";

const BUTTONS = ["Point", "Hand", "Draw", "Text", "Comment", "Dials", "More", "Mute"];

const PINNABLE = ["Point", "Hand", "Draw", "Text", "Comment"];

// Stand-in for how many steps there are to undo.
const HISTORY = 3;

const ICON_PATHS: Record<string, string[]> = {
  Point: ["M4 3l7 17 2.5-7.5L21 10z"],
  Hand: [
    "M12.034 12.681a.498.498 0 0 1 .647-.647l9 3.5a.5.5 0 0 1-.033.943l-3.444 1.068a1 1 0 0 0-.66.66l-1.067 3.443a.5.5 0 0 1-.943.033z",
    "M21 11V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6",
  ],
  Draw: ["M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"],
  Text: ["M12 4v16", "M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2", "M9 20h6"],
  Comment: ["M7.9 20A9 9 0 1 0 4 16.1L2 22Z"],
};

const TIPS: Record<string, [string, string]> = {
  Point: ["Point", "V"],
  Draw: ["Pencil", "P"],
  Hand: ["Inspect", "I"],
  Text: ["Text", "T"],
  Comment: ["Comment", "C"],
  Dials: ["Dials", "⌥D"],
  More: ["More", "."],
  Mute: ["Microphone", "M"],
  Undo: ["Undo", "⌘Z"],
  Redo: ["Redo", "⇧⌘Z"],
  Close: ["Pause", "Esc"],
};

type Tool = "Point" | "Hand" | "Draw" | "Text" | "Comment";

// The two looks, by the names the real toolbar gives them, and the three shades.
const THEMES: [string, string][] = [["soft", "Humanist"], ["pill", "Cyanic"]];
const SHADES: [string, string][] = [["system", "System"], ["light", "Light"], ["dark", "Dark"]];

const TICK = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

export function Toolbar({ position = "bottom-4", context = false, bar = false, variant = "soft" }: { position?: string; context?: boolean; bar?: boolean; variant?: "soft" | "pill" | "sharp" }) {
  const [muted, setMuted] = useState(false);
  const [silent, setSilent] = useState(false);
  // One of the five tools is always the one in use, as on the real toolbar.
  const [tool, setTool] = useState<Tool>("Point");
  const drawing = tool === "Draw";
  const pointing = tool === "Point";
  const panning = tool === "Hand";
  const textOn = tool === "Text";
  const commentOn = tool === "Comment";
  const [theme, setTheme] = useState<string>(variant);
  const [shade, setShade] = useState("system");
  const [themeOpen, setThemeOpen] = useState(false);
  const [dialsOn, setDialsOn] = useState(false);
  const [dialsPinned, setDialsPinned] = useState(false);
  const [undone, setUndone] = useState(0);
  const [saved, setSaved] = useState(false);
  const [status, setStatus] = useState(false);
  const [menu, setMenu] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // Comment and Dials begin off the toolbar, in the More menu, as on the real one.
  const [pinned, setPinned] = useState<string[]>(PINNABLE.filter((name) => name !== "Comment"));
  const [draft, setDraft] = useState("");
  const [log, setLog] = useState<string[][]>([
    ["you", "Add a pencil icon"],
    ["pi", "✓ Changed toolbar"],
    ["you", "When I click it, it toggles on"],
    ["pi", "✓ Changed toolbar"],
    ["you", "Make the status dot a button"],
    ["pi", "✓ Changed toolbar"],
  ]);
  const send = () => {
    const text = draft.trim();
    if (!text) return;
    setLog((l) => [...l, ["you", text], ["pi", "✓ Changed toolbar"]]);
    setDraft("");
  };
  const [notes, setNotes] = useState<{ id: number; x: number; y: number }[]>([]);
  const MICS = ["MacBook Mic", "USB Mic", "AirPods"];
  const [mic, setMic] = useState(MICS[0]);
  const buttons = [...BUTTONS.filter((b) => (b === "Dials" ? dialsPinned : !PINNABLE.includes(b) || pinned.includes(b))), "Close"];
  // In Cyanic the pinned tools sit in one track with a drop that slides; in Humanist each is a button of its own.
  const track = PINNABLE.filter((g) => pinned.includes(g));
  const grp = theme === "pill" && track.length > 1 ? track : [];
  // As a bar across the top, panels open downward instead of upward.
  const above = bar ? "top-full mt-2" : "bottom-full mb-2";
  const termPos = bar ? "top-full mt-1 left-1/2 w-[28rem] -translate-x-1/2" : "bottom-full left-0 right-0 mb-1";
  const click = (name: string) => {
    if (name === "Mute") {
      setMuted(!muted);
      setSilent(!muted);
    }
    if (name === "More") {
      setMoreOpen((v) => !v);
      setMenu(false);
      setStatus(false);
    }
    if (name === "Dials") setDialsOn((v) => !v);
    if (PINNABLE.includes(name)) setTool(name as Tool);
    if (name === "Undo") setUndone((n) => n + 1);
    if (name === "Redo") setUndone((n) => Math.max(0, n - 1));
  };
  // While Option is held the tool is Inspect, and it goes back to the one before when Option is let go.
  const before = useRef<Tool | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Alt" && !e.repeat && !e.metaKey && !e.ctrlKey) {
        if (before.current === null) before.current = tool;
        setTool("Hand");
        return;
      }
      if (!e.altKey || e.metaKey || e.ctrlKey) return;
      const name = { KeyL: "Transcript", KeyV: "Point", KeyI: "Hand", KeyP: "Draw", KeyT: "Text", KeyC: "Comment", KeyD: "Dials", Period: "More", KeyM: "Mute" }[e.code];
      if (!name) return;
      e.preventDefault();
      if (name === "Transcript") {
        setStatus((s) => !s);
        setMenu(false);
        setMoreOpen(false);
      }
      else if (PINNABLE.includes(name)) {
        before.current = name as Tool;
        setTool(name as Tool);
        return;
      } else click(name);
      if (before.current !== null) setTool(before.current);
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
  // A click outside an open panel closes it.
  useEffect(() => {
    if (!menu && !moreOpen && !status) return;
    const away = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest("[data-menu]")) return;
      setMenu(false);
      setMoreOpen(false);
      setThemeOpen(false);
      setStatus(false);
    };
    window.addEventListener("mousedown", away);
    return () => window.removeEventListener("mousedown", away);
  }, [menu, moreOpen, status]);
  // While Text is on, a click on the page puts a place to type right there.
  useEffect(() => {
    if (!textOn) return;
    const prev = document.body.style.cursor;
    document.body.style.cursor = "text";
    const place = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      if (el.closest("[data-toolbar],[data-note]")) return;
      setNotes((n) => [...n, { id: Date.now(), x: e.clientX, y: e.clientY }]);
    };
    window.addEventListener("click", place);
    return () => {
      document.body.style.cursor = prev;
      window.removeEventListener("click", place);
    };
  }, [textOn]);
  return (
    <>
    {notes.map((n) => (
      <input
        key={n.id}
        data-note
        autoFocus
        placeholder="Type…"
        onBlur={(e) => {
          if (!e.target.value.trim()) setNotes((all) => all.filter((x) => x.id !== n.id));
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" || e.key === "Enter") (e.target as HTMLInputElement).blur();
        }}
        className="fixed z-40 -translate-y-1/2 rounded-md bg-transparent px-1 text-base text-neutral-900 caret-blue-500 outline-none placeholder:text-neutral-400 focus:ring-1 focus:ring-blue-500/60 dark:text-white"
        style={{ left: n.x, top: n.y, width: "16rem" }}
      />
    ))}
    <div data-toolbar data-variant={theme} data-shade={shade} className={`${bar ? "fixed inset-x-0 top-0 items-center rounded-none border-b border-black/10 !shadow-none dark:border-white/10 dark:!shadow-none" : `fixed ${position} left-1/2 -translate-x-1/2 rounded-xl`} z-50 flex flex-col gap-1 bg-white/90 p-1 text-sm text-neutral-900 shadow-[0_0_0_1px_rgba(0,0,0,0.07),0_0_3px_rgba(0,0,0,0.02),0_0_20px_rgba(0,0,0,0.035)] dark:bg-neutral-900/90 dark:text-white dark:shadow-[0_0_0_1px_rgba(255,255,255,0.1),0_0_3px_rgba(0,0,0,0.08),0_0_20px_rgba(0,0,0,0.14)]`}>
      {status && (
        <div data-menu className={`absolute ${termPos} overflow-hidden rounded-xl bg-[#0c0c0c] font-mono text-[11px] leading-relaxed text-neutral-300 shadow-lg ring-1 ring-white/10`}>
          <div className="flex items-center gap-1.5 border-b border-white/10 px-3 py-1.5 text-neutral-500">
            <span className="size-1.5 rounded-full bg-neutral-400" />
            pi · talkman
            <button type="button" onClick={() => setStatus(false)} aria-label="Close" className="-mr-1 ml-auto cursor-pointer rounded-md p-1 text-neutral-500 hover:bg-white/10 hover:text-white">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-3">
                <path d="M6 6l12 12" />
                <path d="M18 6 6 18" />
              </svg>
            </button>
          </div>
          <div className="flex flex-col gap-1 px-3 py-2">
            {log.map(([who, said], i) => (
              <div key={i} className={who === "you" ? "text-white" : "text-green-400"}>
                {who === "you" && <span className="mr-1.5 text-green-400">&gt;</span>}
                {said}
              </div>
            ))}
            <div className="-mx-3 mt-1 flex items-start gap-1.5 border-t border-white/10 px-3 pt-2 text-white">
              <span className="text-green-400">&gt;</span>
              <textarea
                autoFocus
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder="Ask Talkman…"
                className="max-h-20 min-h-4 flex-1 resize-none bg-transparent font-mono text-[11px] leading-relaxed text-white caret-green-400 [caret-shape:block] outline-none placeholder:text-neutral-500"
              />
            </div>
          </div>
        </div>
      )}
      <div className="flex items-center gap-1">
      {/* The handle the toolbar is dragged by. Here it only shows. */}
      <span aria-label="Move" className="flex w-3 cursor-grab items-center justify-center self-stretch text-neutral-900/30 hover:text-neutral-900/60 dark:text-white/30 dark:hover:text-white/60">
        <svg viewBox="0 0 8 14" fill="currentColor" className="h-3.5 w-2">
          {[2, 7, 12].map((y) => [2, 6].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.1" />))}
        </svg>
      </span>
      <span data-menu className="flex self-stretch">
      <button type="button" onClick={() => { setStatus((s) => !s); setMenu(false); setMoreOpen(false); }} aria-expanded={status} aria-label="Talkman" className={`group relative flex cursor-pointer items-center self-stretch rounded-lg px-3 hover:bg-black/10 active:bg-black/15 dark:hover:bg-white/15 dark:active:bg-white/25 ${status ? "bg-black/10 dark:bg-white/15" : ""}`}>
        {/* Grey when ready. The real one goes blue while it hears a voice, amber while pi works, and green for a moment after. */}
        <span className="size-2 rounded-full bg-neutral-400" />
        {!status && (
          <span role="tooltip" className={`pointer-events-none absolute ${above} left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-md bg-neutral-400 px-2 py-1 text-xs text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100`}>
            Talkman
            <kbd className="rounded bg-white/20 px-1 font-sans text-[10px] text-white/80">L</kbd>
          </span>
        )}
      </button>
      </span>
      <span className="h-4 w-px bg-black/15 dark:bg-white/20" />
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
        <span key={name} style={name === grp[0] && grp.length > 1 ? ({ "--n": grp.length } as CSSProperties) : undefined} className={`flex items-center gap-1 ${grp.length > 1 && grp.includes(name) ? `${name === grp[0] ? "relative rounded-l-lg" : "-ml-1 pl-1"} ${name === grp[grp.length - 1] ? "rounded-r-lg" : ""} bg-black/5 dark:bg-white/10` : ""}`}>
        {name === "Mute" && <span className="h-4 w-px bg-black/15 dark:bg-white/20" />}
        {grp.length > 1 && name === grp[0] && (
          <span
            aria-hidden
            className="absolute inset-y-0 left-0 w-8 rounded-lg bg-blue-500 dark:bg-blue-600 transition-transform duration-200 ease-out"
            style={{ transform: `translateX(${grp.indexOf(tool) * 36}px)`, opacity: grp.includes(tool) ? 1 : 0 }}
          />
        )}
        <span className="group relative flex" data-menu={name === "More" ? "" : undefined}>
        <span role="tooltip" className={`pointer-events-none absolute ${above} left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-md bg-neutral-900 px-2 py-1 text-xs text-white opacity-0 shadow-sm transition-opacity group-hover:opacity-100 dark:bg-white dark:text-neutral-900`}>
          {TIPS[name][0]}
          <kbd className="rounded bg-white/15 px-1 font-sans text-[10px] text-white/70 dark:bg-black/10 dark:text-neutral-900/60">{TIPS[name][1]}</kbd>
        </span>
        <button type="button" disabled={name === "Undo" && undone >= HISTORY} onClick={() => click(name)} aria-pressed={name === "Mute" ? muted : name === "Dials" ? dialsOn : PINNABLE.includes(name) ? tool === name : undefined} className={name === "Close" ? (theme === "pill" ? "cursor-pointer rounded-lg bg-red-500 px-2 py-1.5 text-white hover:bg-red-600 active:bg-red-700" : "cursor-pointer rounded-lg bg-black/[0.06] px-2 py-1.5 text-neutral-900/70 hover:bg-black/10 hover:text-neutral-900 active:bg-black/15 dark:bg-white/10 dark:text-white/80 dark:hover:bg-white/15 dark:hover:text-white dark:active:bg-white/25") : grp.includes(name) && tool === name ? "cursor-pointer rounded-lg px-2 py-1.5 text-white transition-colors duration-200" : tool === name || (name === "Dials" && dialsOn) || (name === "Mute" && !muted) ? "cursor-pointer rounded-lg bg-blue-500/15 px-2 py-1.5 text-blue-700 transition-colors duration-200 dark:text-blue-500" : "cursor-pointer rounded-lg px-2 py-1.5 text-neutral-900/70 hover:bg-black/10 hover:text-neutral-900 active:bg-black/15 dark:text-white/80 dark:hover:bg-white/15 dark:hover:text-white dark:active:bg-white/25 disabled:pointer-events-none disabled:opacity-35"}>
          {name === "Undo" || name === "Redo" ? (
            <svg aria-label={name} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`size-4 ${name === "Redo" ? "-scale-x-100" : ""}`}>
              <path d="M9 14 4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            </svg>
          ) : name === "Close" ? (
            <svg aria-label="Pause" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M6 6l12 12" />
              <path d="M18 6 6 18" />
            </svg>
          ) : name === "Point" ? (
            <svg aria-label="Point" viewBox="0 0 24 24" fill={pointing ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M4 3l7 17 2.5-7.5L21 10z" />
            </svg>
          ) : name === "Draw" ? (
            <svg aria-label="Draw" viewBox="0 0 24 24" fill={drawing ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
            </svg>
          ) : name === "Hand" ? (
            <svg aria-label="Inspect" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path fill={panning ? "currentColor" : "none"} d="M12.034 12.681a.498.498 0 0 1 .647-.647l9 3.5a.5.5 0 0 1-.033.943l-3.444 1.068a1 1 0 0 0-.66.66l-1.067 3.443a.5.5 0 0 1-.943.033z" />
              <path d="M21 11V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6" />
            </svg>
          ) : name === "More" ? (
            <svg aria-label="More" viewBox="0 0 24 24" fill="currentColor" stroke="none" className="size-4">
              <circle cx="5" cy="12" r="1.75" />
              <circle cx="12" cy="12" r="1.75" />
              <circle cx="19" cy="12" r="1.75" />
            </svg>
          ) : name === "Comment" ? (
            <svg aria-label="Comment" viewBox="0 0 24 24" fill={commentOn ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z" />
            </svg>
          ) : name === "Text" ? (
            <svg aria-label="Text" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M12 4v16" />
              <path d="M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2" />
              <path d="M9 20h6" />
            </svg>
          ) : name === "Mute" ? (
            <svg aria-label={muted ? "Unmute" : "Mute"} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <rect x="9" y="2" width="6" height="12" rx="3" fill={muted ? "none" : "currentColor"} />
              <path d="M5 10v1a7 7 0 0 0 14 0v-1" />
              <path d="M12 18v4" />
            </svg>
          ) : name === "Dials" ? (
            <svg aria-label="Dials" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4">
              <path d="M4 6h3M11 6h9M4 12h9M17 12h3M4 18h1M9 18h11" />
              {[[9, 6], [15, 12], [7, 18]].map(([cx, cy]) => <circle key={cy} cx={cx} cy={cy} r="2" fill={dialsOn ? "currentColor" : "none"} />)}
            </svg>
          ) : (
            name
          )}
        </button>
        {name === "More" && moreOpen && (
          <div role="menu" className={`absolute ${above} left-1/2 z-50 w-60 -translate-x-1/2 rounded-xl bg-white p-0.5 text-sm text-neutral-900 shadow-[0_0_0_1px_rgba(0,0,0,0.07),0_8px_16px_rgba(0,0,0,0.1)] dark:bg-neutral-900 dark:text-white dark:shadow-[0_0_0_1px_rgba(255,255,255,0.1),0_8px_16px_rgba(0,0,0,0.1)]`}>
            <div className="flex gap-0.5">
              {["Undo", "Redo"].map((a) => (
                <button key={a} type="button" disabled={a === "Redo" ? undone === 0 : undone >= HISTORY} onClick={() => click(a)} className="flex flex-1 cursor-pointer items-center justify-start gap-2 rounded-[10px] px-3 py-1 text-neutral-900 hover:bg-black/5 hover:text-neutral-900 disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent dark:text-white dark:hover:bg-white/10 dark:disabled:hover:bg-transparent">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={`size-4 shrink-0 text-neutral-900/60 dark:text-white/60 ${a === "Redo" ? "-scale-x-100" : ""}`}>
                    <path d="M9 14 4 9l5-5" />
                    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
                  </svg>
                  {a}
                </button>
              ))}
            </div>
            <div className="mx-2 my-1 h-px bg-black/10 dark:bg-white/10" />
            {[...PINNABLE, "Dials"].map((t) => {
              const on = t === "Dials" ? dialsPinned : pinned.includes(t);
              const now = t === "Dials" ? dialsOn : tool === t;
              return (
                <div key={t} className="flex items-center rounded-[10px] hover:bg-black/5 dark:hover:bg-white/10">
                  <button type="button" role={t === "Dials" ? "menuitemcheckbox" : "menuitemradio"} aria-checked={now} onClick={() => { click(t); setMoreOpen(false); }} className="flex flex-1 cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 py-1 text-left">
                    <span className="flex items-center gap-2">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-neutral-900/60 dark:text-white/60">
                        {t === "Dials" ? (
                          <>
                            <path d="M4 6h3M11 6h9M4 12h9M17 12h3M4 18h1M9 18h11" />
                            <circle cx="9" cy="6" r="2" />
                            <circle cx="15" cy="12" r="2" />
                            <circle cx="7" cy="18" r="2" />
                          </>
                        ) : (
                          ICON_PATHS[t].map((d) => <path key={d} d={d} />)
                        )}
                      </svg>
                      {TIPS[t][0]}
                    </span>
                    {now && TICK}
                  </button>
                  <button type="button" aria-label={on ? `Unpin ${TIPS[t][0]}` : `Pin ${TIPS[t][0]}`} aria-pressed={on} onClick={() => (t === "Dials" ? setDialsPinned((v) => !v) : setPinned((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t])))} className={`mr-1 cursor-pointer rounded-lg p-1 ${on ? "text-neutral-700 dark:text-neutral-300" : "text-neutral-900/30 hover:text-neutral-900/70 dark:text-white/30 dark:hover:text-white/70"}`}>
                    <svg viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-3.5">
                      <path d="M12 17v5" />
                      <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" />
                    </svg>
                  </button>
                </div>
              );
            })}
            <div className="mx-2 my-1 h-px bg-black/10 dark:bg-white/10" />
            <div className="relative flex items-center rounded-[10px] hover:bg-black/5 dark:hover:bg-white/10" onMouseEnter={() => setThemeOpen(true)} onMouseLeave={() => setThemeOpen(false)}>
              <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={themeOpen} onClick={() => setThemeOpen(true)} className="flex flex-1 cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 py-1 text-left">
                <span className="flex items-center gap-2">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0 text-neutral-900/60 dark:text-white/60">
                    <path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" />
                    <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
                    <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
                    <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
                    <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
                  </svg>
                  Theme
                </span>
                <span className="whitespace-nowrap text-neutral-900/50 dark:text-white/50">{THEMES.find(([key]) => key === theme)?.[1]}</span>
              </button>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="mr-2 size-3.5 shrink-0 text-neutral-900/40 dark:text-white/40">
                <path d="m9 6 6 6-6 6" />
              </svg>
              {themeOpen && (
                <div role="menu" aria-label="Theme" className="absolute bottom-0 left-full z-50 w-44 rounded-xl bg-white p-0.5 text-sm text-neutral-900 shadow-[0_0_0_1px_rgba(0,0,0,0.07),0_8px_16px_rgba(0,0,0,0.1)] dark:bg-neutral-900 dark:text-white dark:shadow-[0_0_0_1px_rgba(255,255,255,0.1),0_8px_16px_rgba(0,0,0,0.1)]">
                  {THEMES.map(([key, label]) => (
                    <button key={key} type="button" role="menuitemradio" aria-checked={theme === key} onClick={() => setTheme(key)} className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10">
                      {label}
                      {theme === key && TICK}
                    </button>
                  ))}
                  <div className="mx-2 my-1 h-px bg-black/10 dark:bg-white/10" />
                  {SHADES.map(([key, label]) => (
                    <button key={key} type="button" role="menuitemradio" aria-checked={shade === key} onClick={() => setShade(key)} className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10">
                      {label}
                      {shade === key && TICK}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        </span>
        {name === "Mute" && (
          <span data-menu className={`relative flex self-stretch ${menu ? "z-50" : ""}`}>
            {menu && (
              <div role="menu" className={`absolute ${above} left-1/2 z-50 w-52 -translate-x-1/2 rounded-xl bg-white p-0.5 text-sm text-neutral-900 shadow-[0_0_0_1px_rgba(0,0,0,0.07),0_8px_16px_rgba(0,0,0,0.1)] dark:bg-neutral-900 dark:text-white dark:shadow-[0_0_0_1px_rgba(255,255,255,0.1),0_8px_16px_rgba(0,0,0,0.1)]`}>
                <div className="px-3 pb-1 pt-1.5 text-[10px] uppercase tracking-wide text-neutral-900/50 dark:text-white/50">Microphone</div>
                {MICS.map((m) => (
                  <button key={m} type="button" role="menuitemradio" aria-checked={mic === m} onClick={() => setMic(m)} className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10">
                    {m}
                    {mic === m && (
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    )}
                  </button>
                ))}
                <div className="mx-2 my-1 h-px bg-black/10 dark:bg-white/10" />
                <button type="button" role="menuitemcheckbox" aria-checked={!silent} onClick={() => setSilent((s) => !s)} className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10">
                  Computer audio
                  <span className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${!silent ? "bg-blue-500" : "bg-black/20 dark:bg-white/25"}`}>
                    <span className={`size-4 rounded-full bg-white shadow transition-transform ${!silent ? "translate-x-4" : ""}`} />
                  </span>
                </button>
              </div>
            )}
            <button type="button" aria-label="Microphone and computer audio" aria-haspopup="menu" aria-expanded={menu} onClick={() => { setMenu((m) => !m); setMoreOpen(false); setStatus(false); }} className={`-ml-1 flex cursor-pointer items-center rounded-lg px-0.5 text-neutral-900/70 hover:bg-black/10 hover:text-neutral-900 active:bg-black/15 dark:text-white/80 dark:hover:bg-white/15 dark:hover:text-white dark:active:bg-white/25 ${menu ? "bg-black/10 dark:bg-white/15" : ""}`}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-3">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
          </span>
        )}
        </span>
      ))}
      {context && (
        <>
          <span className="h-4 w-px bg-black/15 dark:bg-white/20" />
          <button type="button" onClick={() => setSaved(true)} className="cursor-pointer rounded-lg bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-neutral-700 dark:bg-white dark:text-neutral-900 dark:hover:bg-white/80">
            {saved ? "Saved" : "Save"}
          </button>
        </>
      )}
      </div>
    </div>
    </>
  );
}
