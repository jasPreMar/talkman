"use client";

import { useRef, useState, type ReactNode, type RefObject } from "react";
import { ArrowUp, MessageSquare, Mic, MicOff, Volume2, VolumeX } from "lucide-react";
import { useMicLevel } from "@/lib/useMicLevel";

type Props = {
  /** The caption line and the scrubber, stacked above the controls. */
  children: ReactNode;
  mic: boolean;
  micTrack: MediaStreamTrack | null;
  voice: boolean;
  chatOpen: boolean;
  disabled: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onSend: (text: string) => void;
  onMic: (on: boolean) => void;
  onVoice: (on: boolean) => void;
  onChat: (open: boolean) => void;
};

const iconButton =
  "grid size-9 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 disabled:opacity-40";

export function Dock({ inputRef, children, ...props }: Props) {
  const [text, setText] = useState("");
  const micButton = useRef<HTMLButtonElement>(null);
  useMicLevel(props.mic ? props.micTrack : null, micButton);

  const submit = () => {
    if (!text.trim()) return;
    props.onSend(text);
    setText("");
  };

  return (
    <div className="mx-auto w-full max-w-[640px]">
      {children}

      <form
        className="mt-1 flex items-center gap-1.5"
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

        <div className="flex h-9 min-w-0 flex-1 items-center rounded-full bg-black/5 pl-3.5 pr-1 focus-within:ring-2 focus-within:ring-neutral-900">
          <input
            ref={inputRef}
            value={text}
            onChange={(event) => setText(event.target.value)}
            disabled={props.disabled}
            placeholder={props.mic ? "Listening. Or type a change" : "Type a change"}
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
