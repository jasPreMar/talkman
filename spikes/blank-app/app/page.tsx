"use client";

import { useEffect, useState } from "react";
import { Toolbar } from "./toolbar";
import { InspectCard } from "./inspect-card";

export default function Page() {
  const [measuring, setMeasuring] = useState(false);
  const [radii, setRadii] = useState<Record<string, number>>({});
  const readRadius = (state: string) => (el: HTMLDivElement | null) => {
    if (!el) return;
    const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
    setRadii((all) => (all[state] === r ? all : { ...all, [state]: r }));
  };
  useEffect(() => {
    const sync = (e: KeyboardEvent | PointerEvent) => setMeasuring(e.altKey);
    const blur = () => setMeasuring(false);
    window.addEventListener("keydown", sync);
    window.addEventListener("keyup", sync);
    window.addEventListener("pointermove", sync);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", sync);
      window.removeEventListener("keyup", sync);
      window.removeEventListener("pointermove", sync);
      window.removeEventListener("blur", blur);
    };
  }, []);
  return (
    <main className="min-h-screen">
      <Toolbar position="top-1/2 -translate-y-1/2" />
      <div className="fixed left-[calc(50%+9rem)] top-1/2 -translate-y-1/2">
        <InspectCard measuring={measuring} />
      </div>
      <div className="fixed right-[calc(50%+8rem)] top-1/2 flex -translate-y-1/2 flex-col items-end gap-12">
        {[
          { state: "Pointing", card: "Weekly report", sub: "12 new sign-ups", box: "", tag: "bg-[#0D99FF]", label: "<div> ReportCard" },
          { state: "Measuring", card: "Weekly report", sub: "12 new sign-ups", box: "", tag: "bg-[#0D99FF]", label: "<div> ReportCard" },
          { state: "Locked", card: "Ada Lovelace", sub: "Product designer", box: "border-2 border-blue-500 bg-blue-500/10", tag: "bg-blue-500", label: "<div> ProfileCard · locked" },
          { state: "Working on it", card: "Pro plan", sub: "$12 a month", box: "border-2 border-amber-500 bg-amber-500/10 animate-pulse", tag: "bg-amber-500", label: "Changing…" },
          { state: "Done", card: "Invite your team", sub: "3 seats left", box: "border-2 border-green-500 bg-green-500/10", tag: "bg-green-500", label: "✓ Changed" },
        ].map(({ state, card, sub, box, tag, label }) => {
          const r = radii[state] ?? 0;
          return (
          <div key={state} className="flex flex-col items-center gap-3">
            <div ref={readRadius(state)} className="relative w-56 rounded-lg bg-neutral-100 px-6 py-4 text-sm text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
              <div className="font-medium">{card}</div>
              <div className="text-xs text-neutral-500">{sub}</div>
              {(state === "Pointing" || state === "Measuring") && (
                <div className="pointer-events-none absolute inset-0 outline outline-1 outline-[#0D99FF]" style={{ borderRadius: r }} />
              )}
              {((state === "Pointing" && measuring) || state === "Measuring") && (
                <>
                  <div className="pointer-events-none absolute -inset-3 border-[12px] border-[rgba(246,178,107,0.66)]" style={{ borderRadius: r + 12 }} />
                  <span className="pointer-events-none absolute -top-3 right-1 font-mono text-[9px] leading-3 text-neutral-900">12</span>
                  <span className="pointer-events-none absolute -left-7 -top-1 rounded-sm bg-[#F24822] px-1 font-mono text-[10px] leading-4 text-white">{r}</span>
                  <div className="pointer-events-none absolute inset-0 border-x-[24px] border-y-[16px] border-[rgba(147,196,125,0.55)] bg-[rgba(111,168,220,0.66)]" style={{ borderRadius: r }} />
                  {r > 0 && (
                    <svg className="pointer-events-none absolute -left-1 -top-1 overflow-visible" width={r + 4} height={r + 4} fill="none">
                      <path d={`M0 ${r + 10} V${r + 4} A${r + 4} ${r + 4} 0 0 1 ${r + 4} 0 H${r + 10}`} stroke="#F24822" strokeWidth="1.5" strokeLinecap="round" />
                    </svg>
                  )}
                  <div className="pointer-events-none absolute -bottom-5 left-0 right-0 h-px bg-[#F24822]">
                    <span className="absolute -top-1 left-0 h-[9px] w-px bg-[#F24822]" />
                    <span className="absolute -top-1 right-0 h-[9px] w-px bg-[#F24822]" />
                    <span className="absolute left-1/2 top-1 -translate-x-1/2 rounded-sm bg-[#F24822] px-1 font-mono text-[10px] leading-4 text-white">224</span>
                  </div>
                  <div className="pointer-events-none absolute -right-5 bottom-0 top-0 w-px bg-[#F24822]">
                    <span className="absolute -left-1 top-0 h-px w-[9px] bg-[#F24822]" />
                    <span className="absolute -left-1 bottom-0 h-px w-[9px] bg-[#F24822]" />
                    <span className="absolute left-1 top-1/2 -translate-y-1/2 rounded-sm bg-[#F24822] px-1 font-mono text-[10px] leading-4 text-white">68</span>
                  </div>
                  <span className="pointer-events-none absolute left-1/2 top-0.5 -translate-x-1/2 font-mono text-[10px] text-neutral-900">16</span>
                  <span className="pointer-events-none absolute bottom-0.5 left-1/2 -translate-x-1/2 font-mono text-[10px] text-neutral-900">16</span>
                  <span className="pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2 font-mono text-[10px] text-neutral-900">24</span>
                  <span className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 font-mono text-[10px] text-neutral-900">24</span>
                </>
              )}
              {box && <div className={`pointer-events-none absolute -inset-1 ${box}`} style={{ borderRadius: r + 4 }} />}
              <div className={`pointer-events-none absolute left-[-4px] whitespace-nowrap ${state === "Pointing" || state === "Measuring" ? "-top-6 left-0" : "-top-7"} rounded-md px-1.5 py-0.5 font-mono text-[11px] text-white ${tag}`}>
                {label}
              </div>
            </div>
            <span className="text-xs text-neutral-500">{state === "Pointing" ? (measuring ? "Pointing, live: ⌥ is held now" : "Pointing, live: hold ⌥ to try it") : state === "Measuring" ? "Pointing with ⌥ held, always shown" : state}</span>
          </div>
          );
        })}
      </div>
    </main>
  );
}
