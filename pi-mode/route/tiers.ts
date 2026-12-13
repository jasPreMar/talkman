// Which model plays each tier: a setting, so no model or host is named anywhere in the mode's code.
//
// The settings are JSON, one entry for each tier that is used:
//
//   { "fast":     { "provider": "…", "model": "…", "effort": "low" },
//     "standard": { "provider": "…", "model": "…" },
//     "deep":     { "provider": "…", "model": "…", "effort": "high" } }
//
// `provider` and `model` are named as the harness names them. `effort` is how hard the model is to think,
// "medium" unless said. A tier may be left out: the nearest one that is set stands in for it.
import { TIERS, type Tier } from "./rule.ts";

export const EFFORTS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORTS)[number];

export interface Player {
  provider: string;
  model: string;
  effort: Effort;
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
    if (!TIERS.includes(name as Tier)) throw new Error(`"${name}" is not a tier. The tiers are ${TIERS.join(", ")}.`);
    const { provider, model, effort = "medium" } = (value ?? {}) as Record<string, unknown>;
    if (typeof model !== "string" || !model) throw new Error(`The ${name} tier names no model.`);
    if (typeof provider !== "string" || !provider) throw new Error(`The ${name} tier names no provider.`);
    if (!EFFORTS.includes(effort as Effort)) throw new Error(`The ${name} tier's effort must be one of ${EFFORTS.join(", ")}.`);
    tiers[name as Tier] = { provider, model, effort: effort as Effort };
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
