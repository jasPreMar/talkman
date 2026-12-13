// The join between the rule and pi: one model to choose, "pablo/auto", that sends each ask to the model
// playing its tier. This file is the only part of the routing that knows pi; the judging is in rule.ts and
// the settings in tiers.ts, and neither knows any harness.
//
// It is there only when PABLO_TIERS names a settings file, and it does something only when pablo/auto is the
// model chosen (`--model pablo/auto`, or /model). Otherwise nothing is different.
import { readFileSync } from "node:fs";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { decide, type Decision } from "./rule.ts";
import { EFFORTS, nearest, type Tiers, tiersFrom } from "./tiers.ts";

/** What was asked, as a judge is given it. A judge may ask a model; the rule does not. */
export type Judge = (asked: string) => Decision | Promise<Decision>;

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
 * Makes pablo/auto a model that can be chosen, when PABLO_TIERS names settings that can be used. `judge` is
 * who says which tier an ask is for: the rule, unless another is given.
 */
export function routing(pi: ExtensionAPI, judge: Judge = decide, env: NodeJS.ProcessEnv = process.env) {
  const path = env.PABLO_TIERS;
  if (!path) return;
  let tiers: Tiers;
  try {
    tiers = tiersFrom(readFileSync(path, "utf8"));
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
      const { tier } = request.reason === "user" ? await judge(askedIn(request.messages as readonly Said[])) : { tier: "standard" as const };
      const player = nearest(tiers, tier);
      const model = ctx.modelRegistry.find(player.provider, player.model);
      if (!model) throw new Error(`The ${player.name} tier is set to ${player.provider}/${player.model}, which is not a model pi has. Check ${path}.`);
      return { model, thinkingLevel: player.effort };
    },
  });
}
