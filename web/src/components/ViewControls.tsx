"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown, Maximize, RotateCw, Smartphone, Tablet } from "lucide-react";
import { PHONE, PRESETS, TABLET, clampSide, isSize, type Size, type View } from "@/lib/view";

type Props = {
  view: View;
  /** The size of what is being looked at: the window, the design itself, or the chosen viewport. */
  readout: Size;
  /** Whether "100%" is on offer. A project's running page has no natural size, so it is not. */
  canFit?: boolean;
  onChange: (view: View) => void;
};

const surface =
  "rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 shadow-sm";
const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white";
const segment = `grid h-7 min-w-7 place-items-center rounded-md px-1.5 text-xs font-medium ${focusRing}`;
const segmentOn = "bg-black/10 dark:bg-white/15 text-neutral-900 dark:text-neutral-100";
const segmentOff = "text-neutral-500 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100";

/** One side of a custom size. Typing is free; the value takes effect on Enter or on leaving the field. */
function SideField({ label, value, onCommit }: { label: string; value: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const number = Number(draft);
    if (draft !== null && Number.isFinite(number) && number > 0) onCommit(clampSide(number));
    setDraft(null);
  };
  return (
    <label className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md bg-black/5 dark:bg-white/10 px-2 text-xs text-neutral-500 dark:text-neutral-400 focus-within:ring-2 focus-within:ring-neutral-900 dark:focus-within:ring-white">
      {label}
      <input
        inputMode="numeric"
        value={draft ?? String(Math.round(value))}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
        aria-label={label === "W" ? "Width in pixels" : "Height in pixels"}
        className="h-7 w-full min-w-0 bg-transparent text-right tabular-nums text-neutral-900 dark:text-neutral-100 outline-none"
      />
    </label>
  );
}

/**
 * How the design is looked at: filling the window, at its own size, or in a
 * tablet or phone viewport, with the size shown and a panel for any other size.
 */
export function ViewControls({ view, readout, canFit = true, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onDown = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) setOpen(false);
    };
    // A click on the design lands in its frame, which takes the focus from this page.
    const onBlur = () => setOpen(false);
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [open]);

  const choices: { label: string; on: boolean; view: View; content: React.ReactNode }[] = [
    { label: "Actual size, centred", on: view.kind === "fit", view: { kind: "fit" }, content: "100%" },
    { label: "Fill the window", on: view.kind === "fill", view: { kind: "fill" }, content: <Maximize size={15} /> },
    { label: "Tablet", on: isSize(view, TABLET), view: { kind: "size", ...TABLET }, content: <Tablet size={15} /> },
    { label: "Phone", on: isSize(view, PHONE), view: { kind: "size", ...PHONE }, content: <Smartphone size={15} /> },
  ].filter((choice) => canFit || choice.view.kind !== "fit") as typeof choices;

  const setSide = (side: keyof Size, value: number) =>
    onChange({ kind: "size", width: Math.round(readout.width), height: Math.round(readout.height), [side]: value });

  return (
    <div ref={host} className="relative flex items-center gap-2">
      <div role="radiogroup" aria-label="View" className={`flex h-9 items-center gap-0.5 p-1 ${surface}`}>
        {choices.map((choice) => (
          <button
            key={choice.label}
            type="button"
            role="radio"
            aria-checked={choice.on}
            aria-label={choice.label}
            title={choice.label}
            onClick={() => onChange(choice.view)}
            className={`${segment} ${choice.on ? segmentOn : segmentOff}`}
          >
            {choice.content}
          </button>
        ))}
      </div>

      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="view-size-panel"
        aria-label={`Size: ${Math.round(readout.width)} by ${Math.round(readout.height)} pixels. Change it`}
        title="Change the size"
        className={`flex h-9 items-center gap-1 pl-2.5 pr-1.5 text-xs tabular-nums text-neutral-700 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-neutral-100 ${surface} ${focusRing}`}
      >
        {Math.round(readout.width)} × {Math.round(readout.height)}
        <ChevronDown size={14} className="text-neutral-400 dark:text-neutral-500" />
      </button>

      {open && (
        <div id="view-size-panel" role="group" aria-label="Size" className={`absolute left-0 top-full z-30 mt-2 w-60 p-2 ${surface}`}>
          <div className="flex items-center gap-1.5">
            <SideField label="W" value={readout.width} onCommit={(value) => setSide("width", value)} />
            <SideField label="H" value={readout.height} onCommit={(value) => setSide("height", value)} />
            <button
              type="button"
              onClick={() =>
                onChange({ kind: "size", width: clampSide(readout.height), height: clampSide(readout.width) })
              }
              aria-label="Swap width and height"
              title="Swap width and height"
              className={`grid size-7 shrink-0 place-items-center rounded-md text-neutral-500 dark:text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10 hover:text-neutral-900 dark:hover:text-neutral-100 ${focusRing}`}
            >
              <RotateCw size={14} />
            </button>
          </div>
          <ul className="mt-2 border-t border-black/5 dark:border-white/10 pt-1">
            {PRESETS.map((preset) => (
              <li key={preset.name}>
                <button
                  type="button"
                  onClick={() => onChange({ kind: "size", ...preset.size })}
                  aria-current={isSize(view, preset.size) || undefined}
                  className={`flex h-8 w-full items-center justify-between rounded-md px-2 text-left text-xs ${focusRing} ${
                    isSize(view, preset.size)
                      ? "bg-black/5 dark:bg-white/10 text-neutral-900 dark:text-neutral-100"
                      : "text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10"
                  }`}
                >
                  {preset.name}
                  <span className="tabular-nums text-neutral-500 dark:text-neutral-400">
                    {preset.size.width} × {preset.size.height}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
