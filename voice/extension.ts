// Talkman's hearing: speak, and what was said reaches pi as if it had been typed. `/voice` switches it on and off.
// It is off each time Talkman mode starts, until the designer turns it on.
//
// The microphone is heard by the ear (ear.mjs): one program for the whole machine, however many Talkmans are
// running, with the one microphone and the one model on this machine that turns the sound into words. The first
// pi that listens starts it, and each pi is a client of it, given words only while it is that pi's turn
// (turn.mjs). Each time the speaker goes quiet the words so far are given to pi as a message: at once when pi is free. Heard while the model is still
// writing its first reply, they stop that reply, so that a thought said in pieces is answered whole. Heard later
// than that, they wait and join the run under way.
//
// Nothing here knows what is being said or built.
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { settings } from "./ear.mjs";
import { connectEar } from "./ears.mjs";
import { talkmanHome } from "./home.mjs";
import { Turn } from "./turn.mjs";

const STATUS = "voice";
/** What Talkman mode says on pi's shared events when it is switched on or off: `{ on, ctx, until }`. */
const MODE = "talkman:mode";
/** What Talkman mode says on pi's shared events when a page says something: what the page said, with its `type`. */
const PAGE = "talkman:page";
/**
 * What is said on pi's shared events when listening starts or stops, or the computer starts or stops being heard:
 * `{ on, computer }`. `computer` is "on", "off", or "none" when this machine has no way to hear what it plays.
 */
const SET = "talkman:voice";
/** What is kept in the session for each stretch of speech: its words and its times. */
const HEARD = "voice-heard";
/** What is kept each time words that waited are given to pi together: the pieces, and when. */
const GIVEN = "voice-given";
const HERE = dirname(fileURLToPath(import.meta.url));
/**
 * What the ear hears with: the model, kept outside the repository (`setup.sh` fetches it), the quiet that ends a
 * stretch, and a recording to play in place of the microphone, for the tests. The ear this pi starts is given
 * the same settings; one that is there already keeps its own.
 */
const HEARING = settings();
const MODEL = HEARING.model;
const RECORDING = HEARING.file;
/** Another listener named in place of the real one, for the tests: it needs neither the packages nor the model. */
const STAND_IN = Boolean(process.env.TALKMAN_VOICE_LISTENER);
/**
 * A pi with no terminal that a person still speaks to: with "1" here it hears the microphone as a pi at a
 * terminal does. Talkman for websites starts each tab's pi so, as the person is at the browser.
 */
const HEARS_ANYWAY = process.env.TALKMAN_VOICE_HEAR === "1";
/**
 * The microphone is off each time the mode starts, and the designer turns it on: listening that began by itself
 * was hearing him before he meant it to. With "on" here it starts with the mode, as it once did.
 */
const STARTS_ON = process.env.TALKMAN_VOICE_START === "on";
/**
 * The program that writes what the computer plays to its output (tap/, built by `setup.sh` and kept outside the
 * repository). Only macOS has one, unless another is named here.
 */
const TAP = process.env.TALKMAN_VOICE_TAP ?? (process.platform === "darwin" ? join(talkmanHome(), "bin", "tap") : null);
/**
 * A door for words that were not spoken: with a port named here (0 is any free one), words posted to it on this
 * machine are taken as heard. The tests and the test rig say their words through it. Not open otherwise.
 */
const DOOR = process.env.TALKMAN_VOICE_PORT;
/** The most of the words being said that the footer shows: their end. */
const SHOWN = 60;
/** What the footer says while this pi listens and another hears: nothing said is given to this one. */
const ELSEWHERE = "voice · paused · another Talkman hears";
/** What the footer says while the mode is on and the microphone is off: at the start, or muted. */
const OFF = "voice · off";
/**
 * How long a reply may have been in the writing, in milliseconds, and still be stopped for words that follow.
 * Stopping throws the reply's work away. Tried without a limit, a five-minute session lost 23 seconds that way,
 * most of it in replies stopped five to nine seconds in. 0 never stops a reply.
 */
const TAKE_BACK_MS = Number(process.env.TALKMAN_VOICE_TAKE_BACK_MS ?? 2000);
/** The most one stretch of speech may hold. */
const MAX_BYTES = 20_000;
/**
 * How often a pi that is listening looks whether it is still the one that hears, in milliseconds. The ear says
 * so at once; this is for a pi that listens with no microphone, at its door alone.
 */
const LOOK_MS = 250;

/** The way to the ear (ears.mjs), which looks to this pi like the thread that heard once did. */
type Ear = { on(event: "message", listener: (said: never) => void): unknown; postMessage(message: unknown): void };

export default function voice(pi: ExtensionAPI): void {
  /** Listening is switched on. */
  let on = false;
  /** Talkman mode is on. */
  let moded = false;
  /**
   * Of every pi that listens, one is given what is heard: the one last turned to (see turn.mjs). Whether that
   * is this one, as last looked, or as the ear last said (`told`, undefined until it has, or since this pi took
   * the turn and the ear has not yet said so).
   */
  const turn = new Turn();
  let hearing = true;
  let told: boolean | undefined;
  /** A voice is being heard: from the first words of a stretch until it is over. */
  let speaking = false;
  const spoke = (now: boolean) => {
    if (now === speaking) return;
    speaking = now;
    tell();
  };
  let looking: ReturnType<typeof setInterval> | undefined;
  /** Stops following the keys pressed in this pi's terminal. */
  let unfollow: (() => void) | undefined;
  /** pi itself, as last given: a page may ask for listening to be switched. */
  let last: ExtensionContext | null = null;
  /** The way to the ear, while this pi listens with the microphone. */
  let ears: Ear | null = null;
  /** The way to the ear for what the computer plays, while that is asked for. Off each time listening starts. */
  let tap: Ear | null = null;
  /** Whether the computer is to be heard while pi listens. It is kept while listening is off, and goes on and off with it. */
  let wanted = false;
  /** The microphones there are, as the ear last said, and the one chosen: null is the machine's own choice. */
  let mics: { id: string; name: string; isDefault: boolean }[] = [];
  let chosen: string | null = null;
  /** The microphone in use, by its id: the one chosen, or the machine's own. */
  const micNow = () => (chosen && mics.some((one) => one.id === chosen) ? chosen : mics.find((one) => one.isDefault)?.id);
  let server: Server | null = null;
  /** What must be sent with words posted at the door, so that no page on this machine can put words into pi. */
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
    // Only this machine, holding the key, is answered.
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || url.searchParams.get("t") !== key) return end(403, "Not allowed.");
    if (request.method === "GET" && url.pathname === "/alive") return end(200, "yes");
    if (request.method === "POST" && url.pathname === "/heard") {
      let text = "";
      let times: Record<string, unknown> = {};
      try {
        const said = JSON.parse(await bodyOf(request));
        text = String(said.text ?? "").trim();
        if (said.times && typeof said.times === "object") times = said.times;
        // Words marked as the microphone's are words every pi heard: they are taken only by the one that hears.
        if (said.shared === true && !look()) return end(200, JSON.stringify({ given: "elsewhere" }), "application/json");
      } catch {
        return end(400, "Not understood.");
      }
      if (!text) return end(400, "Nothing was said.");
      try {
        const arrived = Date.now();
        const given = give(text);
        // For measuring the wait: when it was heard, and when it got here. Kept in the session, never shown to the model.
        pi.appendEntry(HEARD, { text, ...times, arrived, given });
        return end(200, JSON.stringify({ given }), "application/json");
      } catch (error) {
        return end(500, String(error));
      }
    }
    return end(404, "Not here.");
  }

  /** How things stand, said to whoever follows: the mode tells the pages. */
  const tell = () =>
    pi.events.emit(SET, { on: on && hearing, speaking: on && hearing && speaking, computer: !TAP || !existsSync(TAP) ? "none" : tap || (!on && wanted) ? "on" : "off", mics: mics.map(({ id, name }) => ({ id, name })), mic: micNow() });
  /** What the footer says while nothing is being said. */
  const idle = () => (!hearing ? ELSEWHERE : tap ? "voice · listening · computer" : "voice · listening");

  /**
   * Looks whether this pi is the one that hears, and gives that: as the ear says, when it has. When it has
   * changed, the footer and the pages say how it now is. One that no longer hears shows no voice, and words
   * half heard are no longer shown.
   */
  function look(): boolean {
    const now = on && (ears && told !== undefined ? told : turn.mine());
    if (now === hearing || !on) return now;
    hearing = now;
    speaking = false;
    tell();
    last?.ui.setStatus(STATUS, idle());
    return now;
  }
  /** This pi was turned to: it is the one that hears from now on, if it is listening. The ear is asked to look at once. */
  function turned() {
    if (!on) return;
    turn.take();
    told = undefined;
    ears?.postMessage({ kind: "look" });
    look();
  }

  /** Leaves the ear. The ear goes on for any other Talkman, and ends by itself a few seconds after the last. */
  function end(thread: Ear | null) {
    thread?.postMessage({ kind: "stop" });
  }

  /** Stops listening. `muted`, it is only for a while: this pi keeps its turn, and no other starts to hear because of it. */
  function close(muted = false) {
    on = false;
    clearInterval(looking);
    unfollow?.();
    unfollow = undefined;
    turn.leave();
    if (!muted) turn.release();
    hearing = true;
    told = undefined;
    speaking = false;
    end(tap);
    tap = null;
    tell();
    end(ears);
    ears = null;
    server?.closeAllConnections();
    server?.close();
    server = null;
    key = "";
  }

  /** Why the listening could not go on, in words for the person, with what to do about it. */
  function trouble(why: string, detail: string): string {
    const setup = `sh ${join(HERE, "setup.sh")}`;
    if (why === "packages") return `Talkman cannot hear yet: its packages are not here. Run this once, then /voice: ${setup}`;
    if (why === "model") return `Talkman cannot hear yet: the model that turns sound into words is not on this machine. Run this once (a 465 MB download), then /voice: ${setup}`;
    if (why === "tap") return `Talkman cannot hear the computer yet: the program that taps its sound is not built. Run this once, then /voice computer: ${setup}`;
    if (why === "program") return `Talkman can no longer hear the computer: ${detail}. If macOS asked whether to allow recording of system audio, allow it in System Settings, Privacy & Security, then /voice computer.`;
    if (why === "ear") return `Talkman cannot hear: ${detail}.`;
    if (why === "silent") return `Talkman is listening, and ${detail}. Allow this terminal the microphone in System Settings, Privacy & Security, Microphone. Then quit the terminal, open it again, and start Talkman.`;
    return `Talkman cannot hear: ${detail}`;
  }

  /**
   * Joins the ear, for the microphone or with `program` for what that program writes, and gives what it hears to
   * pi. Says so, and gives null, when it cannot.
   */
  function hear(ctx: ExtensionContext, program?: string): Ear | null {
    // Seen here, before the ear is joined, so that the commonest trouble is said at once. The ear says it too.
    const missing = STAND_IN ? null : !existsSync(join(HERE, "node_modules", "sherpa-onnx-node")) ? "packages" : !existsSync(join(MODEL, "tokens.txt")) ? "model" : null;
    if (missing) {
      ctx.ui.notify(trouble(missing, MODEL), "warning");
      return null;
    }
    const made: Ear = connectEar({ device: program ? null : chosen, program });
    /** This is still the way to the ear for its source. */
    const mine = () => (program ? tap : ears) === made;
    made.on("message", (said: { kind: string; on?: boolean; text?: string; times?: Record<string, unknown>; why?: string; detail?: string; list?: { id: string; name: string; isDefault: boolean }[] }) => {
      if (!mine()) return;
      // The ear says at once whether this pi is the one that hears, and whenever that changes.
      if (said.kind === "hears") {
        if (program) return;
        told = said.on === true;
        return void look();
      }
      // The turn moved to another Talkman, and the computer is no longer heard.
      if (said.kind === "computer" && said.on === false) {
        wanted = false;
        end(made);
        tap = null;
        tell();
        return ctx.ui.setStatus(STATUS, idle());
      }
      // The ear went, and another is being started: said once.
      if (said.kind === "lost") {
        if (program) return;
        told = undefined;
        spoke(false);
        return ctx.ui.notify("Talkman stopped hearing: its listener ended, and is being started again.", "warning");
      }
      if (said.kind === "back") return;
      if (said.kind === "devices" && Array.isArray(said.list)) {
        mics = said.list;
        return tell();
      }
      // Another pi is the one that hears: what this one heard is let go.
      if ((said.kind === "words" || said.kind === "settled") && !look()) return;
      if (said.kind === "settled" || said.kind === "failed") spoke(false);
      if (said.kind === "words" && said.text) {
        spoke(true);
        const words = said.text.length > SHOWN ? `…${said.text.slice(-SHOWN)}` : said.text;
        ctx.ui.setStatus(STATUS, `voice · ${words}`);
      } else if (said.kind === "settled" && said.text) {
        const arrived = Date.now();
        const given = give(said.text);
        pi.appendEntry(HEARD, { text: said.text, ...said.times, arrived, given, ...(program ? { source: "computer" } : {}) });
        ctx.ui.setStatus(STATUS, idle());
      } else if (said.kind === "failed") {
        ctx.ui.notify(trouble(said.why ?? "", said.detail ?? ""), "warning");
        // Silence may be a microphone that is switched off for the moment: listening goes on. Anything else ends it.
        if (said.why !== "silent") lost();
      }
    });
    /** The ear can hear no more for this pi. Without the computer, listening goes on; without the microphone, it ends. */
    function lost() {
      spoke(false);
      if (!program) {
        close();
        return ctx.ui.setStatus(STATUS, undefined);
      }
      end(made);
      tap = null;
      tell();
      ctx.ui.setStatus(STATUS, idle());
    }
    return made;
  }

  /** Starts or stops hearing what the computer plays. Listening is started for it when it is off. */
  async function computer(next: boolean, ctx: ExtensionContext) {
    last = ctx;
    if (!next) {
      wanted = false;
      if (!tap) return tell();
      end(tap);
      tap = null;
      tell();
      ctx.ui.setStatus(STATUS, idle());
      return void ctx.ui.notify("No longer hearing the computer.", "info");
    }
    if (tap) return;
    if (!TAP) return void ctx.ui.notify("Talkman cannot hear the computer on this machine.", "warning");
    if (!existsSync(TAP)) return void ctx.ui.notify(trouble("tap", TAP), "warning");
    if (!on) await listen(true, ctx);
    if (!on) return;
    // Only the Talkman that hears hears the computer: asking for it is turning to this one.
    turned();
    tap = hear(ctx, TAP);
    if (!tap) return;
    wanted = true;
    tell();
    ctx.ui.setStatus(STATUS, idle());
    ctx.ui.notify("Hearing the computer too: anything it plays is taken as said.", "info");
  }

  /** Sets whether the computer is heard while pi listens, without starting to listen: for a page's switch while the microphone is off. */
  function want(next: boolean, ctx: ExtensionContext) {
    if (on) return computer(next, ctx);
    if (next && (!TAP || !existsSync(TAP))) return void ctx.ui.notify(TAP ? trouble("tap", TAP) : "Talkman cannot hear the computer on this machine.", "warning");
    wanted = next;
    tell();
  }

  /** Listens with another microphone: one named by its id, or by some of its name. */
  function pick(asked: string, ctx: ExtensionContext) {
    const low = asked.toLowerCase();
    const found = mics.find((one) => one.id === asked) ?? mics.find((one) => one.name.toLowerCase().includes(low));
    if (!found) return void ctx.ui.notify(mics.length ? `No microphone is called that. There are: ${mics.map((one) => one.name).join(", ")}.` : "No microphone can be chosen here: pi listens with the machine's own.", "warning");
    chosen = found.id;
    // The ear listens with the microphone of the Talkman that hears.
    ears?.postMessage({ kind: "mic", id: chosen });
    tell();
    ctx.ui.notify(`Listening with ${found.name}.`, "info");
  }

  /** Opens the door for words that were not spoken, and says where it is. Gives false when it cannot. */
  async function door(ctx: ExtensionContext): Promise<boolean> {
    const made = createServer((request, response) => void answer(request, response));
    key = randomBytes(16).toString("hex");
    try {
      await new Promise<void>((done, fail) => {
        made.once("error", fail);
        made.listen(Number(DOOR), "127.0.0.1", done);
      });
    } catch (error) {
      key = "";
      const busy = (error as NodeJS.ErrnoException).code === "EADDRINUSE";
      ctx.ui.notify(busy ? `Something is already using port ${DOOR}. Another pi may be listening: switch it off there with /voice.` : `Could not start listening: ${error}`, "warning");
      return false;
    }
    server = made;
    return true;
  }

  /** Says that pi is listening, and where the door for words is when it is open. */
  function announce(ctx: ExtensionContext) {
    ctx.ui.setStatus(STATUS, idle());
    const at = server?.address();
    ctx.ui.notify(at && typeof at === "object" ? `Listening. Words may be posted to: http://127.0.0.1:${at.port}/?t=${key}` : "Listening. Speak.", "info");
  }

  /**
   * Whether there is a microphone for this pi: a person is at its terminal, or a recording is named, or it is
   * said that a person speaks to it from elsewhere. Run by a script, pi has no one to hear.
   */
  const speaker = (ctx: ExtensionContext) => ctx.mode === "tui" || Boolean(RECORDING) || HEARS_ANYWAY;

  /** Starts or stops listening. `muted` is a stop asked for by itself, with `/voice` or a page's button, and not the mode ending. */
  async function listen(next: boolean, ctx: ExtensionContext, muted = false) {
    last = ctx;
    if (!next) {
      close(muted);
      ctx.ui.setStatus(STATUS, muted && moded ? OFF : undefined);
      ctx.ui.notify("No longer listening.", "info");
      return;
    }
    if (on) return announce(ctx);
    const heard = speaker(ctx);
    if (DOOR !== undefined && !(await door(ctx))) return;
    if (heard && !(ears = hear(ctx))) return close();
    if (!heard && !server) return void ctx.ui.notify("Nothing to listen with: pi is not at a terminal.", "warning");
    on = true;
    // A pi that starts listening is the one turned to. It keeps looking whether it still is.
    turn.join();
    turn.take();
    hearing = true;
    looking = setInterval(look, LOOK_MS);
    looking.unref();
    // A key pressed in this pi's terminal turns to it, before anything is sent: starting to type is turning to it.
    if (ctx.mode === "tui" && typeof ctx.ui.onTerminalInput === "function") {
      unfollow?.();
      unfollow = ctx.ui.onTerminalInput(() => {
        if (on && !hearing) turned();
        return undefined;
      });
    }
    // The computer is heard again if it was when listening stopped.
    if (wanted && TAP && existsSync(TAP)) tap = hear(ctx, TAP);
    tell();
    announce(ctx);
  }

  pi.registerCommand("voice", {
    description: "Stop or start listening to the microphone. /voice computer: stop or start hearing what the computer plays too. /voice mic: the microphones there are; with a name, listen with that one",
    handler: async (args, ctx: ExtensionContext) => {
      const asked = args.trim().toLowerCase();
      const [first, second] = asked.split(/\s+/);
      if (first === "computer") return computer(second === "on" ? true : second === "off" ? false : !tap, ctx);
      if (first === "mic") {
        const name = args.trim().slice(first.length).trim();
        if (name) return pick(name, ctx);
        const now = micNow();
        return void ctx.ui.notify(mics.length ? `Microphones: ${mics.map((one) => (one.id === now ? `${one.name} (in use)` : one.name)).join(", ")}. /voice mic and a name listens with that one.` : "pi listens with the machine's own microphone: no others can be said here.", "info");
      }
      await listen(asked === "on" ? true : asked === "off" ? false : !on, ctx, true);
    },
  });

  // Talkman mode says when it is switched on or off. Listening stops with it, but does not start with it: the
  // microphone is off at each start, and the page's microphone or `/voice` turns it on. Unless it is said that it
  // starts on, or this pi has nothing to hear with but its door: then no microphone is opened, and a script's
  // words are taken from the start, as before.
  pi.events.on(MODE, (data) => {
    const { on: mode, ctx, until } = data as { on: boolean; ctx: ExtensionContext; until: Promise<unknown>[] };
    moded = mode;
    last = ctx;
    if (!mode) {
      // A pi that was muted when its mode ends has kept its turn until now.
      turn.release();
      if (on) return void until.push(listen(false, ctx));
      return ctx.ui.setStatus(STATUS, undefined);
    }
    if (on) return;
    if (STARTS_ON || !speaker(ctx)) return void until.push(listen(true, ctx));
    // Off, and plainly so: the page shows its microphone off, ready to be turned on, and no other Talkman's turn is taken.
    tell();
    ctx.ui.setStatus(STATUS, OFF);
  });

  // A page may ask for listening to be switched, as `/voice` does.
  pi.events.on(PAGE, (data) => {
    const type = (data as { type?: unknown }).type;
    // A page that is brought to the front or clicked says so: its pi is the one turned to.
    if (type === "front") turned();
    // A pi that listens while another hears shows as muted on its page: the button there makes it the one that hears.
    if (type === "voice" && last) on && !hearing ? turned() : void listen(!on, last, true);
    // The page's switch for the computer is a setting: with the microphone off it is kept for when it is on again.
    if (type === "computer" && last) void want(on ? !tap : !wanted, last);
    if (type === "mic" && last && typeof (data as { id?: unknown }).id === "string") pick((data as { id: string }).id, last);
  });

  // Something typed in this pi's terminal turns to it too. What the hearing itself gives pi does not.
  pi.on("input", async (event) => {
    if (event.source !== "extension") turned();
    return { action: "continue" as const };
  });

  pi.on("session_shutdown", async () => close());
}
