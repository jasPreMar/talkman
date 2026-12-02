"use client";

import { useEffect, useMemo, useState } from "react";
import { GitBranch, Search } from "lucide-react";
import type { Branches, Host } from "@/lib/host";
import { searchPaths } from "@/lib/search";

/** How many branches are drawn at most. A shared repository has hundreds: typing narrows them. */
const MAX_ROWS = 40;

const focusRing = "focus-visible:outline-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white";

type Props = {
  host: Host;
  workspaceId: string;
  /** What choosing a branch does, in a few words: the field's label. */
  label: string;
  /** The branch that is the choice now, shown first and marked. Null marks the one checked out. */
  chosen?: string | null;
  /** Only branches work can be merged into: the local ones. */
  localOnly?: boolean;
  busy?: boolean;
  onPick: (branch: string) => void;
  /** What to do when the branches cannot be read, and what the button for it says. */
  fallback?: { label: string; run: () => void };
};

/** A repository's branches with a field that finds one by typing: the most recently worked on come first. */
export function BranchPicker({ host, workspaceId, label, chosen = null, localOnly = false, busy = false, onPick, fallback }: Props) {
  const [found, setFound] = useState<Branches | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const { branches: load } = host;

  useEffect(() => {
    let stale = false;
    load(workspaceId).then(
      (result) => !stale && setFound(result),
      (failure) => !stale && setError(failure instanceof Error ? failure.message : String(failure)),
    );
    return () => {
      stale = true;
    };
  }, [workspaceId, load]);

  const marked = chosen ?? found?.current ?? null;
  const remote = useMemo(() => new Set(found?.branches.filter((branch) => branch.remote).map((branch) => branch.name)), [found]);
  const names = useMemo(() => {
    const all = (found?.branches ?? []).filter((branch) => !localOnly || !branch.remote).map((branch) => branch.name);
    // The choice as it stands is first, so that Enter with nothing typed keeps it.
    return marked && all.includes(marked) ? [marked, ...all.filter((name) => name !== marked)] : all;
  }, [found, localOnly, marked]);
  const matches = useMemo(() => searchPaths(names, typed), [names, typed]);
  const shown = matches.slice(0, MAX_ROWS);

  return (
    <div>
      <div className="relative">
        <Search
          size={14}
          aria-hidden="true"
          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-500 dark:text-neutral-400"
        />
        <input
          type="search"
          autoFocus
          value={typed}
          disabled={busy}
          onChange={(event) => setTyped(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && shown[0]) {
              event.preventDefault();
              onPick(shown[0]);
            } else if (event.key === "ArrowDown") {
              event.preventDefault();
              event.currentTarget.parentElement?.parentElement?.querySelector<HTMLButtonElement>("ul button")?.focus();
            }
          }}
          placeholder="Search branches"
          aria-label={label}
          className="h-8 w-full rounded-md bg-black/5 pl-8 pr-2 text-[13px] text-neutral-900 outline-none placeholder:text-neutral-500 focus:ring-2 focus:ring-neutral-900 disabled:opacity-50 dark:bg-white/10 dark:text-neutral-100 dark:placeholder:text-neutral-400 dark:focus:ring-white [&::-webkit-search-cancel-button]:hidden"
        />
      </div>

      {error && (
        <div className="px-1 pt-2">
          <p role="alert" className="text-xs leading-5 text-red-600 dark:text-red-400">
            The branches could not be read: {error}
          </p>
          {fallback && (
            <button
              type="button"
              disabled={busy}
              onClick={fallback.run}
              className={`mt-1.5 h-7 rounded-md bg-black/5 px-2.5 text-xs font-medium text-neutral-900 hover:bg-black/10 disabled:opacity-50 dark:bg-white/10 dark:text-neutral-100 dark:hover:bg-white/15 ${focusRing}`}
            >
              {fallback.label}
            </button>
          )}
        </div>
      )}
      {!found && !error && (
        <p role="status" className="px-1 pt-2 text-xs text-neutral-500 dark:text-neutral-400">
          Reading the branches…
        </p>
      )}
      {found && matches.length === 0 && (
        <p role="status" className="px-1 pt-2 text-xs text-neutral-500 dark:text-neutral-400">
          {names.length ? `No branch matches “${typed.trim()}”.` : "This repository has no branches yet."}
        </p>
      )}

      {shown.length > 0 && (
        <ul aria-label="Branches" className="mt-1 max-h-56 space-y-0.5 overflow-y-auto p-0.5">
          {shown.map((name) => (
            <li key={name}>
              <button
                type="button"
                disabled={busy}
                onClick={() => onPick(name)}
                aria-current={name === marked || undefined}
                title={remote.has(name) ? `${name}: only on the remote. A local branch is made for it.` : name}
                className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] disabled:opacity-50 ${focusRing} ${
                  name === marked
                    ? "bg-black/5 font-medium text-neutral-900 dark:bg-white/10 dark:text-neutral-100"
                    : "text-neutral-700 hover:bg-black/5 dark:text-neutral-300 dark:hover:bg-white/10"
                }`}
              >
                <GitBranch size={13} aria-hidden="true" className="shrink-0 text-neutral-500 dark:text-neutral-400" />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                {name === found?.current && (
                  <span className="shrink-0 text-xs font-normal text-neutral-500 dark:text-neutral-400">checked out</span>
                )}
                {remote.has(name) && (
                  <span className="shrink-0 text-xs font-normal text-neutral-500 dark:text-neutral-400">remote</span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
      {matches.length > MAX_ROWS && (
        <p className="px-1 pt-1 text-xs text-neutral-500 dark:text-neutral-400">
          The first {MAX_ROWS} of {matches.length.toLocaleString()}. Type to narrow them down.
        </p>
      )}
    </div>
  );
}
