"use client";

import { useState, type RefObject } from "react";
import { ArrowUp, MessageSquare, Mic, MicOff, Volume2, VolumeX } from "lucide-react";
import type { Activity } from "@/lib/usePablo";
import type { Timeline } from "@/lib/timeline";
import { Scrubber } from "./Scrubber";

type Props = {
  timeline: Timeline;
  replaying: boolean;
  activity: Activity;
  mic: boolean;
  voice: boolean;
  chatOpen: boolean;
  disabled: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onScrub: (index: number) => void;
  onReplay: () => void;
  onStopReplay: () => void;
  onSend: (text: string) => void;
  onMic: (on: boolean) => void;
  onVoice: (on: boolean) => void;
  onChat: (open: boolean) => void;
};

const ACTIVITY_TEXT: Record<Activity["status"], string> = {
  idle: "",
  thinking: "Thinking",
  building: "Building",
  fixing: "Fixing",
};

const iconButton =
  "grid size-9 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-40";

export function Dock({ inputRef, ...props }: Props) {
  const [text, setText] = useState("");
  const { activity } = props;
  const busy = activity.status !== "idle";

  const submit = () => {
    if (!text.trim()) return;
    props.onSend(text);
    setText("");
  };

  return (
    <div className="mx-auto w-full max-w-[640px]">
      <div>
        {props.timeline.states.length > 1 && (
          <div className="mb-1">
            <Scrubber
              timeline={props.timeline}
              replaying={props.replaying}
              onScrub={props.onScrub}
              onReplay={props.onReplay}
              onStopReplay={props.onStopReplay}
            />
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
            type="button"
            disabled={props.disabled}
            onClick={() => props.onMic(!props.mic)}
            aria-pressed={props.mic}
            aria-label={props.mic ? "Turn the microphone off" : "Turn the microphone on"}
            className={`${iconButton} relative ${
              props.mic ? "bg-neutral-900 text-white" : "text-neutral-700 hover:bg-black/5"
            }`}
          >
            {props.mic && (
              <span className="absolute inset-0 animate-ping rounded-full bg-neutral-900/20 motion-reduce:hidden" />
            )}
            {props.mic ? <Mic size={18} className="relative" /> : <MicOff size={18} />}
          </button>

          <div className="relative flex h-9 min-w-0 flex-1 items-center rounded-full bg-black/5 pl-3.5 pr-1 focus-within:ring-2 focus-within:ring-neutral-900">
            <input
              ref={inputRef}
              value={text}
              onChange={(event) => setText(event.target.value)}
              disabled={props.disabled}
              placeholder={props.mic ? "Listening. Or type a change" : "Type a change"}
              aria-label="Type a change"
              className="h-full min-w-0 flex-1 bg-transparent text-sm text-neutral-900 outline-none placeholder:text-neutral-500"
            />
            {busy && (
              <span className="mr-2 flex shrink-0 items-center gap-1.5 text-xs text-neutral-500" role="status">
                <span className="size-1.5 animate-pulse rounded-full bg-neutral-900" />
                <span className="max-w-40 truncate">
                  {ACTIVITY_TEXT[activity.status]}
                  {activity.status === "building" && activity.detail ? `: ${activity.detail}` : ""}
                </span>
              </span>
            )}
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
            className={`${iconButton} ${props.voice ? "bg-black/10 text-neutral-900" : "text-neutral-500 hover:bg-black/5"}`}
          >
            {props.voice ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>

          <button
            type="button"
            onClick={() => props.onChat(!props.chatOpen)}
            aria-pressed={props.chatOpen}
            aria-label={props.chatOpen ? "Hide the session log" : "Show the session log"}
            className={`${iconButton} ${props.chatOpen ? "bg-black/10 text-neutral-900" : "text-neutral-500 hover:bg-black/5"}`}
          >
            <MessageSquare size={18} />
          </button>
        </form>
      </div>
    </div>
  );
}
