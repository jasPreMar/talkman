// Which size of model an ask should go to. A trial (see README, "Sending each ask to the right size of model").
//
// This is the whole of the judging, and it knows nothing of pi or of any model: words in, a tier out. So it
// can be carried to another harness as it is, and a better judge (a decision model, say) can take its place
// by answering the same question.
//
// A tier is a role, not a model: which model plays each one is a setting (see tiers.ts).
//   fast      one small change, said shortly
//   standard  something new, several things at once, or a long ask
//   deep      the whole thing thought over again
//
// The rule leans upward: when it cannot tell that an ask is small, the ask is not sent to the small model.
// It reads English only.
//
// By itself the rule is not trusted to call an ask small (see router.ts): on recorded changes little more
// than half of what it called small was. It is the judge of last resort, and says when a thought has been
// left hanging.

export type Tier = "fast" | "standard" | "deep";
/** The tiers, from the smallest model to the largest. */
export const TIERS: readonly Tier[] = ["fast", "standard", "deep"];

export interface Decision {
  tier: Tier;
  /** Why, in plain words: shown to no one by the rule itself, kept so a choice can be looked into. */
  why: string;
  /** Who said: a judge that was asked, or the rule. Not set means the rule. */
  by?: "judge" | "rule";
  /** How likely the judge held each size to be, when it was a decision model. */
  sizes?: { small: number; middle: number; large: number };
  /** Why a judge that was asked did not say: it was late, it failed, or there is none to ask. */
  missed?: "late" | "failed" | "none";
  /** How long the judging took, in milliseconds. */
  ms?: number;
}

/** An ask this long or longer is not a small one, whatever its words. */
const LONG = 25;
/** An ask this long or longer is given the most thought. */
const VERY_LONG = 80;

/** Words that ask for the whole thing to be thought over again. */
const RETHINK = /\b(redesign|rethink|rework|rebuild|restructure|reorgani[sz]e|refactor|overhaul|from scratch|start (?:over|again))\b/i;
/** Words that ask for something that is not there yet. */
const NEW = /\b(add|create|build|make (?:me )?an?(?: new)?|new|insert|introduce)\b/i;
/** Words that join one thing asked to the next. */
const JOINS = /\b(and|then|also|plus)\b/gi;

const words = (asked: string) => asked.trim().split(/\s+/).filter(Boolean);

/** The tier for what was asked, by rules alone: nothing is asked of any model, and it takes no time. */
export function decide(asked: string): Decision {
  const count = words(asked).length;
  if (count === 0) return { tier: "standard", why: "nothing was asked in words" };
  if (RETHINK.test(asked)) return { tier: "deep", why: "it asks for the whole thing to be thought over" };
  if (count >= VERY_LONG) return { tier: "deep", why: `it is ${count} words long` };
  if (count >= LONG) return { tier: "standard", why: `it is ${count} words long` };
  if (NEW.test(asked)) return { tier: "standard", why: "it asks for something new" };
  const joins = asked.match(JOINS)?.length ?? 0;
  if (joins >= 2) return { tier: "standard", why: "it asks for several things" };
  return { tier: "fast", why: "one small change" };
}

/**
 * Words a thought does not end on: when one is last, more is coming. Words that often do end one ("it",
 * "this", "in", "on", "more") are left out: calling a whole thought unfinished costs a little thinking,
 * and no more.
 */
const HANGING = new Set("a an the and then or but so to of at by for with from into onto as than is are be was its my your our their make add put some very also plus okay ok um uh well".split(" "));

/**
 * Whether what was said looks cut off in the middle: it ends on a word that leads to another ("add a",
 * "okay, and then"), or on a comma. Words heard arrive in pieces, and a piece is often half a thought.
 */
export function unfinished(asked: string): boolean {
  const said = asked.trim();
  if (!said) return false;
  if (/[,:;\u2026-]$|\.\.\.$/.test(said)) return true;
  const last = words(said).at(-1)!.toLowerCase().replace(/[^a-z']/g, "");
  return HANGING.has(last);
}
