"use client";

import { useEffect, useRef, useState } from "react";
import { Check, GitCommitHorizontal, GitMerge } from "lucide-react";
import type { Host, Session } from "@/lib/host";

const primary =
  "flex h-9 items-center gap-1.5 rounded-lg bg-neutral-900 dark:bg-white px-3 text-sm font-medium text-white dark:text-neutral-900 shadow-sm hover:bg-neutral-800 dark:hover:bg-neutral-200 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white";
const surface =
  "rounded-lg border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 shadow-sm";

/**
 * One button for the next step in getting a session's work back into the
 * project. It reads Commit while there are uncommitted changes, then Merge
 * once they are committed, and says so when there is nothing left to do.
 */
export function GitButton({ session, host }: { session: Session; host: Host }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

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

  if (!session.branch || !session.git) return null;
  const { changed, ahead } = session.git;

  const attempt = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      setOpen(false);
      setMessage("");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  };

  const problem = error && (
    <p role="alert" className={`absolute right-0 top-full mt-2 w-72 p-3 text-xs leading-5 text-red-600 dark:text-red-400 ${surface}`}>
      {error}
    </p>
  );

  if (changed > 0) {
    const fallback = `Changes from ${session.name}`;
    return (
      <div ref={box} className="relative">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className={primary}>
          <GitCommitHorizontal size={16} />
          Commit
          <span className="rounded-full bg-white/20 dark:bg-black/15 px-1.5 text-xs tabular-nums" title={`${changed} changed`}>
            {changed}
          </span>
        </button>
        {open && (
          <form
            className={`absolute right-0 top-full z-30 mt-2 w-72 p-2 ${surface}`}
            onSubmit={(event) => {
              event.preventDefault();
              void attempt(() => host.commit(session.id, message.trim() || fallback));
            }}
          >
            <label className="block px-1 pb-1 text-xs text-neutral-500 dark:text-neutral-400" htmlFor="commit-message">
              Commit {changed} changed {changed === 1 ? "file" : "files"} to {session.branch}
            </label>
            <input
              id="commit-message"
              autoFocus
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder={fallback}
              className="h-9 w-full rounded-md bg-black/5 dark:bg-white/10 px-2.5 text-sm text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-500 focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
            />
            {/* What the commit will take. Changes to the data stories are shown with are not in it. */}
            {session.git.files && session.git.files.length > 0 && (
              <ul className="max-h-32 overflow-y-auto px-1 pt-2 text-xs leading-5 text-neutral-500 dark:text-neutral-400">
                {session.git.files.map((file) => {
                  // The name first: it is what tells one file from another, and a long folder would push it out of sight.
                  const cut = file.lastIndexOf("/") + 1;
                  return (
                    <li key={file} className="truncate" title={file}>
                      <span className="text-neutral-900 dark:text-neutral-100">{file.slice(cut)}</span>
                      {cut > 0 && <span> in {file.slice(0, cut - 1)}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
            {session.git.unprepared && session.git.unprepared.length > 0 && (
              <p className="px-1 pt-2 text-xs leading-5 text-amber-700 dark:text-amber-400">
                Left out, its change could not be separated from the story&apos;s data: {session.git.unprepared.join(", ")}
              </p>
            )}
            {error && (
              <p role="alert" className="px-1 pt-2 text-xs leading-5 text-red-600 dark:text-red-400">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy} className={`${primary} mt-2 w-full justify-center`}>
              {busy ? "Committing…" : "Commit"}
            </button>
          </form>
        )}
      </div>
    );
  }

  if (ahead > 0) {
    return (
      <div className="relative">
        <button
          type="button"
          disabled={busy}
          onClick={() => void attempt(() => host.merge(session.id))}
          title={`Bring ${ahead} ${ahead === 1 ? "commit" : "commits"} from ${session.branch} into ${session.target}`}
          className={primary}
        >
          <GitMerge size={16} />
          {busy ? "Merging…" : `Merge into ${session.target}`}
        </button>
        {problem}
      </div>
    );
  }

  return (
    <span
      className={`flex h-9 items-center gap-1.5 px-3 text-sm text-neutral-500 dark:text-neutral-400 ${surface}`}
      title={`Nothing to commit or merge into ${session.target}`}
    >
      <Check size={15} />
      Up to date
    </span>
  );
}
