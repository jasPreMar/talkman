// A throwaway trial: speak, and what was said reaches pi as if it had been typed. `/voice` switches it on and off.
//
// pi cannot hear, so a small page in a browser does the listening with the browser's own speech-to-text, and
// posts each stretch of speech here when the speaker pauses. Each one is given to pi as a message: at once
// when pi is free. Heard while the model is still writing its first reply, it stops that reply, so that a thought
// said in pieces is answered whole. Heard later than that, it waits and joins the run under way.
//
// Nothing here knows what is being said or built. It is not part of the mode and can be thrown away whole.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const STATUS = "voice";
/** What Pablo mode says on pi's shared events when it is switched on or off: `{ on, ctx, until }`. */
const MODE = "pablo:mode";
/** What is kept in the session for each stretch of speech: its words and its times. */
const HEARD = "voice-heard";
/** What is kept each time words that waited are given to pi together: the pieces, and when. */
const GIVEN = "voice-given";
/** One port every time, so the browser remembers that this page may use the microphone. 0 is any free port. */
const PORT = Number(process.env.PABLO_VOICE_PORT ?? 3417);
const PAGE = join(dirname(fileURLToPath(import.meta.url)), "listen.html");
const CHROME = "/Applications/Google Chrome.app";
/**
 * How long a reply may have been in the writing, in milliseconds, and still be stopped for words that follow.
 * Stopping throws the reply's work away. Tried without a limit, a five-minute session lost 23 seconds that way,
 * most of it in replies stopped five to nine seconds in. 0 never stops a reply.
 */
const TAKE_BACK_MS = Number(process.env.PABLO_VOICE_TAKE_BACK_MS ?? 2000);
/** The most one stretch of speech may hold. */
const MAX_BYTES = 20_000;

export default function voice(pi: ExtensionAPI): void {
  let server: Server | null = null;
  /** What the page must send with everything, so that no other page on this machine can put words into pi. */
  let key = "";
  /** pi is at work on something. */
  let running = false;
  /** The run's first reply is written, or one of its tools has started: from here to its end nothing is stopped. */
  let acting = false;
  /** The run under way has been told to stop, and has not yet settled. */
  let stopping = false;
  /** How to stop the run under way. */
  let stop: (() => void) | null = null;
  /** When the run under way began. */
  let began = 0;

  pi.on("agent_start", async (_event, ctx) => {
    running = true;
    acting = false;
    began = Date.now();
    stop = () => ctx.abort();
  });
  // Stopping a reply whose tools have started can leave an edit made and recorded as not made. So the moment
  // the reply is written, before its first tool, is the last at which it may be stopped.
  pi.on("message_end", async (event) => {
    if (event.message.role === "assistant") acting = true;
  });
  pi.on("tool_execution_start", async () => {
    acting = true;
  });
  pi.on("agent_settled", async () => {
    running = false;
    stopping = false;
    stop = null;
    // Heard after the run's last reply, or while it was being stopped: it starts the next run.
    const text = waiting();
    if (text) give(text);
  });

  /** What was heard while pi is at work, in the order it was heard, waiting to be given. */
  const held: string[] = [];

  /**
   * Gives pi what was heard. Said while pi is at work, it waits here and not in pi: pi would hand what waits to
   * the model one message at a time, a whole reply for each, so the third thing said waits for three replies.
   * What waits here goes together, as one message, the next time the model can take it.
   *
   * Said while the model has only just begun writing the run's first reply, it is most often the rest of the same
   * thought. That reply is stopped, having changed nothing, and what was heard starts the next run when pi has settled.
   * The words before it are already in the conversation, so the model reads the whole thought, in order.
   */
  function give(text: string): "now" | "joined" | "stopped" {
    if (!running) {
      running = true;
      pi.sendUserMessage(text);
      return "now";
    }
    held.push(text);
    if (stopping || acting || !stop || Date.now() - began >= TAKE_BACK_MS) return "joined";
    stopping = true;
    stop();
    return "stopped";
  }

  /** Everything that waited, as one message: each piece on a line of its own, as it was heard. */
  function waiting(): string | null {
    if (held.length === 0) return null;
    const pieces = held.splice(0);
    pi.appendEntry(GIVEN, { pieces, given: Date.now() });
    return pieces.join("\n");
  }

  // A reply is over and its tools have run: what waited joins the run, before the model is next asked.
  pi.on("turn_end", async () => {
    // A run that is being stopped takes nothing more: what waits starts the next one.
    if (stopping) return;
    const text = waiting();
    if (text) pi.sendUserMessage(text, { deliverAs: "steer" });
  });

  async function bodyOf(request: IncomingMessage): Promise<string> {
    let raw = "";
    for await (const part of request) {
      raw += part;
      if (raw.length > MAX_BYTES) throw new Error("too long");
    }
    return raw;
  }

  async function answer(request: IncomingMessage, response: ServerResponse) {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const host = request.headers.host ?? "";
    const end = (code: number, body = "", type = "text/plain; charset=utf-8") => {
      response.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
      response.end(body);
    };
    // Only this machine's own page, holding the key, is answered.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || url.searchParams.get("t") !== key) return end(403, "Not allowed.");
    if (request.method === "GET" && url.pathname === "/") return end(200, readFileSync(PAGE, "utf8"), "text/html; charset=utf-8");
    if (request.method === "GET" && url.pathname === "/alive") return end(200, "yes");
    if (request.method === "POST" && url.pathname === "/heard") {
      let text = "";
      let times: Record<string, unknown> = {};
      try {
        const said = JSON.parse(await bodyOf(request));
        text = String(said.text ?? "").trim();
        if (said.times && typeof said.times === "object") times = said.times;
      } catch {
        return end(400, "Not understood.");
      }
      if (!text) return end(400, "Nothing was said.");
      try {
        const arrived = Date.now();
        const given = give(text);
        // For measuring the wait: when the page heard it, and when it got here. Kept in the session, never shown to the model.
        pi.appendEntry(HEARD, { text, ...times, arrived, given });
        return end(200, JSON.stringify({ given }), "application/json");
      } catch (error) {
        return end(500, String(error));
      }
    }
    return end(404, "Not here.");
  }

  function close() {
    server?.closeAllConnections();
    server?.close();
    server = null;
    key = "";
  }

  /** Opens the listening page in a small window of its own, so that it is never a hidden tab. */
  function openPage(address: string) {
    if (process.platform !== "darwin") return;
    const args = existsSync(CHROME) ? ["-na", "Google Chrome", "--args", `--app=${address}`, "--window-size=420,300"] : [address];
    spawn("open", args, { stdio: "ignore", detached: true }).unref();
  }

  /** Starts or stops listening. */
  async function listen(next: boolean, ctx: ExtensionContext) {
    if (!next) {
      if (server) close();
      ctx.ui.setStatus(STATUS, undefined);
      ctx.ui.notify("No longer listening.", "info");
      return;
    }
    if (!server) {
      const made = createServer((request, response) => void answer(request, response));
      key = randomBytes(16).toString("hex");
      try {
        await new Promise<void>((done, fail) => {
          made.once("error", fail);
          made.listen(PORT, "127.0.0.1", done);
        });
      } catch (error) {
        key = "";
        const busy = (error as NodeJS.ErrnoException).code === "EADDRINUSE";
        ctx.ui.notify(busy ? `Something is already using port ${PORT}. Another pi may be listening: switch it off there with /voice.` : `Could not start listening: ${error}`, "warning");
        return;
      }
      server = made;
    }
    const at = server.address();
    const address = `http://127.0.0.1:${typeof at === "object" && at ? at.port : PORT}/?t=${key}`;
    ctx.ui.setStatus(STATUS, "voice · listening");
    ctx.ui.notify(`Listening. Speak with the listening page open: ${address}`, "info");
    if (ctx.mode === "tui") openPage(address);
  }

  pi.registerCommand("voice", {
    description: "Listen through a page in the browser and give what is said to pi as messages (a trial)",
    handler: async (args, ctx: ExtensionContext) => {
      const asked = args.trim().toLowerCase();
      await listen(asked === "on" ? true : asked === "off" ? false : !server, ctx);
    },
  });

  // Pablo mode says when it is switched on or off, and listening goes with it. `/voice` still switches it alone.
  pi.events.on(MODE, (data) => {
    const { on, ctx, until } = data as { on: boolean; ctx: ExtensionContext; until: Promise<unknown>[] };
    if (on !== Boolean(server)) until.push(listen(on, ctx));
  });

  pi.on("session_shutdown", async () => close());
}
