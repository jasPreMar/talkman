// Where pi's run is: one value, followed from pi's own events, and one of it for each pi. The mode, the
// routing inside it and the hearing each ask it, instead of each keeping flags of their own from the same
// events, which could come to disagree.
//
//   idle       nothing is under way
//   asked      something was given to an idle pi, and its run has not started yet
//   thinking   the run has started, and the model has written nothing yet
//   writing    the model has begun to write words or a tool call
//   acting     a reply of the model's is over, or a tool has started: stopping now can leave a change half made
//
// Within a run the phase only goes forward. A settle puts it back to idle. Whether a stop was asked is kept
// beside the phase: a stop can be asked in any phase of a run, and what the run had got to still counts.
//
// pi gives each extension an API of its own; only the bus for what they say to each other (`pi.events`) is
// one for the pi. So the first extension to ask makes the phase, and says it on the bus to those that ask
// after. pi runs an event's handlers in the order the extensions were loaded, then the order each registered
// them, each waited for. The phase's handlers are registered by the first to ask, when it asks: so as long
// as each extension asks before it registers handlers of its own, the phase has moved before any of them reads it.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export type Phase = "idle" | "asked" | "thinking" | "writing" | "acting";
/** What moves the phase. */
export type Happened = "asked" | "started" | "wrote" | "acted" | "settled";

/** Every move of the phase, in one place. */
export function next(phase: Phase, happened: Happened): Phase {
  switch (happened) {
    case "asked":
      return phase === "idle" ? "asked" : phase;
    case "started":
      return "thinking";
    case "wrote":
      return phase === "thinking" ? "writing" : phase;
    case "acted":
      return phase === "thinking" || phase === "writing" ? "acting" : phase;
    case "settled":
      return "idle";
  }
}

/** A run has started and not yet settled. */
export const started = (phase: Phase): boolean => phase === "thinking" || phase === "writing" || phase === "acting";

export interface RunPhase {
  /** Where the run is. */
  readonly phase: Phase;
  /** A stop was asked of the run under way, and it has not yet settled. */
  readonly stopping: boolean;
  /** How many runs have started: which run is under way. */
  readonly count: number;
  /** When the run under way started, by Date.now(). */
  readonly began: number;
  /** Something was given to an idle pi: it is busy from now, though its run has not started. */
  ask(): void;
  /** Stops the run under way, and says whether one had started. */
  stop(): boolean;
}

/** What is said on the bus to find the phase: a callback that is given it. */
const FIND = "talkman:run-phase";

/** The phase of the run of this pi: the one already made for it, or a new one. */
export function phaseOf(pi: Pick<ExtensionAPI, "on" | "events">): RunPhase {
  // The bus calls its handlers as it is told, before emit returns, so what was made is known at once.
  let found: RunPhase | undefined;
  pi.events.emit(FIND, (one: RunPhase) => (found ??= one));
  if (found) return found;

  let phase: Phase = "idle";
  let stopping = false;
  let count = 0;
  let began = 0;
  let abort: (() => void) | null = null;
  const made: RunPhase = {
    get phase() {
      return phase;
    },
    get stopping() {
      return stopping;
    },
    get count() {
      return count;
    },
    get began() {
      return began;
    },
    ask() {
      phase = next(phase, "asked");
    },
    stop() {
      if (!abort) return false;
      stopping = true;
      abort();
      return true;
    },
  };
  pi.events.on(FIND, (give) => (give as (one: RunPhase) => void)(made));

  pi.on("agent_start", async (_event, ctx) => {
    phase = next(phase, "started");
    count += 1;
    began = Date.now();
    stopping = false;
    abort = () => ctx.abort();
  });
  pi.on("message_update", async (event) => {
    const typed = event.assistantMessageEvent.type;
    if (typed === "text_delta" || typed.startsWith("toolcall")) phase = next(phase, "wrote");
  });
  pi.on("message_end", async (event) => {
    if (event.message.role === "assistant") phase = next(phase, "acted");
  });
  pi.on("tool_execution_start", async () => {
    phase = next(phase, "acted");
  });
  pi.on("agent_settled", async () => {
    phase = next(phase, "settled");
    stopping = false;
    abort = null;
  });
  return made;
}
