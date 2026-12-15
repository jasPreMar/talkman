"use client";

// A card to try pointing on: whatever is under the pointer is highlighted, the card or anything inside it.
// Near an edge it shows that side's padding, border and length; near a corner, that corner's rounding.
import { useRef, useState } from "react";

type Corner = "tl" | "tr" | "bl" | "br";
type Side = "top" | "right" | "bottom" | "left";
type Sides = Record<Side, number>;
type Target = {
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  padding: Sides;
  border: Sides;
  margin: Sides;
  radius: Record<Corner, number>;
};

const RED = "#F24822";
const NEAR = 24;

export function InspectCard(_: { measuring?: boolean }) {
  const wrap = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const [corner, setCorner] = useState<Corner>("tl");
  const [side, setSide] = useState<Side>("top");
  const [nearSide, setNearSide] = useState(false);
  const [nearCorner, setNearCorner] = useState(false);
  const [zone, setZone] = useState<"margin" | "border" | "padding" | "content">("content");
  const card = useRef<HTMLDivElement>(null);

  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const host = wrap.current;
    const n = (v: string) => Math.round(parseFloat(v) || 0);
    let el = (e.target as HTMLElement).closest<HTMLElement>("[data-name]");
    if (!el && card.current) {
      // Outside every element: still the card, if the pointer is in its margin.
      const c = card.current.getBoundingClientRect();
      const cs = getComputedStyle(card.current);
      if (
        e.clientX >= c.left - n(cs.marginLeft) && e.clientX <= c.right + n(cs.marginRight) &&
        e.clientY >= c.top - n(cs.marginTop) && e.clientY <= c.bottom + n(cs.marginBottom)
      ) el = card.current;
    }
    if (!el || !host) return setTarget(null);
    const s = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    const o = host.getBoundingClientRect();
    setTarget({
      label: `<${el.tagName.toLowerCase()}> ${el.dataset.name}`,
      x: b.left - o.left,
      y: b.top - o.top,
      w: Math.round(b.width),
      h: Math.round(b.height),
      padding: { top: n(s.paddingTop), right: n(s.paddingRight), bottom: n(s.paddingBottom), left: n(s.paddingLeft) },
      border: { top: n(s.borderTopWidth), right: n(s.borderRightWidth), bottom: n(s.borderBottomWidth), left: n(s.borderLeftWidth) },
      margin: { top: n(s.marginTop), right: n(s.marginRight), bottom: n(s.marginBottom), left: n(s.marginLeft) },
      radius: { tl: n(s.borderTopLeftRadius), tr: n(s.borderTopRightRadius), bl: n(s.borderBottomLeftRadius), br: n(s.borderBottomRightRadius) },
    });
    setCorner(`${e.clientY - b.top < b.height / 2 ? "t" : "b"}${e.clientX - b.left < b.width / 2 ? "l" : "r"}` as Corner);
    const d: Sides = { top: e.clientY - b.top, bottom: b.bottom - e.clientY, left: e.clientX - b.left, right: b.right - e.clientX };
    const nearest = (Object.keys(d) as Side[]).reduce((a, c) => (d[c] < d[a] ? c : a));
    const near = Math.min(NEAR, b.width / 4, b.height / 4);
    setSide(nearest);
    setNearSide(d[nearest] < near);
    const key = `${nearest[0].toUpperCase()}${nearest.slice(1)}` as "Top";
    const bw = n(s[`border${key}Width`]);
    const pw = n(s[`padding${key}`]);
    setZone(d[nearest] < 0 ? "margin" : d[nearest] <= bw + 1 ? "border" : d[nearest] <= bw + pw ? "padding" : "content");
    setNearCorner(Math.min(d.top, d.bottom) < near && Math.min(d.left, d.right) < near);
  };

  const t = target;
  const r = t ? t.radius[corner] : 0;
  const arcPlace = { tl: "-left-1 -top-1", tr: "-right-1 -top-1 -scale-x-100", bl: "-left-1 -bottom-1 -scale-y-100", br: "-right-1 -bottom-1 -scale-100" }[corner];
  const labelPlace = { tl: "-left-8 -top-2", tr: "-right-8 -top-2", bl: "-left-8 -bottom-2", br: "-right-8 -bottom-2" }[corner];

  return (
    <div className="flex flex-col items-center gap-3">
      <div ref={wrap} className="relative" onPointerMove={move} onPointerLeave={() => setTarget(null)}>
        <div
          ref={card}
          data-name="ProfileCard"
          className="relative m-4 w-64 rounded-2xl border-2 border-neutral-200 bg-white px-5 py-6 text-sm text-neutral-700 shadow-sm dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-200"
        >
          <div data-name="Avatar" className="mb-3 size-10 rounded-full bg-gradient-to-br from-pink-400 to-orange-300" />
          <div data-name="NameBlock" className="rounded-md py-1">
            <div data-name="Name" className="font-medium">
              <span data-name="NameText">Grace Hopper</span>
            </div>
            <div data-name="Role" className="text-xs text-neutral-500">
              <span data-name="RoleText">Compiler engineer</span>
            </div>
          </div>
          <button data-name="FollowButton" type="button" className="mt-4 w-full rounded-lg bg-neutral-900 py-2 text-xs font-medium text-white dark:bg-white dark:text-neutral-900">
            <span data-name="ButtonLabel">Follow</span>
          </button>
        </div>

        {t && (
          <div className="pointer-events-none absolute" style={{ left: t.x, top: t.y, width: t.w, height: t.h }}>
            {zone === "margin" && <div
              className="absolute border-solid border-[rgba(246,178,107,0.66)]"
              style={{
                inset: `${-t.margin.top}px ${-t.margin.right}px ${-t.margin.bottom}px ${-t.margin.left}px`,
                borderTopWidth: t.margin.top,
                borderRightWidth: t.margin.right,
                borderBottomWidth: t.margin.bottom,
                borderLeftWidth: t.margin.left,
                borderRadius: t.radius.tl + t.margin.top,
              }}
            />}
            {zone === "margin" && t.margin[side] > 0 && (
              <span
                className={`absolute font-mono text-[10px] text-neutral-900 ${side === "top" || side === "bottom" ? "left-1/2 -translate-x-1/2" : "top-1/2 -translate-y-1/2"}`}
                style={{ [side]: -t.margin[side] / 2 - 7 }}
              >
                {t.margin[side]}
              </span>
            )}
            {zone === "border" && <div
              className="absolute inset-0 border-solid border-[rgba(255,214,102,0.85)]"
              style={{ borderTopWidth: t.border.top, borderRightWidth: t.border.right, borderBottomWidth: t.border.bottom, borderLeftWidth: t.border.left, borderRadius: t.radius.tl }}
            />}
            {zone === "padding" && <div
              className="absolute border-solid border-[rgba(147,196,125,0.55)]"
              style={{
                inset: `${t.border.top}px ${t.border.right}px ${t.border.bottom}px ${t.border.left}px`,
                borderTopWidth: t.padding.top,
                borderRightWidth: t.padding.right,
                borderBottomWidth: t.padding.bottom,
                borderLeftWidth: t.padding.left,
                borderRadius: Math.max(0, t.radius.tl - t.border.top),
              }}
            />}
            {zone !== "border" && <div className="absolute inset-0 outline outline-1 outline-[#0D99FF]" style={{ borderRadius: r }} />}
            {<div style={{ top: -24 - (zone === "margin" && side === "top" ? t.margin.top : 0) }} className="absolute left-0 z-10 whitespace-nowrap rounded-md bg-[#0D99FF] px-1.5 py-0.5 font-mono text-[11px] text-white">{t.label}</div>}

            {zone === "border" && t.border[side] > 0 && (
              <span
                className={`absolute z-10 whitespace-nowrap rounded-sm bg-[#FFD666] px-1 font-mono text-[10px] leading-4 text-neutral-900 ${
                  { top: "left-1/2 -translate-x-1/2 -translate-y-1/2", bottom: "left-1/2 -translate-x-1/2 translate-y-1/2", left: "top-[30%] -translate-x-1/2 -translate-y-1/2", right: "top-[30%] translate-x-1/2 -translate-y-1/2" }[side]
                }`}
                style={{ [side]: t.border[side] / 2 }}
              >
                border {t.border[side]}
              </span>
            )}
            {zone === "padding" && t.padding[side] > 0 && (
              <span
                className={`absolute font-mono text-[10px] text-neutral-900 ${side === "top" || side === "bottom" ? "left-1/2 -translate-x-1/2" : "top-1/2 -translate-y-1/2"}`}
                style={{ [side]: t.border[side] + t.padding[side] / 2 - 7 }}
              >
                {t.padding[side]}
              </span>
            )}
            {nearCorner && r > 0 && (
              <svg className={`absolute ${arcPlace} overflow-visible`} width={r + 4} height={r + 4} fill="none">
                <path d={`M0 ${r + 10} V${r + 4} A${r + 4} ${r + 4} 0 0 1 ${r + 4} 0 H${r + 10}`} stroke={RED} strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            )}
            {nearCorner && r > 0 && <span className={`absolute ${labelPlace} rounded-sm bg-[#F24822] px-1 font-mono text-[10px] leading-4 text-white`}>{r}</span>}
            {zone === "content" && (
              <div className={`absolute -bottom-6 left-0 right-0 h-px bg-[#F24822]`}>
                <span className="absolute -top-1 left-0 h-[9px] w-px bg-[#F24822]" />
                <span className="absolute -top-1 right-0 h-[9px] w-px bg-[#F24822]" />
                <span className="absolute left-1/2 top-1 -translate-x-1/2 rounded-sm bg-[#F24822] px-1 font-mono text-[10px] leading-4 text-white">{t.w}</span>
              </div>
            )}
            {zone === "content" && (
              <div className={`absolute -right-6 bottom-0 top-0 w-px bg-[#F24822]`}>
                <span className="absolute -left-1 top-0 h-px w-[9px] bg-[#F24822]" />
                <span className="absolute -left-1 bottom-0 h-px w-[9px] bg-[#F24822]" />
                <span className="absolute left-1 top-1/2 -translate-y-1/2 rounded-sm bg-[#F24822] px-1 font-mono text-[10px] leading-4 text-white">{t.h}</span>
              </div>
            )}
          </div>
        )}
      </div>
      <span className="text-xs text-neutral-500">Try it: hover anything in the card, move near an edge or a corner</span>
      <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-[11px] text-neutral-500">
        {[
          ["border border-[#0D99FF]", "What you point at"],
          ["bg-[rgba(246,178,107,0.66)]", "Margin"],
          ["bg-[#FFD666]", "Border"],
          ["bg-[rgba(147,196,125,0.55)]", "Padding"],
          ["bg-[#F24822]", "Size and rounding"],
        ].map(([swatch, name]) => (
          <span key={name} className="flex items-center gap-1">
            <span className={`size-2.5 rounded-sm ${swatch}`} />
            {name}
          </span>
        ))}
      </div>
    </div>
  );
}
