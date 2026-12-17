"use client";

import { useId, useRef, useState } from "react";
import { ArrowRight, TriangleAlert } from "lucide-react";
import type { Usage } from "@/lib/protocol";
import { fullest, highest, inRange, tone } from "@/lib/usage";
import { useDismiss } from "@/lib/useDismiss";
import { Ring, TONE } from "./Ring";

type Props = {
  /** What the agent last said about the model service's limits. Null until it has. */
  usage: Usage | null;
  /** The look the toolbar gives its round buttons. */
  buttonClass: string;
};

/** How many limits the panel shows. The rest are on the service's own page. */
const SHOWN = 3;

/**
 * The ring at the end of the toolbar: how close Talkman is to the nearest of the
 * model service's limits. It opens a panel with a bar for each of the fullest
 * limits and a link to the service's own page for everything else.
 */
export function UsageMenu({ usage, buttonClass }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  useDismiss(open, root, (refocus) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  });

  const top = highest(usage);
  const label = !usage
    ? "Usage. Waiting for Talkman to connect"
    : usage.credits.out
      ? "Usage. LiveKit credits are used up"
      : top.percent === 0
        ? "Usage. Nothing is near a limit"
        : `Usage. Nearest limit: ${top.of}, ${top.percent}% in use`;

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        disabled={!usage}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-label={label}
        title={label}
        onClick={() => setOpen(!open)}
        className={`${buttonClass} ${open ? "bg-black/10 dark:bg-white/15" : "hover:bg-black/5 dark:hover:bg-white/10"}`}
      >
        <Ring percent={top.percent} blank={!usage} />
      </button>

      {open && usage && (
        <div
          id={panelId}
          role="group"
          aria-label="LiveKit usage limits"
          className="absolute bottom-full right-0 z-30 mb-3 w-[28rem] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 px-4 pb-3.5 pt-3 shadow-lg"
        >
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-sm text-neutral-500 dark:text-neutral-400">LiveKit usage limits</h2>
            <a
              href={usage.link}
              target="_blank"
              rel="noreferrer"
              className="flex shrink-0 items-center gap-1 rounded text-sm font-medium text-neutral-900 dark:text-neutral-100 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white"
            >
              See all
              <ArrowRight size={14} aria-hidden="true" />
              <span className="sr-only">on LiveKit, in a new tab</span>
            </a>
          </div>

          <ul className="mt-3 flex flex-col gap-3">
            {fullest(usage, SHOWN).map((gauge) => {
              const percent = inRange(gauge.used);
              return (
                <li key={gauge.id}>
                  <div className="flex items-baseline gap-3 text-sm">
                    <span className="shrink-0 text-neutral-900 dark:text-neutral-100">{gauge.label}</span>
                    <span className="min-w-0 flex-1 truncate text-right text-neutral-500 dark:text-neutral-400">
                      {gauge.amount} · {gauge.span}
                    </span>
                    <span className="w-10 shrink-0 text-right tabular-nums text-neutral-500 dark:text-neutral-400">{percent}%</span>
                  </div>
                  <div
                    role="meter"
                    aria-label={`${gauge.label}: ${gauge.amount}, ${gauge.span}`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    className={`mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/15 ${TONE[tone(percent)]}`}
                  >
                    <div
                      style={{ width: `${percent}%` }}
                      className="h-full rounded-full bg-current motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out"
                    />
                  </div>
                </li>
              );
            })}
          </ul>

          <p className="mt-3 text-xs leading-snug text-neutral-500 dark:text-neutral-400">
            {usage.credits.out ? (
              <span className="flex gap-1.5 text-red-700 dark:text-red-400">
                <TriangleAlert size={14} aria-hidden="true" className="mt-px shrink-0" />
                <span>
                  The project&rsquo;s monthly credits are used up, so every LiveKit model is refused until they reset
                  or the plan changes. Another model will not help.
                </span>
              </span>
            ) : (
              "Talkman's own count of what it has sent. LiveKit's page has its figures, and the limits Talkman cannot see."
            )}
          </p>
        </div>
      )}
    </div>
  );
}
