"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Plus } from "lucide-react";
import { Captions } from "@/components/Captions";
import { ChatPanel } from "@/components/ChatPanel";
import { Dock } from "@/components/Dock";
import { Scrubber } from "@/components/Scrubber";
import { usePablo, type Connection } from "@/lib/usePablo";

const CONNECTION_TEXT: Record<Connection, string> = {
  connecting: "Connecting",
  waiting: "Starting the agent",
  ready: "",
  offline: "Reconnecting",
  error: "Could not connect",
};

const SAY_VISIBLE_MS = 7000;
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
  const pablo = usePablo(() => frame.current?.contentWindow);
  const [chatOpen, setChatOpen] = useState(false);
  const [hiddenSay, setHiddenSay] = useState(0);
  // Null while rendering on the server, where there is no location to read.
  const canvas = useSyncExternalStore(noSubscription, canvasFrame, () => null);

  const { timeline, scrub } = pablo;
  const count = timeline.states.length;
  const state = timeline.states[timeline.view];
  // Looking at the past shows the words behind that state, until the designer speaks again.
  const lastWordsAt = pablo.captions.at(-1)?.at ?? 0;
  const reviewing = pablo.replaying || (!timeline.following && lastWordsAt <= pablo.scrubbedAt);

  const { replaying, replay, stopReplay, mic, setMic, picking, setPicking, selection, clearSelection } = pablo;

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
        if (event.key === "Escape") target?.blur();
        return;
      }
      if (event.key === "/") {
        event.preventDefault();
        input.current?.focus();
      } else if (event.key === "ArrowLeft") scrub(timeline.view - 1);
      else if (event.key === "ArrowRight") scrub(timeline.view + 1);
      else if (event.key === "Home") scrub(0);
      else if (event.key === "End") scrub(count - 1);
      else if (key === "m") void setMic(!mic);
      else if (key === "s") setPicking(!picking);
      else if (event.key === "Escape") {
        // Escape backs out of selecting first, then lets go of the selection.
        if (picking) setPicking(false);
        else if (selection) clearSelection();
      } else if (event.key === " " && target?.tagName !== "BUTTON") {
        event.preventDefault();
        if (replaying) stopReplay();
        else replay();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scrub, timeline.view, count, replaying, replay, stopReplay, mic, setMic, picking, setPicking, selection, clearSelection]);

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
    <main className="fixed inset-0 flex flex-col bg-white">
      {/* The canvas belongs to the design. Pablo's own interface lives in the bar below it. */}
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

        {showHint && (
          <p className="pointer-events-none absolute inset-0 z-10 grid place-items-center px-6 text-center text-neutral-400">
            Turn on the microphone and say what you want to design, or type it below.
          </p>
        )}

        <ChatPanel
          open={chatOpen}
          log={pablo.log}
          timeline={timeline}
          onClose={() => setChatOpen(false)}
          onJump={scrub}
        />

        {/* Everything said, by either side, floats just above the bar and goes away again. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-3 z-20 flex flex-col items-center gap-2 px-4">
          {pablo.problem && (
            <p className="max-w-lg rounded-2xl bg-red-600 px-4 py-2 text-sm text-white shadow-lg" role="alert">
              {pablo.problem}
            </p>
          )}
          {sayText && !pablo.problem && (
            <p className="max-w-md rounded-2xl bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg" role="status">
              {sayText}
            </p>
          )}
          <Captions captions={pablo.captions} cause={reviewing ? (state?.cause ?? "") : null} result={result} />
        </div>
      </div>

      <footer className="shrink-0 border-t border-black/10 bg-white px-3 py-2">
        <div className="flex items-end gap-3">
          <div className="flex h-9 w-44 shrink-0 items-center gap-2 text-sm max-sm:hidden">
            <span className="font-semibold tracking-tight text-neutral-900">Pablo</span>
            {status && (
              <span className="flex min-w-0 items-center gap-1.5 text-xs text-neutral-500" role="status">
                <span className={`size-1.5 shrink-0 rounded-full ${failed ? "bg-red-500" : "animate-pulse bg-amber-500"}`} />
                <span className="truncate">
                  {pablo.connection === "error" && pablo.errorText ? pablo.errorText : status}
                </span>
                {failed && (
                  <button
                    type="button"
                    onClick={pablo.reconnect}
                    className="shrink-0 font-medium text-neutral-900 underline underline-offset-2"
                  >
                    Retry
                  </button>
                )}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <Dock
              mic={pablo.mic}
              micTrack={pablo.micTrack}
              voice={pablo.voice}
              chatOpen={chatOpen}
              disabled={pablo.connection === "error"}
              picking={picking}
              selection={selection}
              inputRef={input}
              onSend={pablo.sendText}
              onMic={pablo.setMic}
              onVoice={pablo.setVoice}
              onChat={setChatOpen}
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
                  />
                ) : null
              }
            />
          </div>

          <div className="flex h-9 w-44 shrink-0 items-center justify-end max-sm:hidden">
            {count > 1 && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("Start a new design? This session's history will be cleared.")) {
                    void pablo.newSession();
                  }
                }}
                className="flex h-8 items-center gap-1 rounded-full border border-black/10 pl-2 pr-3 text-sm font-medium text-neutral-700 hover:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
              >
                <Plus size={15} />
                New
              </button>
            )}
          </div>
        </div>
      </footer>
    </main>
  );
}
