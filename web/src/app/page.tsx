"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { PanelLeft } from "lucide-react";
import { Captions } from "@/components/Captions";
import { ChatPanel } from "@/components/ChatPanel";
import { Dock } from "@/components/Dock";
import { Scrubber } from "@/components/Scrubber";
import { flyWords } from "@/lib/flyWords";
import { usePablo, type Connection } from "@/lib/usePablo";

const CONNECTION_TEXT: Record<Connection, string> = {
  connecting: "Connecting",
  waiting: "Starting the agent",
  ready: "",
  offline: "Reconnecting",
  error: "Could not connect",
};

const SAY_VISIBLE_MS = 7000;
/** Space held this long is "hold to talk"; released sooner, it is a tap. */
const HOLD_MS = 180;
/** Two taps of Space this close together switch continuous listening on or off. */
const DOUBLE_TAP_MS = 350;
/** After Space is released the microphone stays open this long, so the last word is not clipped. */
const RELEASE_TAIL_MS = 250;
/** Quick edits just appear. Only work that takes longer than this is shown as work. */
const SLOW_WORK_MS = 700;
/** How long the name of a change stays up after it lands. */
const LANDED_MS = 1800;

// The design runs model-written code, so it lives on a different origin from
// the tool. Locally that is the other loopback name; anywhere else it falls
// back to an opaque sandboxed origin.
type CanvasFrame = { src: string; sandbox: string };
let cachedCanvas: CanvasFrame | null = null;

function canvasFrame(): CanvasFrame {
  if (cachedCanvas) return cachedCanvas;
  const { protocol, hostname, port } = window.location;
  const other = hostname === "localhost" ? "127.0.0.1" : hostname === "127.0.0.1" ? "localhost" : null;
  cachedCanvas = other
    ? {
        src: `${protocol}//${other}${port ? `:${port}` : ""}/frame/index.html`,
        sandbox: "allow-scripts allow-forms allow-same-origin",
      }
    : { src: "/frame/index.html", sandbox: "allow-scripts allow-forms" };
  return cachedCanvas;
}

const noSubscription = () => () => {};

export default function Page() {
  const frame = useRef<HTMLIFrameElement>(null);
  const input = useRef<HTMLInputElement>(null);
  // The talk key's state: whether Space is down, held long enough to talk, and when it was last tapped.
  const space = useRef({ down: false, holding: false, tappedAt: 0, timer: null as ReturnType<typeof setTimeout> | null });
  const pablo = usePablo(() => frame.current?.contentWindow);
  const [chatOpen, setChatOpen] = useState(false);
  // Words said while pointing fly from the pointer into the toolbar.
  const flyLayer = useRef<HTMLDivElement>(null);
  const { setPointedWordsHandler } = pablo;
  useEffect(() => {
    setPointedWordsHandler((words, at) => {
      const layer = flyLayer.current;
      const canvas = frame.current?.getBoundingClientRect();
      const target = document.querySelector("[data-fly-target]")?.getBoundingClientRect();
      if (!layer || !canvas || !target) return;
      flyWords(
        layer,
        words,
        { x: canvas.left + at.x, y: canvas.top + at.y },
        { x: target.left + target.width / 2, y: target.top + target.height / 2 },
      );
    });
  }, [setPointedWordsHandler]);
  // Speaking is the default way in. Text mode swaps the talk button for a composer.
  const [textMode, setTextMode] = useState(false);
  const [hiddenSay, setHiddenSay] = useState(0);
  // Null while rendering on the server, where there is no location to read.
  const canvas = useSyncExternalStore(noSubscription, canvasFrame, () => null);

  const { timeline, scrub } = pablo;
  const count = timeline.states.length;
  const state = timeline.states[timeline.view];
  // Looking at the past shows the words behind that state, until the designer speaks again.
  const lastWordsAt = pablo.captions.at(-1)?.at ?? 0;
  const reviewing = pablo.replaying || (!timeline.following && lastWordsAt <= pablo.scrubbedAt);

  const { mic, setMic, picking, setPicking, selection, clearSelection } = pablo;

  // Keyboard: history is undo and redo, and the transport works like a video's.
  // Keys pressed inside the design go to the design, since it is a separate frame.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const field = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      const typingText = field && (target as HTMLInputElement).value !== "";
      const key = event.key.toLowerCase();

      if (event.metaKey || event.ctrlKey) {
        const undo = key === "z" && !event.shiftKey;
        const redo = (key === "z" && event.shiftKey) || key === "y";
        // A field with text in it keeps its own undo.
        if ((undo || redo) && !typingText) {
          event.preventDefault();
          scrub(timeline.view + (undo ? -1 : 1));
        }
        return;
      }
      if (event.altKey) return;

      if (field) {
        // Escape leaves the composer and goes back to speaking.
        if (event.key === "Escape") setTextMode(false);
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        // The text box only exists in text mode, and takes the focus as it appears.
        setTextMode(true);
        input.current?.focus();
      } else if (event.key === "ArrowLeft") scrub(timeline.view - 1);
      else if (event.key === "ArrowRight") scrub(timeline.view + 1);
      else if (event.key === "Home") scrub(0);
      else if (event.key === "End") scrub(count - 1);
      else if (key === "m") void setMic(!mic);
      else if (key === "s") setPicking(!picking);
      else if (key === "t") {
        // T opens the composer. It only turns text mode on: once the box has the
        // focus, T is just a letter.
        event.preventDefault();
        setTextMode(true);
      }
      else if (event.key === "Escape") {
        // Escape backs out of selecting first, then lets go of the selection.
        if (picking) setPicking(false);
        else if (textMode) setTextMode(false);
        else if (selection) clearSelection();
      } else if (event.key === " ") {
        // Space is the talk key: hold it to talk, tap it twice to keep listening.
        // That holds even when a button has the focus, as one does after being
        // clicked. Enter still presses a focused button.
        event.preventDefault();
        const talk = space.current;
        if (event.repeat || talk.down) return;
        talk.down = true;
        talk.timer = setTimeout(() => {
          talk.timer = null;
          // Already listening continuously: holding adds nothing.
          if (mic) return;
          talk.holding = true;
          void setMic(true, false);
        }, HOLD_MS);
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const talk = space.current;
      if (event.key !== " " || !talk.down) return;
      // A focused button presses itself when Space is released. Not while it is the talk key.
      event.preventDefault();
      talk.down = false;
      if (talk.holding) {
        talk.holding = false;
        setTimeout(() => void setMic(false, false), RELEASE_TAIL_MS);
        return;
      }
      if (!talk.timer) return;
      clearTimeout(talk.timer);
      talk.timer = null;
      const now = performance.now();
      if (now - talk.tappedAt < DOUBLE_TAP_MS) {
        talk.tappedAt = 0;
        void setMic(!mic);
      } else talk.tappedAt = now;
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [scrub, timeline.view, count, mic, setMic, picking, setPicking, selection, clearSelection, textMode]);

  // Work is only worth showing once it has gone on for a moment.
  const working = pablo.activity.status !== "idle";
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(working), working ? SLOW_WORK_MS : 0);
    return () => clearTimeout(timer);
  }, [working]);

  // The name of each change shows briefly as it lands.
  const { landed } = pablo;
  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!landed) return;
    const show = setTimeout(() => setFlash(landed.id), 0);
    const hide = setTimeout(() => setFlash(null), LANDED_MS);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [landed]);

  // The latest reply floats above the dock for a few seconds.
  const lastSay = [...pablo.log].reverse().find((entry) => entry.kind === "say");
  useEffect(() => {
    if (!lastSay) return;
    const timer = setTimeout(() => setHiddenSay(lastSay.id), SAY_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [lastSay]);
  const sayText = lastSay && lastSay.kind === "say" && lastSay.id !== hiddenSay && !chatOpen ? lastSay.text : null;

  // What the words became: the state being looked at, the work under way, or the change that just landed.
  const longWork = pablo.activity.status === "building" || pablo.activity.status === "fixing";
  let result: { text: string; working: boolean; detail?: string } | null = null;
  if (reviewing) result = state ? { text: state.label, working: false } : null;
  else if (longWork) {
    result = {
      text: pablo.activity.status === "building" ? "Building" : "Fixing",
      working: true,
      detail: pablo.activity.detail,
    };
  } else if (landed && flash === landed.id) result = { text: landed.label, working: false };

  const status = CONNECTION_TEXT[pablo.connection];
  const showHint = count <= 1 && pablo.captions.length === 0 && pablo.connection !== "error";

  const failed = pablo.connection === "offline" || pablo.connection === "error";

  return (
    <main className="fixed inset-0 flex flex-col bg-white dark:bg-neutral-900">
      {/* The design owns the whole window. Pablo's own interface floats over it. */}
      <div className="relative min-h-0 flex-1">
        {canvas && (
          <iframe
            ref={frame}
            src={canvas.src}
            title="Design canvas"
            sandbox={canvas.sandbox}
            className="absolute inset-0 size-full border-0"
          />
        )}

        {/* Before anything is designed, the canvas is Pablo's own empty page and follows the
            system theme. Once there is a design, its own colours show instead. */}
        {count <= 1 && (
          <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center bg-white px-6 text-center text-neutral-400 dark:bg-neutral-950 dark:text-neutral-500">
            {showHint && <p>Hold space and speak your design into existence, or type it.</p>}
          </div>
        )}

        {/* Opens the session log. It gives way to the panel, which has its own close button. */}
        {!chatOpen && (
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            aria-label="Show the session log"
            title="Session log"
            // A plain secondary button: its own surface, so it reads on any design.
            className="absolute left-3 top-3 z-20 grid size-9 place-items-center rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-300 shadow-sm hover:bg-neutral-50 dark:hover:bg-neutral-800 hover:text-neutral-900 dark:hover:text-neutral-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white"
          >
            <PanelLeft size={18} />
          </button>
        )}

        <ChatPanel
          open={chatOpen}
          log={pablo.log}
          timeline={timeline}
          onClose={() => setChatOpen(false)}
          onJump={scrub}
        />

        {/* Difference blending keeps the flying words readable on any design, light or dark. */}
        <div ref={flyLayer} aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 overflow-hidden mix-blend-difference" />

        {/* Pablo's own interface floats over the bottom of the design: what was said, then the toolbar. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center gap-2 px-3">
          {pablo.problem && (
            <p className="max-w-lg rounded-2xl bg-red-600 px-4 py-2 text-sm text-white shadow-lg" role="alert">
              {pablo.problem}
            </p>
          )}
          {sayText && !pablo.problem && (
            <p className="max-w-md rounded-2xl bg-neutral-900 dark:bg-white px-4 py-2 text-sm text-white dark:text-neutral-900 shadow-lg" role="status">
              {sayText}
            </p>
          )}
          <Captions captions={pablo.captions} cause={reviewing ? (state?.cause ?? "") : null} result={result} />

          {status && (
            <span
              className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 px-3 py-1 text-xs text-neutral-600 dark:text-neutral-300 shadow-sm"
              role="status"
            >
              <span className={`size-1.5 shrink-0 rounded-full ${failed ? "bg-red-500" : "animate-pulse bg-amber-500"}`} />
              <span className="truncate">
                {pablo.connection === "error" && pablo.errorText ? pablo.errorText : status}
              </span>
              {failed && (
                <button
                  type="button"
                  onClick={pablo.reconnect}
                  className="shrink-0 font-medium text-neutral-900 dark:text-neutral-100 underline underline-offset-2"
                >
                  Retry
                </button>
              )}
            </span>
          )}

          <div className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 p-1.5 shadow-lg">
            <div className="min-w-0">
              <Dock
                mic={pablo.mic}
                micTrack={pablo.micTrack}
                voice={pablo.voice}
                disabled={pablo.connection === "error"}
                picking={picking}
                selection={selection}
                inputRef={input}
                connecting={pablo.connection !== "ready" && pablo.connection !== "error"}
                textMode={textMode}
                onTextMode={setTextMode}
                onSend={pablo.sendText}
                onMic={pablo.setMic}
                onVoice={pablo.setVoice}
                onPick={setPicking}
                onClearSelection={clearSelection}
                rewound={count > 0 && !timeline.following && !pablo.replaying}
                history={
                  count > 0 ? (
                    <Scrubber
                      timeline={timeline}
                      replaying={pablo.replaying}
                      busy={longWork || slow}
                      onScrub={scrub}
                      onReplay={pablo.replay}
                      onStopReplay={pablo.stopReplay}
                      onNew={() => void pablo.newSession()}
                    />
                  ) : null
                }
              />
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
