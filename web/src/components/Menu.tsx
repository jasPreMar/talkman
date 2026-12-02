"use client";

import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Check, ChevronRight } from "lucide-react";
import { aiming, placeSubmenu, type SubmenuPlace } from "@/lib/usage";

/** One line of a menu. */
export type MenuEntry =
  /** One of several, of which one is chosen. `shortcut` is a key that picks it while the menu has the focus. */
  | { type: "choice"; id: string; label: string; checked: boolean; shortcut?: string; onPick: () => void }
  /** Opens another menu beside this one. `value` says what is set there now. */
  | { type: "sub"; id: string; label: string; value?: string; icon?: ReactNode; title: string; entries: MenuEntry[] }
  | { type: "switch"; id: string; label: string; hint?: string; on: boolean; onToggle: (on: boolean) => void }
  | { type: "action"; id: string; label: string; disabled?: boolean; onPick: () => void }
  | { type: "heading"; id: string; label: string }
  | { type: "rule"; id: string };

/** Closes the whole menu, from anywhere inside it. */
export const MenuClose = createContext<(refocus: boolean) => void>(() => {});

/** How wide a menu is drawn, for deciding which side of its parent has room for it. */
const WIDTH = 264;
/** A pointer heading for the open submenu may rest on another line this long before that line takes over. */
const AIM_MS = 350;

const surface = "rounded-2xl border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 p-1 shadow-lg";
const line =
  "flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-sm outline-none enabled:hover:bg-black/5 dark:enabled:hover:bg-white/10 focus-visible:bg-black/5 dark:focus-visible:bg-white/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white disabled:opacity-40";
const strong = "text-neutral-900 dark:text-neutral-100";
const soft = "text-neutral-500 dark:text-neutral-400";

const PLACE: Record<SubmenuPlace, string> = {
  right: "bottom-0 left-full ml-1",
  left: "bottom-0 right-full mr-1",
  above: "bottom-full right-0 mb-1",
};

type Props = {
  entries: MenuEntry[];
  /** What the menu is, for someone who cannot see it. */
  label: string;
  /** Where the focus goes as the menu appears. Null leaves it where it is, as when a pointer opened it. */
  focus: "first" | "last" | "checked" | null;
  /** Where the menu sits. A submenu is placed by its parent. */
  className: string;
  /** Wider than usual, for lines that say more. */
  wide?: boolean;
  /** For a submenu: the left arrow goes back to the line that opened it. */
  onBack?: () => void;
  /** For a submenu: the pointer has arrived in it. */
  onArrive?: () => void;
};

/**
 * A menu whose lines can open further menus beside it. It follows the usual
 * keys: up and down move, right or Enter opens a submenu, left goes back, and
 * Escape (handled by whoever opened the menu) closes it all. Space is left
 * alone: it presses the button that has the focus.
 */
export function MenuPanel({ entries, label, focus, className, wide = false, onBack, onArrive }: Props) {
  const close = useContext(MenuClose);
  // Which submenu is open, and whether the focus should move into it.
  const [open, setOpen] = useState<{ id: string; focus: boolean } | null>(null);
  const [place, setPlace] = useState<SubmenuPlace>("right");
  const box = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const child = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const aim = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sub = entries.find((entry) => entry.type === "sub" && entry.id === open?.id);
  const openEntry = sub?.type === "sub" ? sub : null;

  const items = () => [...(menu.current?.querySelectorAll<HTMLElement>("[data-menu-item]:not(:disabled)") ?? [])];
  const stopAim = () => {
    if (aim.current) clearTimeout(aim.current);
    aim.current = null;
  };
  useEffect(() => stopAim, []);

  // The focus follows the keyboard into a menu as it appears.
  useEffect(() => {
    if (!focus) return;
    const all = items();
    const checked = all.find((element) => element.getAttribute("aria-checked") === "true");
    (focus === "last" ? all[all.length - 1] : focus === "checked" ? (checked ?? all[0]) : all[0])?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the menu appears
  }, []);

  // A submenu opens beside this menu, on whichever side has room.
  useLayoutEffect(() => {
    if (!openEntry || !box.current) return;
    const measure = () => {
      const rect = box.current?.getBoundingClientRect();
      if (rect) setPlace(placeSubmenu(rect, WIDTH, window.innerWidth));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [openEntry]);

  const onKey = (event: KeyboardEvent) => {
    // Keys pressed in a menu are the menu's: the page's shortcuts (arrows move through
    // history, letters switch modes) must not act on them. Command, the talk key, passes through.
    if (event.key !== " " && event.key !== "Tab" && !event.metaKey && !event.ctrlKey) event.stopPropagation();
    if (event.key === "Tab") return close(false);
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to =
      event.key === "ArrowDown"
        ? (at + 1) % all.length
        : event.key === "ArrowUp"
          ? (at - 1 + all.length) % all.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? all.length - 1
              : -1;
    if (to >= 0) {
      event.preventDefault();
      stopAim();
      setOpen(null);
      all[to]?.focus();
      return;
    }
    const id = (document.activeElement as HTMLElement | null)?.dataset.menuItem;
    const entry = entries.find((candidate) => candidate.id === id);
    if ((event.key === "ArrowRight" || event.key === "Enter") && entry?.type === "sub") {
      event.preventDefault();
      setOpen({ id: entry.id, focus: true });
    } else if (event.key === "ArrowLeft" && onBack) {
      event.preventDefault();
      onBack();
    } else {
      const picked = entries.find((candidate) => candidate.type === "choice" && candidate.shortcut === event.key);
      if (picked?.type === "choice") {
        event.preventDefault();
        picked.onPick();
      }
    }
  };

  // Resting on a line opens its submenu, or closes the one that is open. A pointer on its
  // way to the open submenu crosses other lines: those wait, so it is still there on arrival.
  const onPoint = (event: PointerEvent, entry: MenuEntry) => {
    if (event.pointerType === "touch") return;
    const from = pointer.current;
    const to = { x: event.clientX, y: event.clientY };
    pointer.current = to;
    const want = entry.type === "sub" ? entry.id : null;
    if (want === (open?.id ?? null)) return stopAim();
    // The wrapper takes no room of its own, so the submenu's box is the element inside it.
    const rect = open ? child.current?.firstElementChild?.getBoundingClientRect() : null;
    const heading =
      !!rect && !!from && place !== "above" && aiming(from, to, { x: place === "right" ? rect.left : rect.right, top: rect.top, bottom: rect.bottom });
    stopAim();
    const change = () => setOpen(want ? { id: want, focus: false } : null);
    if (!heading) return change();
    aim.current = setTimeout(() => {
      aim.current = null;
      change();
    }, AIM_MS);
  };

  // Tab reaches the menu at one line, and the arrows move among the rest.
  const firstId = entries.find((entry) => entry.type !== "rule" && entry.type !== "heading" && !(entry.type === "action" && entry.disabled))?.id;
  const tab = (id: string) => (id === firstId ? 0 : -1);

  return (
    <div ref={box} onPointerEnter={onArrive} className={`absolute max-w-[calc(100vw-1.5rem)] ${wide ? "w-[21rem]" : "w-[16.5rem]"} ${surface} ${className}`}>
      <div ref={menu} role="menu" aria-label={label} onKeyDown={onKey} className="max-h-[min(26rem,calc(100vh-7rem))] overflow-y-auto overscroll-contain">
        {entries.map((entry) => {
          if (entry.type === "rule") return <div key={entry.id} role="separator" className="mx-2.5 my-1 h-px bg-black/10 dark:bg-white/15" />;
          if (entry.type === "heading") {
            return (
              <div key={entry.id} role="presentation" className={`px-2.5 pb-0.5 pt-1.5 text-xs ${soft}`}>
                {entry.label}
              </div>
            );
          }
          const shared = {
            "data-menu-item": entry.id,
            type: "button" as const,
            onPointerMove: (event: PointerEvent) => onPoint(event, entry),
          };
          if (entry.type === "sub") {
            return (
              <button
                key={entry.id}
                {...shared}
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={open?.id === entry.id}
                aria-label={entry.value ? `${entry.label}: ${entry.value}` : entry.label}
                tabIndex={tab(entry.id)}
                onClick={(event) => {
                  stopAim();
                  // A press from the keyboard goes on into the submenu.
                  setOpen({ id: entry.id, focus: event.detail === 0 });
                }}
                className={`${line} ${open?.id === entry.id ? "bg-black/5 dark:bg-white/10" : ""}`}
              >
                {entry.icon && <span className={`grid size-4 shrink-0 place-items-center ${soft}`}>{entry.icon}</span>}
                <span className={`shrink-0 ${strong} ${entry.icon ? "font-medium" : ""}`}>{entry.label}</span>
                {/* What is set there now: beside the name under an icon, at the far side otherwise. */}
                <span className={`min-w-0 flex-1 truncate ${soft} ${entry.icon ? "" : "text-right"}`}>{entry.value}</span>
                <ChevronRight size={14} aria-hidden="true" className={`shrink-0 ${soft}`} />
              </button>
            );
          }
          if (entry.type === "choice") {
            return (
              <button
                key={entry.id}
                {...shared}
                role="menuitemradio"
                aria-checked={entry.checked}
                aria-keyshortcuts={entry.shortcut}
                tabIndex={tab(entry.id)}
                onClick={entry.onPick}
                className={line}
              >
                <span className={`min-w-0 flex-1 truncate ${strong}`}>{entry.label}</span>
                {/* The tick takes the place of the key that would pick it. */}
                <span className={`grid h-4 min-w-4 shrink-0 place-items-center tabular-nums ${entry.checked ? "text-[#2f6bff] dark:text-[#7da2ff]" : soft}`}>
                  {entry.checked ? <Check size={16} aria-hidden="true" /> : <span aria-hidden="true">{entry.shortcut}</span>}
                </span>
              </button>
            );
          }
          if (entry.type === "switch") {
            return (
              <button
                key={entry.id}
                {...shared}
                role="menuitemcheckbox"
                aria-checked={entry.on}
                title={entry.hint}
                tabIndex={tab(entry.id)}
                onClick={() => entry.onToggle(!entry.on)}
                className={line}
              >
                <span className={`min-w-0 flex-1 truncate ${strong}`}>{entry.label}</span>
                <span
                  aria-hidden="true"
                  className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors duration-150 ${
                    entry.on ? "bg-[#2f6bff]" : "bg-black/20 dark:bg-white/25"
                  }`}
                >
                  <span
                    className={`size-4 rounded-full bg-white shadow-sm motion-safe:transition-transform motion-safe:duration-150 ${entry.on ? "translate-x-4" : ""}`}
                  />
                </span>
              </button>
            );
          }
          return (
            <button key={entry.id} {...shared} role="menuitem" disabled={entry.disabled} tabIndex={entry.disabled ? -1 : tab(entry.id)} onClick={entry.onPick} className={line}>
              <span className={`min-w-0 flex-1 truncate ${strong}`}>{entry.label}</span>
            </button>
          );
        })}
      </div>

      {openEntry && (
        <div ref={child} className="contents">
          <MenuPanel
            // Opened again from the keyboard, it appears afresh, so the focus goes in.
            key={`${openEntry.id}:${open?.focus}`}
            entries={openEntry.entries}
            label={openEntry.title}
            focus={open?.focus ? "checked" : null}
            className={`z-10 ${PLACE[place]}`}
            onArrive={stopAim}
            onBack={() => {
              const opener = menu.current?.querySelector<HTMLElement>(`[data-menu-item="${CSS.escape(openEntry.id)}"]`);
              setOpen(null);
              opener?.focus();
            }}
          />
        </div>
      )}
    </div>
  );
}
