// The join between the rule and pi: one model to choose, "talkman/auto", that sends each ask to the model
// playing its tier. This file is the only part of the routing that knows pi; the judging is in rule.ts and
// the settings in tiers.ts, and neither knows any harness.
//
// It does something only when talkman/auto is the model chosen (`--model talkman/auto`, or /model). Otherwise
// nothing is different. Which model plays each tier is read from the file TALKMAN_TIERS names, and from the
// settings that come with the mode (tiers.json, beside this file) when it names none.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { CARRY_ON, type Classify, judged, lastChange, type Seen } from "./judge.ts";
import { decide, type Decision, type Tier } from "./rule.ts";
import { EFFORTS, judgeFrom, type JudgeSetting, nearest, type Tiers, tiersFrom } from "./tiers.ts";

/** The settings that come with the mode: the only place in it a model is named. */
export const DEFAULT_TIERS = join(dirname(fileURLToPath(import.meta.url)), "tiers.json");

/** Who says which tier an ask is for. A judge may ask a model; the rule does not. */
export type Judge = (seen: Seen, ctx: ExtensionContext) => Decision | Promise<Decision>;

/**
 * The judge the settings name: a decision model, asked through pi and waited for only so long. Where pi has
 * no such model, or no key for it, or it has no answer in time, the rule says.
 */
export function decisionModel(setting: JudgeSetting): Judge {
  return (seen, ctx) => {
    const model = setting.provider && setting.model ? ctx.modelRegistry.findOfType("classifier", setting.provider, setting.model) : undefined;
    if (!model) return decide(seen.asked);
    const classify: Classify = async (asking, signal) => {
      const result = await ctx.modelRegistry.classify(model, asking, { signal });
      const answer = result.stopReason === "stop" ? result.answers.size : undefined;
      if (answer?.type !== "choice") return null;
      const { small = 0, middle = 0, large = 0 } = answer.probabilities;
      return { small, middle, large };
    };
    return judged(seen, classify, setting.within);
  };
}

/**
 * A judge that is a file: its default export is asked, and waited for only so long. When it cannot be loaded,
 * fails or is late, the rule says.
 */
export function moduleJudge(setting: JudgeSetting): Judge {
  let loaded: Promise<((seen: Seen) => Decision | Promise<Decision>) | null> | undefined;
  return async (seen) => {
    loaded ??= import(pathToFileURL(setting.module!).href).then((made) => (typeof made.default === "function" ? made.default : null)).catch(() => null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), setting.within)));
    try {
      const judge = await loaded;
      const said = judge ? await Promise.race([Promise.resolve(judge(seen)).catch(() => null), late]) : null;
      return said ? { by: "judge", ...said } : { ...decide(seen.asked), by: "rule", missed: judge ? "late" : "failed" };
    } finally {
      clearTimeout(timer);
    }
  };
}

/** What a run that is moved up is restarted with: a note to the model, shown to no one. */
const MOVED = "talkman-route";

type Part = { type: string; text?: string };
type Said = { role: string; content?: string | Part[] };

const textOf = (content: Said["content"]) => (typeof content === "string" ? content : (content ?? []).map((part) => (part.type === "text" ? (part.text ?? "") : "")).join("\n"));

/**
 * The person's words that a run is for: the first thing said since the model last spoke. What the harness
 * adds to an ask comes after it, and is not the person's.
 */
export function askedIn(messages: readonly Said[]): string {
  let from = messages.length;
  while (from > 0 && messages[from - 1].role !== "assistant") from -= 1;
  const first = messages.slice(from).find((message) => message.role === "user");
  return first ? textOf(first.content) : "";
}

/** What the mode is told of the routing. */
export interface Routing {
  /** A run was stopped only to be started again on a larger model: it is not over, and nothing is to be said of it. */
  moving(): boolean;
}

/**
 * Makes talkman/auto a model that can be chosen, when the tier settings can be used. `judge` is who says which
 * tier an ask is for: the judge the settings name, and the rule when they name none, unless another is given.
 *
 * The race. A judge that takes time is not waited for: the model playing the fast tier is started at once,
 * and the judge decides beside it. Most asks are small, and lose no time to being judged. When the judge
 * says an ask is for a larger tier while the fast model has yet to write anything, that run is stopped,
 * having changed nothing, and started again on the larger model. Once the fast model has begun to write its
 * change the run is left alone: stopping a change half made is worse than a small model making it.
 */
export function routing(pi: ExtensionAPI, judge?: Judge, env: NodeJS.ProcessEnv = process.env): Routing {
  const still: Routing = { moving: () => false };
  const path = env.TALKMAN_TIERS || DEFAULT_TIERS;
  let tiers: Tiers;
  let judges: Judge;
  let race = true;
  try {
    const text = readFileSync(path, "utf8");
    tiers = tiersFrom(text);
    const setting = judgeFrom(text);
    race = setting?.race ?? true;
    judges = judge ?? (setting?.module ? moduleJudge(setting) : setting ? decisionModel(setting) : (seen) => decide(seen.asked));
  } catch (error) {
    // Said once, when there is someone to say it to. pi runs as it did.
    const why = error instanceof Error ? error.message : String(error);
    let said = false;
    pi.on("session_start", async (_event, ctx: ExtensionContext) => {
      if (said) return;
      said = true;
      ctx.ui.notify(`The tier settings in ${path} cannot be used, so each ask goes to the model chosen. ${why}`, "warning");
    });
    return still;
  }

  /** Which run is under way: a judge's answer counts only for the run it was asked in. */
  let run = 0;
  let running = false;
  /** The model has begun to write its change, or a tool has started: from here the run is left alone. */
  let acting = false;
  let stop: (() => void) | null = null;
  /** The run under way is being stopped to be started again on this tier. */
  let moving: Tier | null = null;
  /** The tier the next request goes to, already judged: a run moved up starts here. */
  let next: Tier | null = null;

  pi.on("agent_start", async (_event, ctx) => {
    run += 1;
    running = true;
    acting = false;
    stop = () => ctx.abort();
  });
  pi.on("message_update", async (event) => {
    const typed = event.assistantMessageEvent.type;
    if (typed === "text_delta" || typed.startsWith("toolcall")) acting = true;
  });
  pi.on("message_end", async (event) => {
    if (event.message.role === "assistant") acting = true;
  });
  pi.on("tool_execution_start", async () => {
    acting = true;
  });
  pi.on("agent_settled", async (_event, ctx) => {
    running = false;
    stop = null;
    if (!moving) return;
    next = moving;
    // Started again once everything that listens for the run's end has heard it. If something else has
    // started a run by then (more words were heard, say), that run takes the tier.
    setTimeout(() => {
      moving = null;
      if (ctx.isIdle()) pi.sendMessage({ customType: MOVED, content: CARRY_ON, display: false }, { triggerTurn: true });
    }, 0);
  });

  const player = (tier: Tier, ctx: ExtensionContext) => {
    const playing = nearest(tiers, tier);
    const model = ctx.modelRegistry.find(playing.provider, playing.model);
    if (!model) throw new Error(`The ${playing.name} tier is set to ${playing.provider}/${playing.model}, which is not a model pi has. Check ${path}.`);
    return { model, thinkingLevel: playing.effort };
  };

  pi.registerVirtualModel({
    provider: "talkman",
    id: "auto",
    name: "Talkman: the right size for each ask",
    thinkingLevels: [...EFFORTS],
    async route(request, ctx) {
      // A run moved up starts on the tier the judge gave it.
      if (next && request.reason !== "direct" && request.reason !== "retry") {
        const tier = next;
        next = null;
        return player(tier, ctx);
      }
      // A run stays with the model it began on: only the first request after the person's words is judged.
      // The model that has the conversation so far keeps what it has read, and thinks on from its own thoughts.
      const kept = request.reason === "retry" ? (request.failed ?? request.previous) : request.reason === "continuation" ? request.previous : undefined;
      if (kept) return { model: kept.model, thinkingLevel: kept.thinkingLevel ?? "medium" };
      // What is asked outside a run (a summary of a long conversation, say) is ordinary work.
      if (request.reason !== "user") return player("standard", ctx);
      const said = judges({ asked: askedIn(request.messages as readonly Said[]), before: lastChange(request.messages as readonly Said[]) }, ctx);
      // A judge that answers at once (the rule), and one that is to be waited for, say where the ask goes.
      if (!(said instanceof Promise)) return player(said.tier, ctx);
      if (!race) return player((await said).tier, ctx);
      const mine = run;
      const fast = nearest(tiers, "fast");
      void said
        .then((decision) => {
          // Too late, or nothing to do: the run is over or another has begun, the model is already writing,
          // or the tier the judge names is played by the model that is already at work.
          if (mine !== run || !running || acting || moving || !stop) return;
          if (nearest(tiers, decision.tier).name === fast.name) return;
          moving = decision.tier;
          stop();
        })
        .catch(() => undefined);
      return player("fast", ctx);
    },
  });

  return { moving: () => moving !== null };
}
