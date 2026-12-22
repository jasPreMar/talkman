// Which model plays each tier: a setting, so no model or host is named anywhere in the mode's code.
//
// The settings are JSON, one entry for each tier that is used:
//
//   { "fast":     { "provider": "…", "model": "…", "effort": "low" },
//     "standard": { "provider": "…", "model": "…" },
//     "deep":     { "provider": "…", "model": "…", "effort": "high" } }
//
// `provider` and `model` are named as the harness names them. `effort` is how hard the model is to think,
// "medium" unless said. A tier may be left out: the nearest one that is set stands in for it. `label` is a
// short name to show for the model where one is picked by hand ("label": "…"); without it the model's own is shown.
//
// Beside the tiers the settings may name a judge, a decision model that says which tier an ask is for:
//
//     "judge":    { "provider": "…", "model": "…", "within": 400, "race": true }
//
// `within` is how many milliseconds it is waited for, 400 unless said. Without a judge, or when it cannot be
// reached or is late, the rule (rule.ts) says. `race` is whether the fast model starts at once while the
// judge decides (true unless said). In place of a decision model the judge may be `"module"`, the path of a
// file whose default export answers the same question.
//
// And how hard each size of ask is thought about when the effort is on auto (effort.ts):
//
//     "effort":   { "small": "low", "middle": "medium", "large": "high" }
//
// And models to offer for picking besides those that play the tiers (picker.ts), which play none:
//
//     "also":     [{ "provider": "…", "model": "…", "label": "…" }]
import { TIERS, type Tier } from "./rule.ts";

export const EFFORTS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export interface Player {
  provider: string;
  model: string;
  effort: Effort;
  /** A short name to show for the model. Not there when none is given. */
  label?: string;
}
export type Tiers = Partial<Record<Tier, Player>>;

/** The tiers these settings name. Throws, saying what is wrong, when they cannot be used. */
export function tiersFrom(text: string): Tiers {
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    throw new Error("The tier settings are not JSON.");
  }
  if (!read || typeof read !== "object" || Array.isArray(read)) throw new Error(`The tier settings must name tiers: ${TIERS.join(", ")}.`);
  const tiers: Tiers = {};
  for (const [name, value] of Object.entries(read)) {
    if (name === "judge" || name === "effort" || name === "also") continue;
    if (!TIERS.includes(name as Tier)) throw new Error(`"${name}" is not a tier. The tiers are ${TIERS.join(", ")}.`);
    const { provider, model, effort = "medium", label } = (value ?? {}) as Record<string, unknown>;
    if (typeof model !== "string" || !model) throw new Error(`The ${name} tier names no model.`);
    if (typeof provider !== "string" || !provider) throw new Error(`The ${name} tier names no provider.`);
    if (!EFFORTS.includes(effort as Effort)) throw new Error(`The ${name} tier's effort must be one of ${EFFORTS.join(", ")}.`);
    if (label !== undefined && (typeof label !== "string" || !label.trim())) throw new Error(`The ${name} tier's label must be words.`);
    tiers[name as Tier] = { provider, model, effort: effort as Effort, ...(typeof label === "string" ? { label: label.trim() } : {}) };
  }
  if (Object.keys(tiers).length === 0) throw new Error("The tier settings must name at least one tier.");
  return tiers;
}

/** Who plays a tier: its own model when one is set, else the next tier up that has one, else the next down. */
export function nearest(tiers: Tiers, tier: Tier): Player & { name: Tier } {
  const at = TIERS.indexOf(tier);
  for (const name of [...TIERS.slice(at), ...TIERS.slice(0, at).reverse()]) {
    const player = tiers[name];
    if (player) return { ...player, name };
  }
  throw new Error("No tier is set.");
}

export interface JudgeSetting {
  /** A decision model, as the harness names it. */
  provider?: string;
  model?: string;
  /** Or a file whose default export is the judge: (what was asked) => { tier, why }, at once or in time. */
  module?: string;
  /** How long the judge is waited for, in milliseconds. */
  within: number;
  /** Whether the fast model starts at once while the judge decides. Without it, the judge is waited for first. */
  race: boolean;
}

/** The judge these settings name, or null when they name none. Throws, saying what is wrong, when it cannot be used. */
export function judgeFrom(text: string): JudgeSetting | null {
  const read = JSON.parse(text) as { judge?: Record<string, unknown> };
  if (!read?.judge) return null;
  const { provider, model, module, within = 400, race = true } = read.judge;
  if (typeof within !== "number" || !(within > 0)) throw new Error("The judge's within must be a number of milliseconds above 0.");
  if (typeof race !== "boolean") throw new Error("The judge's race must be true or false.");
  if (module !== undefined) {
    if (typeof module !== "string" || !module) throw new Error("The judge's module must be the path of a file.");
    return { module, within, race };
  }
  if (typeof model !== "string" || !model) throw new Error("The judge names no model.");
  if (typeof provider !== "string" || !provider) throw new Error("The judge names no provider.");
  return { provider, model, within, race };
}

/** A model offered for picking that plays no tier. */
export type Also = { provider: string; model: string; label?: string };

/** The models these settings offer besides those that play the tiers (their `also`). Throws, saying what is wrong, when it cannot be used. */
export function alsoFrom(text: string): Also[] {
  const read = JSON.parse(text) as { also?: unknown };
  if (read?.also === undefined) return [];
  if (!Array.isArray(read.also)) throw new Error("The settings' also must be a list of models.");
  return read.also.map((value) => {
    const { provider, model, label } = (value ?? {}) as Record<string, unknown>;
    if (typeof model !== "string" || !model) throw new Error("A model in also names no model.");
    if (typeof provider !== "string" || !provider) throw new Error("A model in also names no provider.");
    if (label !== undefined && typeof label !== "string") throw new Error("A model in also has a label that is not words.");
    return { provider, model, ...(typeof label === "string" ? { label: label.trim() } : {}) };
  });
}
