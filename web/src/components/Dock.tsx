"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowUp, History, MessageSquare, Mic, MicOff, MousePointerClick, Volume2, VolumeX, X } from "lucide-react";
import type { PointTarget } from "@/lib/protocol";
import { useMicLevel } from "@/lib/useMicLevel";

type Props = {
  /** The history scrubber, shown in a popover from the history button. Null when there is no history yet. */
  history: ReactNode;
  /** The designer is looking at an earlier state. */
  rewound: boolean;
  mic: boolean;
  micTrack: MediaStreamTrack | null;
  voice: boolean;
  chatOpen: boolean;
  disabled: boolean;
  /** The next click on the design selects an element. */
  picking: boolean;
  /** The element the designer selected: what "this" means until it is cleared. */
  selection: PointTarget | null;
  inputRef: RefObject<HTMLInputElement | null>;
  onSend: (text: string) => void;
  onMic: (on: boolean) => void;
  onVoice: (on: boolean) => void;
  onChat: (open: boolean) => void;
  onPick: (on: boolean) => void;
  onClearSelection: () => void;
};

const iconButton =
  "grid size-9 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-40";

export function Dock({ inputRef, history, ...props }: Props) {
  const [text, setText] = useState("");
  // History is out of the way until asked for: it is not part of the working loop.
  const [historyOpen, setHistoryOpen] = useState(false);
  const dock = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!historyOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHistoryOpen(false);
    };
    const onDown = (event: PointerEvent) => {
      if (!dock.current?.contains(event.target as Node)) setHistoryOpen(false);
    };
    // A click on the design lands in its frame, which takes the focus from this page.
    const onBlur = () => setHistoryOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [historyOpen]);
  const micButton = useRef<HTMLButtonElement>(null);
  useMicLevel(props.mic ? props.micTrack : null, micButton);

  const submit = () => {
    if (!text.trim()) return;
    props.onSend(text);
    setText("");
  };

  // The selection reads as the kind of element and what it shows: button "Send".
  const selected = props.selection;
  const selectionLabel = selected ? `${selected.tag}${selected.text ? ` “${selected.text}”` : ""}` : "";

  return (
    <div ref={dock} className="relative mx-auto w-full max-w-[640px]">
      {historyOpen && history && (
        <div
          id="history-popover"
          role="group"
          aria-label="History"
          className="absolute inset-x-0 bottom-full z-30 mb-3 rounded-2xl border border-black/10 bg-white px-3 py-2 shadow-lg"
        >
          {history}
        </div>
      )}
      <form
        className="flex items-center gap-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <button
          ref={micButton}
          type="button"
          disabled={props.disabled}
          onClick={() => props.onMic(!props.mic)}
          aria-pressed={props.mic}
          aria-label={props.mic ? "Turn the microphone off" : "Turn the microphone on"}
          title={props.mic ? "Listening. Turn the microphone off (M)" : "Turn the microphone on (M)"}
          // The ring grows with the designer's voice, so they can see they are heard.
          style={props.mic ? { boxShadow: "0 0 0 calc(var(--level, 0) * 9px) rgb(23 23 23 / 0.16)" } : undefined}
          className={`${iconButton} ${
            props.mic ? "bg-neutral-900 text-white" : "text-neutral-700 hover:bg-black/5"
          }`}
        >
          {props.mic ? <Mic size={18} /> : <MicOff size={18} />}
        </button>

        <button
          type="button"
          onClick={() => props.onPick(!props.picking)}
          aria-pressed={props.picking}
          aria-label="Select an element"
          title={
            props.picking
              ? "Click an element in the design to select it (Esc cancels)"
              : "Select an element to talk about (S). Holding ⌥ and clicking it works too"
          }
          className={`${iconButton} ${
            props.picking ? "bg-[#2f6bff] text-white" : "text-neutral-700 hover:bg-black/5"
          }`}
        >
          <MousePointerClick size={18} />
        </button>

        <div
          className={`flex h-9 min-w-0 flex-1 items-center rounded-full bg-black/5 pr-1 focus-within:ring-2 focus-within:ring-neutral-900 ${
            props.selection ? "pl-1.5" : "pl-3.5"
          }`}
        >
          {props.selection && (
            <span className="mr-2 flex h-6 max-w-[50%] shrink-0 items-center rounded-full bg-[#2f6bff]/12 pl-2 text-xs font-medium text-[#1d4ed8]">
              <span className="truncate">
                <span className="sr-only">Selected: </span>
                {selectionLabel}
              </span>
              <button
                type="button"
                onClick={props.onClearSelection}
                aria-label="Clear the selection"
                title="Clear the selection (Esc)"
                className="ml-0.5 grid size-6 shrink-0 place-items-center rounded-full hover:bg-[#2f6bff]/15 focus-visible:outline-2 focus-visible:outline-[#2f6bff]"
              >
                <X size={12} />
              </button>
            </span>
          )}
          <input
            ref={inputRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            disabled={props.disabled}
            placeholder={
              props.selection ? "Say or type a change" : props.mic ? "Listening. Or type a change" : "Type a change"
            }
            aria-label="Type a change"
            className="h-full min-w-0 flex-1 bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-500"
          />
          {text.trim() && (
            <button
              type="submit"
              aria-label="Send"
              className="grid size-7 shrink-0 place-items-center rounded-full bg-neutral-900 text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900"
            >
              <ArrowUp size={15} />
            </button>
          )}
        </div>

        <button
          type="button"
          disabled={props.disabled}
          onClick={() => props.onVoice(!props.voice)}
          aria-pressed={props.voice}
          aria-label={props.voice ? "Turn spoken replies off" : "Turn spoken replies on"}
          title={props.voice ? "Spoken replies are on" : "Spoken replies are off"}
          className={`${iconButton} ${props.voice ? "bg-black/10 text-neutral-900" : "text-neutral-500 hover:bg-black/5"}`}
        >
          {props.voice ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>

        <button
          type="button"
          disabled={!history}
          onClick={() => setHistoryOpen(!historyOpen)}
          aria-expanded={historyOpen}
          aria-controls="history-popover"
          aria-label={props.rewound ? "History. You are looking at an earlier state" : "History"}
          title={props.rewound ? "History. You are looking at an earlier state" : "History: scrub back or replay"}
          className={`${iconButton} relative ${
            historyOpen ? "bg-black/10 text-neutral-900" : "text-neutral-500 hover:bg-black/5"
          }`}
        >
          <History size={18} />
          {props.rewound && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-amber-500 ring-2 ring-white" />}
        </button>

        <button
          type="button"
          onClick={() => props.onChat(!props.chatOpen)}
          aria-pressed={props.chatOpen}
          aria-label={props.chatOpen ? "Hide the session log" : "Show the session log"}
          title="Session log"
          className={`${iconButton} ${props.chatOpen ? "bg-black/10 text-neutral-900" : "text-neutral-500 hover:bg-black/5"}`}
        >
          <MessageSquare size={18} />
        </button>
      </form>
    </div>
  );
}
