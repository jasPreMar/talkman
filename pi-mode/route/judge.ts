// A decision model as the judge of which tier an ask is for, in place of the rule's reading of the words.
//
// A decision model does not chat: it is given some state and a typed question, and answers with how likely
// each choice is, quickly. What it is shown is the words and the change before them, since a thought is
// often a few words that only make sense beside what was just done.
//
// Nothing here knows pi or any one decision model: `classify` is whatever puts the question to one.
// When the judge fails, or takes longer than it is given, the rule answers in its place, so an ask is never
// held up or lost for want of a judge. The answer says who gave it (`by`), since the rule is not trusted to
// call an ask small.
import { decide, type Decision, type Tier } from "./rule.ts";

/** An ask as a judge sees it: the words, and the change before them when there was one. */
export interface Seen {
  asked: string;
  before?: { asked: string; change: string };
}

/** How likely the judge holds each size to be. */
export type Sizes = { small: number; middle: number; large: number };
/** Puts a question to a decision model. Gives null when it has no answer. */
export type Classify = (question: ReturnType<typeof asking>, signal: AbortSignal) => Promise<Sizes | null>;

/**
 * An ask is sent to the fast tier only when the judge holds it this likely to be small. It is set high: on
 * recorded changes (spikes/route) Jev was right about three in four of the asks it was this sure of, and
 * about little more than half of those it merely held likelier small than not.
 */
const SURE_SMALL = 0.9;
/** An ask is given the most thought when the judge holds it this likely to be large: that is the costly one to get wrong. */
const MAYBE_LARGE = 0.4;

/** What a decision model is given, and asked. */
export function asking(seen: Seen) {
  return {
    state: { thought: seen.asked, ...(seen.before ? { thought_before: seen.before.asked, change_before: seen.before.change } : {}) },
    questions: {
      // Asked as how much code there is to write, in lines: of the ways of asking tried on recorded changes
      // (spikes/route), this found the most small ones for the same number of mistakes.
      size: {
        type: "choice" as const,
        instructions:
          "A designer is looking at a user interface in their browser and thinking out loud. Each thought is turned into a change to the interface's code. How much code will have to be written to do what `thought` asks? It often carries on from `thought_before` and the change made for it, `change_before` (lines taken away are marked -, lines put in +).",
        criteria: {
          small: "One to three lines changed",
          middle: "Four to twenty lines",
          large: "More than twenty lines",
        },
      },
    },
  };
}

/** The tier for the judge's answer. It leans upward. */
export function tierOf(sizes: Sizes): Tier {
  if (sizes.large >= MAYBE_LARGE) return "deep";
  if (sizes.small >= SURE_SMALL) return "fast";
  return "standard";
}

/** The tier for an ask by the judge, waited for `within` milliseconds, and by the rule when the judge has no answer by then. */
export async function judged(seen: Seen, classify: Classify, within: number): Promise<Decision> {
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), within)));
  const began = performance.now();
  let missed: Decision["missed"] = "late";
  try {
    const sizes = await Promise.race([classify(asking(seen), stop.signal).catch(() => ((missed = "failed"), null)), late]);
    const ms = Math.round(performance.now() - began);
    if (sizes) return { tier: tierOf(sizes), why: `the judge holds it ${Math.round(100 * sizes.small)}% small, ${Math.round(100 * sizes.middle)}% middle, ${Math.round(100 * sizes.large)}% large`, by: "judge", sizes, ms };
    // An answer that is no answer came in time: the judge failed, it was not late.
    if (ms < within) missed = "failed";
  } finally {
    clearTimeout(timer);
    stop.abort();
  }
  return { ...decide(seen.asked), by: "rule", missed, ms: Math.round(performance.now() - began) };
}

type Part = { type: string; text?: string; name?: string; arguments?: unknown };
type Said = { role: string; content?: string | Part[]; stopReason?: string };

/** What a run moved to another model is started again with: a note to the model, and no words of the person's. */
export const CARRY_ON = "(Nothing has been done about the last thought yet. Act on it now.)";

/** A reply that was stopped, or failed, before it said or did anything: the thought it was for is still open. */
const nothing = (message: Said) => message.role === "assistant" && (message.stopReason === "aborted" || message.stopReason === "error") && (typeof message.content === "string" ? !message.content.trim() : !(message.content ?? []).some((part) => part.type === "toolCall" || (part.type === "text" && part.text?.trim())));

/** Something the model said or did, or what came of it: a thought ends where the one before was answered. */
const answer = (message: Said) => message.role === "toolResult" || (message.role === "assistant" && !nothing(message));

/**
 * The thought a request is for, read from a conversation: everything the person has said since the model
 * last answered. Words heard come in pieces, and a reply begun on the first piece is stopped when the next
 * arrives, so a thought is often several messages with stopped replies between them. All of it is the
 * thought: a judge shown only the newest piece ("the title") is judging half a sentence.
 * `from` is where the thought begins, `pieces` how many messages it came in.
 */
export function thought(messages: readonly Said[]): { from: number; asked: string; pieces: number } {
  let from = messages.length;
  while (from > 0 && !answer(messages[from - 1])) from -= 1;
  const said = messages.slice(from).filter((message) => message.role === "user").map((message) => textOf(message.content).trim()).filter((text) => text && text !== CARRY_ON);
  return { from, asked: said.join("\n"), pieces: said.length };
}

const textOf = (content: Said["content"]) => (typeof content === "string" ? content : (content ?? []).map((part) => (part.type === "text" ? (part.text ?? "") : "")).join("\n"));
/** The most lines of a change a judge is shown, and how wide. */
const MOST = 24;
const WIDE = 140;

/**
 * The change before the newest ask, read from a conversation: what was asked then, and the lines its edits
 * took away (-) and put in (+), cut short. Undefined when nothing was asked before.
 */
export function lastChange(messages: readonly Said[]): Seen["before"] {
  const newest = thought(messages).from;
  // `newest` is where the newest thought begins: the run before it ends just ahead of that.
  let from = newest - 1;
  while (from >= 0 && messages[from].role !== "user") from -= 1;
  if (from < 0) return undefined;
  let first = from;
  while (first > 0 && messages[first - 1].role === "user") first -= 1;
  const lines: string[] = [];
  const mark = (sign: string, text: unknown) => {
    if (typeof text !== "string") return;
    for (const line of text.split("\n")) if (line.trim()) lines.push(`${sign} ${line.trim().slice(0, WIDE)}`);
  };
  for (const message of messages.slice(from + 1, newest)) {
    if (message.role !== "assistant" || typeof message.content === "string") continue;
    for (const part of message.content ?? []) {
      if (part.type !== "toolCall") continue;
      const given = (part.arguments ?? {}) as { edits?: { oldText?: unknown; newText?: unknown }[]; content?: unknown };
      if (part.name === "edit") for (const edit of given.edits ?? []) (mark("-", edit.oldText), mark("+", edit.newText));
      if (part.name === "write") mark("+", given.content);
    }
  }
  const change = lines.length > MOST ? [...lines.slice(0, MOST - 1), `… and ${lines.length - MOST + 1} more lines`].join("\n") : lines.join("\n");
  return { asked: textOf(messages[first].content), change };
}
