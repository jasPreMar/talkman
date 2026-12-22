// Auto effort: how hard the model thinks is chosen for each ask, whatever model is in use.
//
// This is the part that knows no harness and no model. A judge (judge.ts, or the rule in rule.ts) says how
// big an ask looks; here that becomes a size, and a size becomes an effort by a setting.
//
//   small    a judge is sure it is a line or three, and the thought is whole
//   middle   everything else: the size no one has to be sure of
//   large    the judge holds it may well be large, or the words ask for a rethink
//
// It leans upward. An ask is thought about less only when a judge that was asked is sure it is small; the
// rule alone, half a thought, or a judge that was late or could not be reached, never make it small. Thinking
// too hard about a small ask costs a moment. Thinking too little about a hard one costs the change.
import { type Decision, unfinished } from "./rule.ts";
import { EFFORTS, type Effort } from "./tiers.ts";

export type Size = "small" | "middle" | "large";
export const SIZES: readonly Size[] = ["small", "middle", "large"];
export type Levels = Record<Size, Effort>;

/** How hard each size is thought about unless the settings say. */
export const LEVELS: Levels = { small: "low", middle: "medium", large: "high" };

/** The size an ask is taken to be, from what a judge or the rule decided about it, and why in plain words. */
export function sizeFor(decision: Decision, asked: string): { size: Size; why: string } {
  if (decision.tier === "deep") return { size: "large", why: decision.why };
  if (decision.tier === "standard") return { size: "middle", why: decision.why };
  if (decision.by !== "judge") return { size: "middle", why: `no judge said it is small (${decision.missed ? `the judge ${decision.missed === "late" ? "was late" : decision.missed === "failed" ? "could not be asked" : "is not set"}` : "only the rule read it"})` };
  if (unfinished(asked)) return { size: "middle", why: "the thought looks unfinished" };
  return { size: "small", why: decision.why };
}

/** How hard each size is thought about by these settings (their `effort`). Throws, saying what is wrong, when it cannot be used. */
export function levelsFrom(text: string): Levels {
  const read = JSON.parse(text) as { effort?: Record<string, unknown> };
  const levels = { ...LEVELS };
  for (const [size, effort] of Object.entries(read?.effort ?? {})) {
    if (!SIZES.includes(size as Size)) throw new Error(`"${size}" is not a size of ask. The sizes are ${SIZES.join(", ")}.`);
    if (!EFFORTS.includes(effort as Effort)) throw new Error(`The effort for a ${size} ask must be one of ${EFFORTS.join(", ")}.`);
    levels[size as Size] = effort as Effort;
  }
  return levels;
}

/** What a selector is told: what is chosen ("auto", or a fixed effort), the effort now in use, and what may be picked. */
export type OfferedEfforts = { now: "auto" | Effort; level: Effort; choices: ("auto" | Effort)[] };
/** The efforts a selector offers beside auto: a few, not all a harness has. */
const OFFERED: Effort[] = ["low", "medium", "high"];

/** What a selector is told. An effort in use that is not one of those offered is offered as one more. */
export function offeredEfforts(auto: boolean, level: Effort): OfferedEfforts {
  return { now: auto ? "auto" : level, level, choices: ["auto", ...OFFERED, ...(OFFERED.includes(level) ? [] : [level])] };
}

/** What a selector asks for, when it is auto or an effort; null when it is neither. */
export function chosenEffort(asked: unknown): "auto" | Effort | null {
  return asked === "auto" || EFFORTS.includes(asked as Effort) ? (asked as "auto" | Effort) : null;
}
