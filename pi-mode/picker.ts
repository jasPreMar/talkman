// The models the status panel offers, to pick one with a click.
//
// They are whoever plays the tiers in the tier settings (route/tiers.ts): the standard tier's first, then the
// deep one's, then the fast one's; and after them any the settings offer besides (`also`), which play no tier. So no model is named here, and changing what is offered is a change to
// those settings. Each is shown by the label the settings give it, or else by its name there.
//
// Picking is the designer's convenience and nothing more: nothing in the mode asks which model is in use.
// This file knows nothing of pi or of the channel.
import type { Tier } from "./route/rule.ts";
import type { Also, Tiers } from "./route/tiers.ts";

/** A model that can be picked: `id` is what a page asks for it by. */
export type Choice = { id: string; label: string; provider: string; model: string };
/** What a page is told: the model in use, by its id, and those that can be picked. */
export type Offered = { now: string; choices: { id: string; label: string }[] };

/** The order they are offered in: the one a new session starts on first. */
const ORDER: Tier[] = ["standard", "deep", "fast"];

/** The models these tiers offer, and those the settings offer besides, each once. */
export function choicesFrom(tiers: Tiers, also: Also[] = []): Choice[] {
  const all: Choice[] = [];
  // Those the settings offer besides come after those that play the tiers, in the order they are named.
  for (const player of [...ORDER.map((tier) => tiers[tier]), ...also]) {
    if (!player) continue;
    const id = `${player.provider}/${player.model}`;
    const had = all.find((one) => one.id === id);
    // A model that plays two tiers has the first label given.
    if (had) had.label = had.label === had.model && player.label ? player.label : had.label;
    else all.push({ id, label: player.label ?? player.model, provider: player.provider, model: player.model });
  }
  return all;
}

/** What a page is told of them, with the model in use; one in use that is not offered is told last, by its own name. Nothing when none is offered. */
export function offered(choices: Choice[], using: { provider: string; id: string; name?: string } | undefined): Offered | undefined {
  if (!choices.length) return undefined;
  const now = using ? `${using.provider}/${using.id}` : "";
  const told = choices.map(({ id, label }) => ({ id, label }));
  if (using && !told.some((one) => one.id === now)) told.push({ id: now, label: using.name || using.id });
  return { now, choices: told };
}

/** The one of those offered that a page asks for, or null when it asks for none of them. */
export function asked(choices: Choice[], id: unknown): Choice | null {
  return choices.find((one) => one.id === id) ?? null;
}
