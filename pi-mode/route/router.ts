// The join between the rule and pi: one model to choose, "pablo/auto", that sends each ask to the model
// playing its tier. This file is the only part of the routing that knows pi; the judging is in rule.ts and
// the settings in tiers.ts, and neither knows any harness.
//
// It does something only when pablo/auto is the model chosen (`--model pablo/auto`, or /model). Otherwise
// nothing is different. Which model plays each tier is read from the file PABLO_TIERS names, and from the
// settings that come with the mode (tiers.json, beside this file) when it names none.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Classify, judged, lastChange, type Seen } from "./judge.ts";
import { decide, type Decision } from "./rule.ts";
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
    const model = ctx.modelRegistry.findOfType("classifier", setting.provider, setting.model);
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

/**
 * Makes pablo/auto a model that can be chosen, when the tier settings can be used. `judge` is who says which
 * tier an ask is for: the decision model the settings name, and the rule when they name none, unless
 * another is given.
 */
export function routing(pi: ExtensionAPI, judge?: Judge, env: NodeJS.ProcessEnv = process.env) {
  const path = env.PABLO_TIERS || DEFAULT_TIERS;
  let tiers: Tiers;
  let judges: Judge;
  try {
    const text = readFileSync(path, "utf8");
    tiers = tiersFrom(text);
    const setting = judgeFrom(text);
    judges = judge ?? (setting ? decisionModel(setting) : (seen) => decide(seen.asked));
  } catch (error) {
    // Said once, when there is someone to say it to. pi runs as it did.
    const why = error instanceof Error ? error.message : String(error);
    let said = false;
    pi.on("session_start", async (_event, ctx: ExtensionContext) => {
      if (said) return;
      said = true;
      ctx.ui.notify(`The tier settings in ${path} cannot be used, so each ask goes to the model chosen. ${why}`, "warning");
    });
    return;
  }

  pi.registerVirtualModel({
    provider: "pablo",
    id: "auto",
    name: "Pablo: the right size for each ask",
    thinkingLevels: [...EFFORTS],
    async route(request, ctx) {
      // A run stays with the model it began on: only the first request after the person's words is judged.
      // The model that has the conversation so far keeps what it has read, and thinks on from its own thoughts.
      const kept = request.reason === "retry" ? (request.failed ?? request.previous) : request.reason === "continuation" ? request.previous : undefined;
      if (kept) return { model: kept.model, thinkingLevel: kept.thinkingLevel ?? "medium" };
      // What is asked outside a run (a summary of a long conversation, say) is ordinary work.
      const { tier } = request.reason === "user" ? await judges({ asked: askedIn(request.messages as readonly Said[]), before: lastChange(request.messages as readonly Said[]) }, ctx) : { tier: "standard" as const };
      const player = nearest(tiers, tier);
      const model = ctx.modelRegistry.find(player.provider, player.model);
      if (!model) throw new Error(`The ${player.name} tier is set to ${player.provider}/${player.model}, which is not a model pi has. Check ${path}.`);
      return { model, thinkingLevel: player.effort };
    },
  });
}
