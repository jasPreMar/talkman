"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Component, Plus, Search } from "lucide-react";
import type { Host } from "@/lib/host";
import { searchPaths } from "@/lib/search";

/** The height of one row, and how many show before the list scrolls: the half row says there is more. */
const ROW = 52;
const ROWS = 5.5;
/** How far from its end the list fades out. */
const FADE = 44;
/** How many rows are drawn at most. A big project has thousands of files: typing narrows them. */
const MAX_ROWS = 200;

type Props = {
  host: Host;
  sessionId: string;
  onPick: (file: string) => void;
  onCreate: () => void;
};

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white";
const secondary = `flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-black/5 px-3 text-sm font-medium text-neutral-900 hover:bg-black/10 dark:bg-white/10 dark:text-neutral-100 dark:hover:bg-white/15 ${focusRing}`;

const nameOf = (file: string) => file.slice(file.lastIndexOf("/") + 1);
const folderOf = (file: string) => file.slice(0, Math.max(0, file.lastIndexOf("/")));

/**
 * Where a session begins, before a component is picked: the project's
 * components a few at a time, a field that finds one by its name or folder,
 * and a way to start a new one.
 */
export function ComponentStart({ host, sessionId, onPick, onCreate }: Props) {
  const [files, setFiles] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The list fades out at its lower edge while there is more below it.
  const [more, setMore] = useState(true);
  const [typed, setTyped] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const { files: listFiles } = host;

  useEffect(() => {
    let stale = false;
    listFiles(sessionId).then(
      (list) => !stale && setFiles(list),
      (failure) => !stale && setError(failure instanceof Error ? failure.message : String(failure)),
    );
    return () => {
      stale = true;
    };
  }, [sessionId, listFiles]);

  const matches = useMemo(() => searchPaths(files ?? [], typed), [files, typed]);
  const visible = matches.slice(0, MAX_ROWS);
  const searching = typed.trim() !== "";
  const scrolls = visible.length > ROWS;
  const fade = scrolls && more ? `linear-gradient(to bottom, black calc(100% - ${FADE}px), transparent)` : undefined;

  return (
    <section aria-labelledby="component-start-title" className="w-full max-w-sm">
      <h1 id="component-start-title" className="text-center text-sm font-medium text-neutral-900 dark:text-neutral-100">
        Select a component to edit
      </h1>

      {error && (
        <p role="alert" className="mt-3 text-center text-xs text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {!files && !error && (
        <p role="status" className="mt-3 text-center text-xs text-neutral-500 dark:text-neutral-400">
          Looking through the project…
        </p>
      )}
      {files && files.length === 0 && (
        <p className="mt-3 text-center text-xs text-neutral-500 dark:text-neutral-400">
          This project has no components yet.
        </p>
      )}

      {files && files.length > 0 && (
        <div className="relative mt-3">
          <Search
            size={15}
            aria-hidden="true"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400"
          />
          <input
            type="search"
            autoFocus
            value={typed}
            onChange={(event) => {
              setTyped(event.target.value);
              // A new search starts at its best match.
              list.current?.scrollTo({ top: 0 });
              setMore(true);
            }}
            onKeyDown={(event) => {
              // Enter takes the best match. Down moves into the list.
              if (event.key === "Enter" && searching && visible.length > 0) onPick(visible[0]);
              else if (event.key === "ArrowDown") {
                event.preventDefault();
                list.current?.querySelector("button")?.focus();
              } else if (event.key === "Escape" && typed) {
                event.stopPropagation();
                setTyped("");
              }
            }}
            placeholder="Search by name or folder"
            aria-label="Search components by name or folder"
            aria-controls="component-start-list"
            className="h-9 w-full rounded-lg bg-black/5 pl-9 pr-3 text-sm text-neutral-900 outline-none placeholder:text-neutral-500 focus:ring-2 focus:ring-neutral-900 dark:bg-white/10 dark:text-neutral-100 dark:placeholder:text-neutral-400 dark:focus:ring-white [&::-webkit-search-cancel-button]:hidden"
          />
        </div>
      )}
      {files && files.length > 0 && (
        <p role="status" className="mt-2 px-1 text-xs text-neutral-500 dark:text-neutral-400">
          {matches.length === 0
            ? `Nothing in this project matches “${typed.trim()}”.`
            : matches.length > MAX_ROWS
              ? `The first ${MAX_ROWS} of ${matches.length.toLocaleString()}. Type to narrow them down.`
              : searching
                ? `${matches.length} ${matches.length === 1 ? "match" : "matches"}`
                : `${matches.length} ${matches.length === 1 ? "file" : "files"}`}
        </p>
      )}

      {visible.length > 0 && (
        <ul
          id="component-start-list"
          ref={list}
          aria-label="Components"
          onScroll={(event) => {
            const list = event.currentTarget;
            setMore(list.scrollHeight - list.scrollTop - list.clientHeight > 4);
          }}
          // The padding leaves room for a row's focus ring, which the scrolling edge would cut off.
          style={{ maxHeight: ROW * ROWS + 4, maskImage: fade, WebkitMaskImage: fade }}
          className="mt-1 flex flex-col overflow-y-auto p-1"
        >
          {visible.map((file) => (
            <li key={file}>
              <button
                type="button"
                onClick={() => onPick(file)}
                style={{ height: ROW }}
                className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 text-left hover:bg-black/5 dark:hover:bg-white/10 ${focusRing}`}
              >
                <Component size={15} aria-hidden="true" className="shrink-0 text-neutral-500 dark:text-neutral-400" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-neutral-900 dark:text-neutral-100">
                    {nameOf(file)}
                  </span>
                  <span className="block truncate text-xs text-neutral-500 dark:text-neutral-400" title={file}>
                    {folderOf(file) || "top of the project"}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <button type="button" onClick={onCreate} className={`mt-3 ${secondary}`}>
        <Plus size={15} aria-hidden="true" />
        Create new component
      </button>
    </section>
  );
}
