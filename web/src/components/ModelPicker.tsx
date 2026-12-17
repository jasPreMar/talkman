"use client";

import { useRef, useState } from "react";
import { Brain, Mic, Volume2, Zap } from "lucide-react";
import type { KindModels, ModelChange, ModelKind, ModelOption, Models } from "@/lib/protocol";
import { useDismiss } from "@/lib/useDismiss";
import { MenuClose, MenuPanel, type MenuEntry } from "./Menu";

type Props = {
  /** Which model does each kind of work, and what can be chosen. Null until the agent has said. */
  models: Models | null;
  /** Change the model of one kind of work, or how it is set. */
  onChange: (change: ModelChange) => void;
};

const ICON: Record<ModelKind, typeof Mic> = { stt: Mic, tts: Volume2, fast: Zap, slow: Brain };

/** An effort as it is shown: "high" is High, and none chosen is the model's own. */
function effortName(value: string | null): string {
  return value ? value.charAt(0).toUpperCase() + value.slice(1) : "Default";
}

/** The lines of one kind's menu: its models, then what else can be set for it. */
function entriesFor(kind: KindModels, onChange: Props["onChange"]): MenuEntry[] {
  const choice = (model: ModelOption, shortcut?: string): MenuEntry => ({
    type: "choice",
    id: model.id,
    label: model.name,
    checked: model.id === kind.model,
    shortcut,
    onPick: () => model.id !== kind.model && onChange({ kind: kind.kind, id: model.id }),
  });
  const entries: MenuEntry[] = kind.top.map((model, index) => choice(model, String(index + 1)));
  const effort = kind.effort;
  if (effort) {
    entries.push({ type: "rule", id: "rule-effort" });
    entries.push({
      type: "sub",
      id: "effort",
      label: "Effort",
      value: effortName(effort.value),
      title: `${kind.name} effort`,
      entries: [null, ...effort.options].map((value) => ({
        type: "choice",
        id: value ?? "default",
        label: effortName(value),
        checked: value === effort.value,
        onPick: () => value !== effort.value && onChange({ kind: kind.kind, effort: value }),
      })),
    });
  }
  if (kind.more.length) {
    entries.push({ type: "rule", id: "rule-more" });
    entries.push({
      type: "sub",
      id: "more",
      label: "More models",
      title: `More ${kind.name.toLowerCase()} models`,
      entries: kind.more.map((model) => choice(model)),
    });
  }
  if (kind.fast !== null) {
    entries.push({ type: "rule", id: "rule-fast" });
    entries.push({ type: "heading", id: "heading-fast", label: "Fast mode" });
    entries.push({
      type: "switch",
      id: "fast",
      label: "Enable fast mode",
      hint: "Asks twice over and takes whichever answers first. Quicker, and uses twice the requests.",
      on: kind.fast,
      onToggle: (on) => onChange({ kind: kind.kind, fast: on }),
    });
  }
  entries.push({ type: "rule", id: "rule-reset" });
  entries.push({
    type: "action",
    id: "reset",
    label: "Reset to default",
    disabled: !kind.changed,
    onPick: () => onChange({ kind: kind.kind, reset: true }),
  });
  return entries;
}

/**
 * The button that names the model Talkman is using and opens the models of all
 * four kinds of work. It names the lead kind's model, the one that most shapes
 * how Talkman feels. Each kind opens a menu of its models, with how hard a brain
 * thinks, more models, fast mode where it applies, and a way back to the default.
 */
export function ModelPicker({ models, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState<"first" | "last" | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) trigger.current?.focus();
  };
  useDismiss(open, root, close);

  const lead = models?.kinds.find((kind) => kind.kind === models.lead) ?? null;
  const show = (how: "first" | "last" | null) => {
    setFocus(how);
    setOpen(true);
  };

  const entries: MenuEntry[] = (models?.kinds ?? []).map((kind) => {
    const Icon = ICON[kind.kind];
    return {
      type: "sub",
      id: kind.kind,
      label: kind.name,
      value: kind.model_name,
      icon: <Icon size={16} aria-hidden="true" />,
      title: `${kind.name} model`,
      entries: entriesFor(kind, onChange),
    };
  });

  const label = lead ? `Models. ${lead.name}: ${lead.model_name}` : "Models. Waiting for Talkman to connect";

  return (
    <div ref={root} className="relative min-w-0">
      <button
        ref={trigger}
        type="button"
        disabled={!lead}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        // Opened with the keyboard (no pointer in the click), the focus goes into the menu.
        onClick={(event) => (open ? close(false) : show(event.detail === 0 ? "first" : null))}
        onKeyDown={(event) => {
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          event.stopPropagation();
          show(event.key === "ArrowDown" ? "first" : "last");
        }}
        className={`flex h-9 max-w-[13rem] items-center gap-1.5 rounded-full px-3 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white disabled:opacity-40 ${
          open ? "bg-black/10 dark:bg-white/15" : "enabled:hover:bg-black/5 dark:enabled:hover:bg-white/10"
        }`}
      >
        <span className="min-w-0 truncate text-neutral-900 dark:text-neutral-100">{lead ? lead.model_name : "Models"}</span>
        {lead?.effort?.value && <span className="shrink-0 text-neutral-500 dark:text-neutral-400">{effortName(lead.effort.value)}</span>}
      </button>

      {open && models && (
        <MenuClose.Provider value={close}>
          <MenuPanel entries={entries} label="Models" focus={focus} wide className="bottom-full right-0 z-30 mb-3" />
        </MenuClose.Provider>
      )}
    </div>
  );
}
