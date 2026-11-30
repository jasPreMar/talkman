"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Plus } from "lucide-react";
import { Captions } from "@/components/Captions";
import { ChatPanel } from "@/components/ChatPanel";
import { Dock } from "@/components/Dock";
import { usePablo, type Connection } from "@/lib/usePablo";

const CONNECTION_TEXT: Record<Connection, string> = {
  connecting: "Connecting",
  waiting: "Starting the agent",
  ready: "",
  offline: "Reconnecting",
  error: "Could not connect",
};

const SAY_VISIBLE_MS = 7000;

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
  const reviewing = pablo.replaying || !timeline.following;

  // Arrow keys step through history unless the designer is typing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      if (event.key === "/" && !typing) {
        event.preventDefault();
        input.current?.focus();
      } else if (event.key === "Escape" && typing) {
        target?.blur();
      } else if (!typing && event.key === "ArrowLeft") {
        scrub(timeline.view - 1);
      } else if (!typing && event.key === "ArrowRight") {
        scrub(timeline.view + 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [scrub, timeline.view]);

  // The latest reply floats above the dock for a few seconds.
  const lastSay = [...pablo.log].reverse().find((entry) => entry.kind === "say");
  useEffect(() => {
    if (!lastSay) return;
    const timer = setTimeout(() => setHiddenSay(lastSay.id), SAY_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [lastSay]);
  const sayText = lastSay && lastSay.kind === "say" && lastSay.id !== hiddenSay && !chatOpen ? lastSay.text : null;

  const status = CONNECTION_TEXT[pablo.connection];
  const showHint = count <= 1 && pablo.captions.length === 0 && pablo.connection === "ready";

  const failed = pablo.connection === "offline" || pablo.connection === "error";

  return (
    <main className="fixed inset-0 flex flex-col bg-white">
      {/* The canvas: nothing of Pablo's own sits on top of the design except the captions. */}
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

        <Captions captions={pablo.captions} override={reviewing ? (state?.cause ?? "") : null} />

        {showHint && (
          <p className="pointer-events-none absolute inset-0 z-10 grid place-items-center px-6 text-center text-neutral-400">
            Say what you want to design, or type it below.
          </p>
        )}

        <ChatPanel
          open={chatOpen}
          log={pablo.log}
          timeline={timeline}
          onClose={() => setChatOpen(false)}
          onJump={scrub}
        />

        {pablo.problem && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-4">
            <p className="max-w-lg rounded-2xl bg-red-600 px-4 py-2 text-sm text-white shadow-lg" role="alert">
              {pablo.problem}
            </p>
          </div>
        )}

        {sayText && !pablo.problem && (
          <div className="pointer-events-none absolute inset-x-0 bottom-4 z-20 flex justify-center px-4">
            <p className="max-w-md rounded-2xl bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg" role="status">
              {sayText}
            </p>
          </div>
        )}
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
              timeline={timeline}
              replaying={pablo.replaying}
              activity={pablo.activity}
              mic={pablo.mic}
              voice={pablo.voice}
              chatOpen={chatOpen}
              disabled={pablo.connection !== "ready"}
              inputRef={input}
              onScrub={scrub}
              onReplay={pablo.replay}
              onStopReplay={pablo.stopReplay}
              onSend={pablo.sendText}
              onMic={pablo.setMic}
              onVoice={pablo.setVoice}
              onChat={setChatOpen}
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
