"use client";

import type { Effect } from "@/lib/protocol";

type Props = {
  /** While looking at the past: the words that caused the state on screen. */
  cause: string | null;
  /** What those words turned into: a state's name, or the work under way. */
  result: { text: string; working: boolean; detail?: string; effect?: Effect } | null;
};

/** About two lines of the bubble. */
const MAX_CHARS = 110;

/**
 * What the designer's words became, above the bar: a state's name, or the work
 * under way. While looking at the past, the words behind that state show with
 * it. Words being said now are beside the pointer instead: see CursorWords.
 *
 * A state's name is what the change was meant to do. Under it goes what the page
 * measured once it was drawn. When nothing in view changed, that is said in the
 * name's place, since the name would claim a change that did not happen.
 */
export function Captions({ cause, result }: Props) {
  const current = cause ? (cause.length > MAX_CHARS ? `…${cause.slice(1 - MAX_CHARS)}` : cause) : undefined;

  if (!current && !result) return null;

  return (
    <div className="flex max-w-[min(34rem,100%)] flex-col items-center gap-1.5">
      {current && (
        <p
          aria-live="off"
          className="relative rounded-2xl border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 px-4 py-2 text-center font-serif text-[15px] italic leading-snug shadow-lg"
        >
          <span className="text-neutral-900 dark:text-neutral-100">{current}</span>
          {/* The tail points down at the bar, where the designer's voice comes from. */}
          <span className="absolute -bottom-[5px] left-1/2 size-2.5 -translate-x-1/2 rotate-45 border-b border-r border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900" />
        </p>
      )}
      {result && result.effect && !result.effect.changed ? (
        <span
          role="status"
          title={`Meant to be: ${result.text}`}
          className="max-w-full truncate rounded-md bg-amber-300 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-neutral-900 shadow"
        >
          {result.effect.text} <span className="font-normal opacity-70">({result.text})</span>
        </span>
      ) : (
        result && (
          <span
            role={result.working ? "status" : undefined}
            title={result.detail || undefined}
            className="max-w-full truncate rounded-md bg-neutral-900 dark:bg-white px-1.5 py-0.5 text-[11px] font-medium leading-4 text-white dark:text-neutral-900 shadow"
          >
            {result.text}
            {result.working && <span className="motion-safe:animate-pulse">…</span>}
          </span>
        )
      )}
      {result?.effect?.changed && (
        <span className="max-w-full rounded-md border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 px-1.5 py-0.5 text-center text-[11px] leading-4 text-neutral-600 dark:text-neutral-300 shadow">
          {result.effect.text}
        </span>
      )}
    </div>
  );
}
