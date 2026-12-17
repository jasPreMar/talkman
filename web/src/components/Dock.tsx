"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowUp, AudioLines, History, MousePointerClick, Type, Volume2, VolumeX, X } from "lucide-react";
import type { ModelChange, Models, PointTarget, Usage } from "@/lib/protocol";
import { ModelPicker } from "./ModelPicker";
import { UsageMenu } from "./UsageMenu";
import { Waveform } from "./Waveform";

type Props = {
  /** The history scrubber, shown in a popover from the history button. Null when there is no history yet. */
  history: ReactNode;
  /** The designer is looking at an earlier state. */
  rewound: boolean;
  mic: boolean;
  micTrack: MediaStreamTrack | null;
  voice: boolean;
  disabled: boolean;
  /** Pointing is on: a click on the design selects what is under it, and does not reach the design. */
  picking: boolean;
  /** The element the designer selected: what "this" means until it is cleared. */
  selection: PointTarget | null;
  inputRef: RefObject<HTMLInputElement | null>;
  /** The agent is not there yet, so nothing can be heard. */
  connecting: boolean;
  /** Text mode shows a composer. Speak mode, the default, shows the talk button. */
  textMode: boolean;
  onTextMode: (on: boolean) => void;
  /** With `slower`, the words go to the slower model on purpose. */
  onSend: (text: string, slower?: boolean) => void;
  /** `remember` is false for a momentary hold, which is not kept for the next visit. */
  onMic: (on: boolean, remember?: boolean) => void;
  onVoice: (on: boolean) => void;
  onPick: (on: boolean) => void;
  onClearSelection: () => void;
  /** Registers for the element the pointer is on, which goes along with what is typed. */
  onPointed: (handler: (hover: PointTarget | null) => void) => void;
  /** Called as the designer types, so a pointer resting on the design stays showing meanwhile. */
  onTyping: () => void;
  /** How close Talkman is to the model service's limits. Null until the agent has said. */
  usage: Usage | null;
  /** Which model does each kind of work, and what can be chosen. Null until the agent has said. */
  models: Models | null;
  /** Change the model of one kind of work, or how it is set. */
  onModel: (change: ModelChange) => void;
};

/** Held this long, the talk button is "hold to talk"; released sooner, it is a click. */
const HOLD_MS = 180;
/** After release the microphone stays open this long, so the last word is not clipped. */
const RELEASE_TAIL_MS = 250;

const iconButton =
  "grid size-9 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white disabled:opacity-40";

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

  // In text mode the composer shows what the pointer is on: that is what "this" will mean.
  const [pointed, setPointed] = useState<PointTarget | null>(null);
  const { textMode, onPointed } = props;
  useEffect(() => {
    if (!textMode) return;
    onPointed(setPointed);
    return () => onPointed(() => {});
  }, [textMode, onPointed]);

  const submit = (slower = false) => {
    if (!text.trim()) return;
    props.onSend(text, slower);
    setText("");
  };

  // The talk button works like the Command key: hold it to talk, click it to
  // keep listening or to stop.
  const press = useRef<{ timer: ReturnType<typeof setTimeout> | null; holding: boolean }>({ timer: null, holding: false });
  const talkDown = () => {
    const state = press.current;
    state.timer = setTimeout(() => {
      state.timer = null;
      if (props.mic) return;
      state.holding = true;
      props.onMic(true, false);
    }, HOLD_MS);
  };
  const talkUp = () => {
    const state = press.current;
    if (state.holding) {
      state.holding = false;
      setTimeout(() => props.onMic(false, false), RELEASE_TAIL_MS);
    } else if (state.timer) {
      clearTimeout(state.timer);
      state.timer = null;
      props.onMic(!props.mic);
    }
  };

  // The selection reads as the kind of element and what it shows: button "Send".
  const selected = props.selection;
  const labelOf = (target: PointTarget) => `${target.tag}${target.text ? ` “${target.text}”` : ""}`;
  const selectionLabel = selected ? labelOf(selected) : "";
  // A selection is what "this" means when there is one. Otherwise it is what the pointer is on.
  const pointing = !selected && props.textMode ? pointed : null;

  return (
    <div ref={dock} className="relative min-w-0">
      {historyOpen && history && (
        <div
          id="history-popover"
          role="group"
          aria-label="History"
          className="absolute bottom-full left-1/2 z-30 mb-3 w-[min(34rem,calc(100vw-1.5rem))] -translate-x-1/2 rounded-2xl border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 px-3 py-2 shadow-lg"
        >
          {history}
        </div>
      )}
      <form
        className="flex items-center gap-0.5"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <button
          type="button"
          onClick={() => props.onPick(!props.picking)}
          aria-pressed={props.picking}
          aria-label={props.picking ? "Pointing is on. Turn it off to use the design itself" : "Pointing is off. Turn it on"}
          title={
            props.picking
              ? "Pointing is on: click something to select it, and say or type what to do with it. Turn it off to use the design itself (S)"
              : "Pointing is off: clicks go to the design. Turn it on to point at things (S)"
          }
          className={`${iconButton} ${
            props.picking ? "bg-[#2f6bff] text-white" : "text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10"
          }`}
        >
          <MousePointerClick size={18} />
        </button>

        <button
          type="button"
          onClick={() => props.onTextMode(!props.textMode)}
          aria-pressed={props.textMode}
          aria-label="Type instead of speaking"
          title={props.textMode ? "Back to speaking (Esc)" : "Type instead (T)"}
          className={`${iconButton} ${
            props.textMode
              ? "bg-black/10 dark:bg-white/15 text-neutral-900 dark:text-neutral-100"
              : "text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10"
          }`}
        >
          <Type size={18} />
        </button>

        <div
          className={`relative flex h-9 min-w-0 shrink items-center rounded-full bg-black/5 dark:bg-white/10 transition-[width] duration-200 ease-out motion-reduce:transition-none focus-within:ring-2 focus-within:ring-neutral-900 dark:focus-within:ring-white ${
            props.selection || pointing ? "pl-1.5" : props.textMode ? "pl-3.5" : ""
          } ${props.textMode ? "w-[22rem] pr-1" : props.selection ? "w-64" : "w-36"}`}
        >
          {pointing && (
            <span
              title="What your pointer is on. What you type applies to it. Click it to keep it selected."
              className="mr-2 flex h-6 max-w-[45%] shrink-0 items-center rounded-full border border-dashed border-[#2f6bff]/50 px-2 text-xs font-medium text-[#1d4ed8] dark:text-[#9db8ff]"
            >
              <span className="truncate">
                <span className="sr-only">Pointing at: </span>
                {labelOf(pointing)}
              </span>
            </span>
          )}
          {props.selection && (
            <span className="mr-2 flex h-6 max-w-[50%] shrink-0 items-center rounded-full bg-[#2f6bff]/12 pl-2 text-xs font-medium text-[#1d4ed8] dark:text-[#9db8ff]">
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
          {props.textMode ? (
            <>
              <input
                ref={inputRef}
                autoFocus
                value={text}
                onChange={(event) => {
                  setText(event.target.value);
                  props.onTyping();
                }}
                onKeyDown={(event) => {
                  // Shift with Return sends it to the slower model, which takes longer and checks its own work.
                  if (event.key !== "Enter" || !event.shiftKey) return;
                  event.preventDefault();
                  submit(true);
                }}
                disabled={props.disabled}
                title="Return sends it. Shift+Return sends it to the slower model."
                placeholder={props.selection || pointing ? "Type a change to it" : "Type a change"}
                aria-label="Type a change"
                className="h-full min-w-0 flex-1 bg-transparent text-sm text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-500 dark:placeholder:text-neutral-400"
              />
              {text.trim() && (
                <button
                  type="submit"
                  aria-label="Send"
                  className="grid size-7 shrink-0 place-items-center rounded-full bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white"
                >
                  <ArrowUp size={15} />
                </button>
              )}
            </>
          ) : (
            // The main action in speak mode. It names its own shortcut, and while
            // Talkman is listening it shows the voice instead.
            <button
              type="button"
              disabled={props.disabled || props.connecting}
              onPointerDown={talkDown}
              onPointerUp={talkUp}
              onPointerLeave={() => press.current.holding && talkUp()}
              onKeyDown={(event) => {
                if (event.key === "Enter") props.onMic(!props.mic);
              }}
              aria-pressed={props.mic}
              aria-label={props.mic ? "Stop listening" : "Hold to talk, or click to keep listening"}
              title={props.mic ? "Listening. Click, or tap ⌘ twice, to stop" : "Hold ⌘ and talk, then let go to send. Hold Shift as well to send it to the slower model. Tap it twice to keep listening"}
              className="relative flex h-full min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full text-sm text-neutral-500 dark:text-neutral-400 outline-none hover:text-neutral-700 dark:hover:text-neutral-200 disabled:opacity-40"
            >
              {props.connecting ? (
                "Connecting…"
              ) : props.mic ? (
                <Waveform track={props.micTrack} />
              ) : (
                <>
                  Hold ⌘
                  <AudioLines size={16} />
                </>
              )}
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
          className={`${iconButton} ${props.voice ? "bg-black/10 dark:bg-white/15 text-neutral-900 dark:text-neutral-100" : "text-neutral-500 dark:text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10"}`}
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
            historyOpen ? "bg-black/10 dark:bg-white/15 text-neutral-900 dark:text-neutral-100" : "text-neutral-500 dark:text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10"
          }`}
        >
          <History size={18} />
          {props.rewound && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-neutral-900" />}
        </button>

        <ModelPicker models={props.models} onChange={props.onModel} />

        <UsageMenu usage={props.usage} buttonClass={iconButton} />
      </form>
    </div>
  );
}
