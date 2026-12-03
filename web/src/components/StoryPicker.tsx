"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, BookOpen, ChevronDown, X } from "lucide-react";
import type { Host } from "@/lib/host";
import { groupStories, type Story } from "@/lib/stories";

type Props = {
  host: Host;
  sessionId: string;
  /** The open story, by Storybook's id for it. Null when none is. */
  story: string | null;
  onPick: (story: Story | null) => void;
  /** Whether Storybook is running: its list cannot be asked for before. */
  ready: boolean;
  /** On the start screen the list is all there is, laid out in the open. In the corner it drops down from a button. */
  inline?: boolean;
  /** The component this one was opened from, when a change turned out to belong here. */
  cameFrom?: string | null;
  onBack?: () => void;
};

const surface = "rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 shadow-sm";
const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white";

/**
 * Picks the story to work on. A story is one component, in one state, drawn on its
 * own by the project's Storybook with the data it needs. Picking one opens it: the
 * toolbar, history and the record are then about that component, and what is said
 * changes it.
 */
export function StoryPicker({ host, sessionId, story, onPick, ready, inline = false, cameFrom, onBack }: Props) {
  const [open, setOpen] = useState(false);
  const [stories, setStories] = useState<Story[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const { stories: listStories } = host;
  const showing = inline || open;

  // The list is asked for when it is shown, and when a story is open: its name is in the list.
  const wanted = showing || story !== null;
  useEffect(() => {
    if (!wanted || !ready) return;
    let stale = false;
    listStories(sessionId).then(
      (answer) => {
        if (stale) return;
        setStories(answer.stories);
        setError(answer.stories.length ? null : (answer.error ?? null));
      },
      (failure) => !stale && setError(failure instanceof Error ? failure.message : String(failure)),
    );
    return () => {
      stale = true;
    };
  }, [wanted, ready, sessionId, listStories]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onDown = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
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

  const groups = groupStories(stories ?? [], query);
  const first = groups[0]?.stories[0];
  const current = stories?.find((entry) => entry.id === story) ?? null;
  const pick = (next: Story | null) => {
    setOpen(false);
    setQuery("");
    onPick(next);
  };

  const list = (
    <>
      <input
        autoFocus
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && first) pick(first);
        }}
        placeholder="Find a story"
        aria-label="Find a story"
        className="h-9 w-full rounded-md bg-black/5 dark:bg-white/10 px-2.5 text-sm text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-500 focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
      />
      <div className={`mt-2 overflow-y-auto ${inline ? "max-h-[60vh]" : "max-h-80"}`} aria-label="Stories">
        {error && <p className="px-2 py-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
        {!stories && !error && <p className="px-2 py-2 text-xs text-neutral-500 dark:text-neutral-400">Asking Storybook for its stories…</p>}
        {stories && groups.length === 0 && !error && (
          <p className="px-2 py-2 text-xs text-neutral-500 dark:text-neutral-400">
            {stories.length ? "Nothing matches." : "This Storybook has no stories."}
          </p>
        )}
        {groups.map((group) => (
          <section key={group.title} className="mb-1">
            <h3 className="truncate px-2 pb-0.5 pt-1.5 text-xs text-neutral-500 dark:text-neutral-400">{group.title}</h3>
            <ul>
              {group.stories.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    onClick={() => pick(entry)}
                    aria-current={entry.id === story || undefined}
                    className={`block w-full truncate rounded-md px-2 py-1.5 text-left text-[13px] font-medium text-neutral-900 dark:text-neutral-100 ${focusRing} ${
                      entry.id === story ? "bg-black/5 dark:bg-white/10" : "hover:bg-black/5 dark:hover:bg-white/10"
                    }`}
                  >
                    {entry.name}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );

  if (inline) {
    return (
      <div className="w-full max-w-md">
        <p className="mb-3 text-sm text-neutral-600 dark:text-neutral-300">Choose a story to work on.</p>
        {list}
      </div>
    );
  }

  return (
    <div ref={box} className="relative">
      <div className={`flex h-9 items-center ${surface}`}>
        {cameFrom && onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={`Back to ${cameFrom.slice(cameFrom.lastIndexOf("/") + 1)}`}
            title={`Back to ${cameFrom.slice(cameFrom.lastIndexOf("/") + 1)}`}
            className={`ml-1 grid size-7 shrink-0 place-items-center rounded-md text-neutral-600 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10 hover:text-neutral-900 dark:hover:text-neutral-100 ${focusRing}`}
          >
            <ArrowLeft size={15} />
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          title={current ? `${current.title}: ${current.name}` : "Pick a story to work on"}
          className={`flex h-full max-w-64 items-center gap-1.5 rounded-lg pl-2.5 pr-2 text-sm font-medium text-neutral-900 dark:text-neutral-100 ${focusRing}`}
        >
          <BookOpen size={15} className="shrink-0" />
          <span className="truncate">{current ? `${current.title.slice(current.title.lastIndexOf("/") + 1)}: ${current.name}` : "Choose a story"}</span>
          <ChevronDown size={14} className="shrink-0 text-neutral-400 dark:text-neutral-500" />
        </button>
        {story && (
          <button
            type="button"
            onClick={() => pick(null)}
            aria-label="Leave this story"
            title="Leave this story and go back to the list"
            className={`mr-1 grid size-7 shrink-0 place-items-center rounded-md text-neutral-500 dark:text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10 hover:text-neutral-900 dark:hover:text-neutral-100 ${focusRing}`}
          >
            <X size={14} />
          </button>
        )}
      </div>
      {open && <div className={`absolute right-0 top-full z-30 mt-2 w-80 p-2 ${surface}`}>{list}</div>}
    </div>
  );
}
