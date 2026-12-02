"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, Component, Plus, X } from "lucide-react";
import type { Host } from "@/lib/host";
import { searchPaths } from "@/lib/search";

type Props = {
  host: Host;
  sessionId: string;
  /** The file being worked on, as a path inside the session. Null when none is picked. */
  file: string | null;
  onPick: (file: string | null) => void;
  /** Start a new component: the dialog that names it opens elsewhere. */
  onCreate: () => void;
  /** The component this one was opened from, when a change turned out to belong here. */
  cameFrom?: string | null;
  onBack?: () => void;
};

const surface = "rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 shadow-sm";
const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white";

const nameOf = (file: string) => file.slice(file.lastIndexOf("/") + 1);
const folderOf = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf("/")));

/**
 * Picks the component to work on: one file of the session's project. Picking
 * one is "diving in": the toolbar, history and the record are then about that
 * file, and what is said changes it.
 */
export function FilePicker({ host, sessionId, file, onPick, onCreate, cameFrom, onBack }: Props) {
  const [open, setOpen] = useState(false);
  const [files, setFiles] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const { files: listFiles } = host;

  useEffect(() => {
    if (!open) return;
    let stale = false;
    listFiles(sessionId).then(
      (list) => !stale && setFiles(list),
      (failure) => !stale && setError(failure instanceof Error ? failure.message : String(failure)),
    );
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
      stale = true;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [open, sessionId, listFiles]);

  const shown = searchPaths(files ?? [], query).slice(0, 200);

  const pick = (next: string | null) => {
    setOpen(false);
    setQuery("");
    onPick(next);
  };

  return (
    <div ref={box} className="relative">
      <div className={`flex h-9 items-center ${surface}`}>
        {cameFrom && onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label={`Back to ${nameOf(cameFrom)}`}
            title={`Back to ${nameOf(cameFrom)}`}
            className={`ml-1 grid size-7 shrink-0 place-items-center rounded-md text-neutral-600 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10 hover:text-neutral-900 dark:hover:text-neutral-100 ${focusRing}`}
          >
            <ArrowLeft size={15} />
          </button>
        )}
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          title={file ?? "Pick a component to work on"}
          className={`flex h-full max-w-56 items-center gap-1.5 rounded-lg ${cameFrom && onBack ? "pl-1.5" : "pl-2.5"} pr-2 text-sm ${
            file ? "font-medium text-neutral-900 dark:text-neutral-100" : "text-neutral-600 dark:text-neutral-300"
          } hover:text-neutral-900 dark:hover:text-neutral-100 ${focusRing}`}
        >
          <Component size={15} className="shrink-0" />
          <span className="truncate">{file ? nameOf(file) : "Choose a component"}</span>
          <ChevronDown size={14} className="shrink-0 text-neutral-400 dark:text-neutral-500" />
        </button>
        {file && (
          <button
            type="button"
            onClick={() => pick(null)}
            aria-label={`Leave ${nameOf(file)}`}
            title="Leave this component and go back to the whole project"
            className={`mr-1 grid size-7 shrink-0 place-items-center rounded-md text-neutral-500 dark:text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10 hover:text-neutral-900 dark:hover:text-neutral-100 ${focusRing}`}
          >
            <X size={14} />
          </button>
        )}
      </div>

      {open && (
        <div className={`absolute right-0 top-full z-30 mt-2 w-80 p-2 ${surface}`}>
          <input
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && shown[0]) pick(shown[0]);
            }}
            placeholder="Find a component"
            aria-label="Find a component"
            className="h-9 w-full rounded-md bg-black/5 dark:bg-white/10 px-2.5 text-sm text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-500 focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
          />
          <ul className="mt-2 max-h-80 overflow-y-auto" aria-label="Components">
            {error && <li className="px-2 py-2 text-xs text-red-600 dark:text-red-400">{error}</li>}
            {!files && !error && <li className="px-2 py-2 text-xs text-neutral-500 dark:text-neutral-400">Looking through the project…</li>}
            {files && shown.length === 0 && (
              <li className="px-2 py-2 text-xs text-neutral-500 dark:text-neutral-400">
                {files.length ? "Nothing matches." : "Found no component or page files in this project."}
              </li>
            )}
            {shown.map((path) => (
              <li key={path}>
                <button
                  type="button"
                  onClick={() => pick(path)}
                  aria-current={path === file || undefined}
                  className={`flex w-full flex-col rounded-md px-2 py-1.5 text-left ${focusRing} ${
                    path === file ? "bg-black/5 dark:bg-white/10" : "hover:bg-black/5 dark:hover:bg-white/10"
                  }`}
                >
                  <span className="truncate text-[13px] font-medium text-neutral-900 dark:text-neutral-100">{nameOf(path)}</span>
                  <span className="truncate text-xs text-neutral-500 dark:text-neutral-400">{folderOf(path) || "top of the project"}</span>
                </button>
              </li>
            ))}
          </ul>
          {/* Always in reach, however long the list above is. */}
          <div className="mt-2 border-t border-black/10 pt-2 dark:border-white/15">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setQuery("");
                onCreate();
              }}
              className={`flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-black/5 px-3 text-sm font-medium text-neutral-900 hover:bg-black/10 dark:bg-white/10 dark:text-neutral-100 dark:hover:bg-white/15 ${focusRing}`}
            >
              <Plus size={15} aria-hidden="true" />
              Create new component
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
