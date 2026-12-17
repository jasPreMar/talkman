// A measuring aid, not part of the mode: it writes down when each part of a run happened, so that
// `breakdown.cjs` can say where the time went. Load it beside the mode:
//
//   ~/code/talkman/talkman -e ~/code/talkman/spikes/latency/timing.ts
//
// It changes nothing about a run. Each time the model is asked, the moments of that request are kept: sent,
// the service's answer began, the first word of each kind (reasoning, words, a tool call), each tool call
// fully written, the reply over, and each tool started and ended. They are kept in the session as one
// `run-timing` entry when the run settles, never shown to the model.
//
// It knows nothing of what is being built. All times are this machine's clock, in milliseconds.
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const TIMING = "run-timing";

type Ask = {
  /** The request was sent, and how large it was. */
  sent: number;
  bytes?: number;
  /** The service began to answer. */
  answered?: number;
  /** The first thing of any kind came down the stream. */
  stream?: number;
  /** The first reasoning, the first words, and the first of a tool call. */
  thinking?: number;
  text?: number;
  call?: number;
  /** Each tool call fully written: its name and how long its arguments are. */
  calls: { name: string; at: number; chars: number }[];
  /** The reply was over. */
  end?: number;
  stop?: string;
  out?: number;
  reasoning?: number;
  cacheRead?: number;
  cacheWrite?: number;
  input?: number;
  /** Each tool run: started, ended. */
  tools: { name: string; id: string; start: number; end?: number; error?: boolean }[];
};

export default function timing(pi: ExtensionAPI): void {
  let run: { start: number; asks: Ask[]; users: number[] } | null = null;
  let ask: Ask | null = null;
  const now = () => Date.now();

  pi.on("agent_start", async () => {
    run = { start: now(), asks: [], users: [] };
    ask = null;
  });

  pi.on("before_provider_request", (event) => {
    if (!run) return undefined;
    ask = { sent: now(), calls: [], tools: [] };
    try {
      ask.bytes = JSON.stringify(event.payload).length;
    } catch {}
    run.asks.push(ask);
    return undefined;
  });

  pi.on("after_provider_response", () => {
    if (ask && !ask.answered) ask.answered = now();
  });

  pi.on("provider_stream_event", () => {
    if (ask && !ask.stream) ask.stream = now();
  });

  pi.on("message_start", async (event) => {
    if (run && event.message.role === "user") run.users.push(now());
  });

  pi.on("message_update", async (event) => {
    if (!ask) return;
    const part = event.assistantMessageEvent as { type: string; toolCall?: { name: string; arguments?: unknown } };
    const kind = part.type;
    if (kind.startsWith("thinking")) ask.thinking ??= now();
    else if (kind.startsWith("text")) ask.text ??= now();
    else if (kind.startsWith("toolcall")) {
      ask.call ??= now();
      if (kind === "toolcall_end") {
        let chars = 0;
        try {
          chars = JSON.stringify(part.toolCall?.arguments ?? {}).length;
        } catch {}
        ask.calls.push({ name: part.toolCall?.name ?? "", at: now(), chars });
      }
    }
  });

  pi.on("message_end", async (event) => {
    if (!ask || event.message.role !== "assistant") return undefined;
    const message = event.message as { stopReason?: string; usage?: Record<string, number> };
    ask.end = now();
    ask.stop = message.stopReason;
    ask.out = message.usage?.output;
    ask.reasoning = message.usage?.reasoning;
    ask.input = message.usage?.input;
    ask.cacheRead = message.usage?.cacheRead;
    ask.cacheWrite = message.usage?.cacheWrite;
    return undefined;
  });

  pi.on("tool_execution_start", async (event) => {
    ask?.tools.push({ name: event.toolName, id: event.toolCallId, start: now() });
  });

  pi.on("tool_execution_end", async (event) => {
    const tool = ask?.tools.find((one) => one.id === event.toolCallId);
    if (tool) {
      tool.end = now();
      tool.error = event.isError;
    }
  });

  pi.on("agent_settled", async (event) => {
    if (!run) return;
    pi.appendEntry(TIMING, { ...run, settled: now(), aborted: event.aborted });
    run = null;
    ask = null;
  });
}
