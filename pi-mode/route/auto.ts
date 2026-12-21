// Auto effort joined to pi: an effort called "auto", beside the fixed ones. With it on, the first request
// after the person's words is thought about as hard as the ask's size calls for (effort.ts), and the rest of
// that run keeps the same effort. The model is whichever is chosen: nothing here picks or names one.
//
// This file is the only part of auto effort that knows pi. A selector switches it through what `autoEffort`
// gives back; `/effort` does the same from the keyboard, and TALKMAN_EFFORT=auto starts with it on.
//
// The judge is the one the tier settings name (tiers.ts), waited for only as long as they say. Every
// decision is kept with the session (`talkman-effort` entries), so a choice can be looked into afterwards.
import { readFileSync } from "node:fs";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { LEVELS, type Levels, levelsFrom, sizeFor } from "./effort.ts";
import { lastChange, thought } from "./judge.ts";
import { decide } from "./rule.ts";
import { decisionModel, DEFAULT_TIERS, type Judge, moduleJudge } from "./router.ts";
import { EFFORTS, type Effort, judgeFrom } from "./tiers.ts";

/** A decision, as it is kept with the session. */
const DECIDED = "talkman-effort";
/** Whether auto is on, as it is kept with the session. */
const CHOSEN = "talkman-effort-auto";
const STATUS = "talkman-effort";

type Said = { role: string; content?: string | { type: string; text?: string }[]; stopReason?: string };

/** What a selector is given. */
export interface AutoEffort {
  /** Whether the effort is on auto. */
  auto(): boolean;
  /** The effort now in use. */
  effort(): Effort;
  /** Puts the effort on auto, or on a fixed effort, which switches auto off. */
  choose(effort: "auto" | Effort, ctx: ExtensionContext): void;
  /** Told each time the choice changes, so whatever shows it can follow. */
  onChange(heard: (now: { auto: boolean; effort: Effort }) => void): void;
}

export function autoEffort(pi: ExtensionAPI, env: NodeJS.ProcessEnv = process.env): AutoEffort {
  const path = env.TALKMAN_TIERS || DEFAULT_TIERS;
  let levels: Levels = LEVELS;
  // With no settings that can be used there is no judge: the rule reads the words, and no ask is small.
  let judges: Judge = (seen) => ({ ...decide(seen.asked), by: "rule", missed: "none" });
  let wrong = "";
  try {
    const text = readFileSync(path, "utf8");
    levels = levelsFrom(text);
    const setting = judgeFrom(text);
    if (setting) judges = setting.module ? moduleJudge(setting) : decisionModel(setting);
  } catch (error) {
    wrong = error instanceof Error ? error.message : String(error);
  }

  let auto = env.TALKMAN_EFFORT === "auto";
  const heard: ((now: { auto: boolean; effort: Effort }) => void)[] = [];
  /** Said once in a session: the judge did not answer, so nothing is taken to be small. */
  let toldMissing = false;

  const tell = () => {
    for (const one of heard) one({ auto, effort: pi.getThinkingLevel() as Effort });
  };
  const show = (ctx: ExtensionContext) => {
    ctx.ui.setStatus(STATUS, auto ? "effort · auto" : undefined);
    tell();
  };
  // The effort may be changed by pi itself (its own command, a key, a model that cannot think as hard):
  // whatever shows it follows.
  pi.on("thinking_level_select", async () => tell());

  function choose(effort: "auto" | Effort, ctx: ExtensionContext) {
    const was = auto;
    auto = effort === "auto";
    if (!auto) pi.setThinkingLevel(effort as Effort);
    if (auto !== was) pi.appendEntry(CHOSEN, { auto });
    show(ctx);
  }

  pi.on("session_start", async (_event, ctx) => {
    // A session that is carried on is as it was left; a new one is as it was started.
    for (const entry of ctx.sessionManager.getBranch()) if (entry.type === "custom" && entry.customType === CHOSEN) auto = (entry.data as { auto?: boolean })?.auto === true;
    toldMissing = false;
    if (auto && wrong) ctx.ui.notify(`The settings in ${path} cannot be used, so auto effort goes by the words alone. ${wrong}`, "warning");
    show(ctx);
  });

  pi.registerCommand("effort", {
    description: "How hard the model thinks: auto (chosen for each ask), or a fixed effort",
    handler: async (args, ctx) => {
      const asked = args.trim().toLowerCase();
      if (!asked) {
        ctx.ui.notify(`Effort: ${auto ? `auto (now ${pi.getThinkingLevel()})` : pi.getThinkingLevel()}`, "info");
        return;
      }
      if (asked !== "auto" && !EFFORTS.includes(asked as Effort)) {
        ctx.ui.notify(`An effort is one of auto, ${EFFORTS.join(", ")}.`, "warning");
        return;
      }
      choose(asked as "auto" | Effort, ctx);
      ctx.ui.notify(`Effort: ${auto ? "auto" : pi.getThinkingLevel()}`, "info");
    },
  });

  // Before a run begins on words of the person's. The effort is chosen once, here: a run keeps the effort it
  // began on, as it keeps its model, and thinks on from its own thoughts. The words are not yet in the
  // conversation, so they are put after what is.
  pi.on("before_agent_start", async (event, ctx) => {
    if (!auto || event.messageType !== "user") return;
    const before = ctx.sessionManager.getBranch().flatMap((entry) => (entry.type === "message" ? [entry.message as Said] : []));
    const messages: readonly Said[] = [...before, { role: "user", content: event.prompt }];
    const { asked, pieces } = thought(messages);
    if (!asked) return;
    const began = performance.now();
    const decision = await judges({ asked, before: lastChange(messages) }, ctx);
    const ms = Math.round(performance.now() - began);
    const { size, why } = sizeFor(decision, asked);
    if (pi.getThinkingLevel() !== levels[size]) pi.setThinkingLevel(levels[size]);
    // What the model is in fact told: pi keeps an effort within what the model can do.
    const effort = pi.getThinkingLevel();
    pi.appendEntry(DECIDED, { asked, pieces, size, effort, by: decision.by ?? "rule", why, ...(decision.sizes ? { sizes: decision.sizes } : {}), ...(decision.missed ? { missed: decision.missed } : {}), ms });
    if (decision.missed && decision.missed !== "none" && !toldMissing) {
      toldMissing = true;
      ctx.ui.notify(`Auto effort: the judge ${decision.missed === "late" ? "was late" : "could not be asked"}, so this ask is not taken to be small. Said once.`, "warning");
    }
    tell();
  });

  return { auto: () => auto, effort: () => pi.getThinkingLevel() as Effort, choose, onChange: (one) => void heard.push(one) };
}
