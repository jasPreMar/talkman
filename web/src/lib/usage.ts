// How close the models are to their limits, as the toolbar shows it.
// The agent sends a gauge for each limit (a share of it, 0 to 100); this picks
// the ones to show and turns a figure into its colour, its arc and its number.

import type { Gauge, Usage } from "./protocol";

/** From here a figure is shown as a warning: the limit is getting close. */
export const WARN_AT = 60;
/** From here it is shown as danger: Talkman is about to be, or is being, turned away. */
export const DANGER_AT = 85;

export type Tone = "ok" | "warn" | "danger";

export function tone(percent: number): Tone {
  return percent >= DANGER_AT ? "danger" : percent >= WARN_AT ? "warn" : "ok";
}

/** A figure from the agent as a whole number from 0 to 100. */
export function inRange(percent: number): number {
  return Number.isFinite(percent) ? Math.min(100, Math.max(0, Math.round(percent))) : 0;
}

/**
 * The limits worth showing when there is room for `count` of them: the fullest
 * first. Among equals the agent's order stands, which puts first the ones that
 * stop Talkman soonest.
 */
export function fullest(usage: Usage | null, count: number): Gauge[] {
  if (!usage) return [];
  return usage.gauges
    .map((gauge, order) => ({ gauge, order }))
    .sort((a, b) => inRange(b.gauge.used) - inRange(a.gauge.used) || a.order - b.order)
    .slice(0, count)
    .map(({ gauge }) => gauge);
}

/**
 * The one figure worth showing when there is room for one: the fullest limit,
 * and what it is the limit of. Used-up credits stop every model, so they count as full.
 */
export function highest(usage: Usage | null): { percent: number; of: string | null } {
  if (!usage) return { percent: 0, of: null };
  if (usage.credits.out) return { percent: 100, of: "Monthly credits" };
  const [top] = fullest(usage, 1);
  const percent = top ? inRange(top.used) : 0;
  return { percent, of: percent > 0 ? top.label : null };
}

/** How wide a usage ring is drawn, and how thick its stroke is, in pixels. */
export const RING_SIZE = 28;
export const RING_STROKE = 3;

/**
 * The figure as it is written inside a ring: the number alone, and the type size
 * it is set at. Three digits are set smaller, so 100 fits in the same hole.
 */
export function inside(percent: number): { text: string; size: number } {
  const text = String(inRange(percent));
  return { text, size: text.length > 2 ? 9.5 : 11 };
}

/** The smallest arc drawn for any use at all, as a share of the circle. */
const SLIVER = 0.04;

/** The dash and gap that draw `percent` of a circle of radius `radius` as a stroke. */
export function arc(percent: number, radius: number): { dash: number; gap: number } {
  const round = 2 * Math.PI * radius;
  const share = inRange(percent) / 100;
  const dash = share === 0 ? 0 : round * Math.max(share, SLIVER);
  return { dash, gap: round - dash };
}

type Point = { x: number; y: number };

/**
 * Whether a pointer that moved from `from` to `to` is heading for an open
 * submenu whose near edge runs from `top` to `bottom` at `x`. While it is, the
 * rows it crosses on the way must not take the submenu away. The test is
 * whether `to` lies inside the triangle from `from` to the two ends of that edge.
 */
export function aiming(from: Point, to: Point, edge: { x: number; top: number; bottom: number }): boolean {
  const side = Math.sign(edge.x - from.x);
  if (side === 0 || Math.sign(to.x - from.x) !== side) return false;
  const reach = edge.x - from.x;
  const along = (to.x - from.x) / reach;
  if (along > 1) return true; // already past the edge, inside the submenu's column
  // The triangle's upper and lower sides at the pointer's x.
  const upper = from.y + (edge.top - from.y) * along;
  const lower = from.y + (edge.bottom - from.y) * along;
  return to.y >= upper && to.y <= lower;
}

export type SubmenuPlace = "right" | "left" | "above";

/** Which side of the menu a submenu of `width` opens on, given the window's width. */
export function placeSubmenu(menu: { left: number; right: number }, width: number, windowWidth: number, margin = 8): SubmenuPlace {
  if (menu.right + width + margin <= windowWidth) return "right";
  if (menu.left - width - margin >= 0) return "left";
  return "above";
}
