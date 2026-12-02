import { RING_SIZE, RING_STROKE, arc, inside, tone, type Tone } from "@/lib/usage";

/** The colour of how near a limit a figure is. */
export const TONE: Record<Tone, string> = {
  ok: "text-green-600 dark:text-green-400",
  warn: "text-amber-600 dark:text-amber-400",
  danger: "text-red-600 dark:text-red-400",
};

/**
 * A ring filled as far round as the usage, in the colour of how near the limit it
 * is, with the figure written inside it. `blank` draws the empty ring alone.
 */
export function Ring({ percent, blank = false }: { percent: number; blank?: boolean }) {
  const middle = RING_SIZE / 2;
  const radius = (RING_SIZE - RING_STROKE) / 2;
  const { dash, gap } = arc(percent, radius);
  const { text, size } = inside(percent);
  return (
    <svg
      viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      width={RING_SIZE}
      height={RING_SIZE}
      aria-hidden="true"
      className={`shrink-0 ${TONE[tone(percent)]}`}
    >
      <g transform={`rotate(-90 ${middle} ${middle})`} fill="none" strokeWidth={RING_STROKE}>
        <circle cx={middle} cy={middle} r={radius} className="stroke-black/10 dark:stroke-white/20" />
        <circle
          cx={middle}
          cy={middle}
          r={radius}
          stroke="currentColor"
          strokeDasharray={`${dash} ${gap}`}
          className="motion-safe:transition-[stroke-dasharray] motion-safe:duration-300 motion-safe:ease-out"
        />
      </g>
      {/* The number is in the text colour, not the ring's: it has to be read at this size. */}
      {!blank && (
        <text
          x={middle}
          y={middle}
          dy="0.04em"
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={size}
          fontWeight={600}
          style={{ fontVariantNumeric: "tabular-nums" }}
          className="fill-neutral-900 dark:fill-neutral-100"
        >
          {text}
        </text>
      )}
    </svg>
  );
}
