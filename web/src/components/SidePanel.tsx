"use client";

import { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  CornerUpLeft,
  Folder,
  FolderOpen,
  GitBranch,
  MoreHorizontal,
  PencilRuler,
  Plus,
  Wrench,
  X,
} from "lucide-react";
import { BranchPicker } from "@/components/BranchPicker";
import { gitSummary, type Host, type Session, type Workspace } from "@/lib/host";
import type { LogEntry } from "@/lib/usePablo";
import type { Timeline } from "@/lib/timeline";

type Props = {
  open: boolean;
  onClose: () => void;
  host: Host;
  /** The session this tab is in. Null is the scratch design. */
  current: Session | null;
  onSelect: (id: string | null) => void;
  /** The component being worked on in the session, as a path. Null when none is picked. */
  file: string | null;
  onLeaveFile: () => void;
  /** The record of what is being designed: what was said, and every change it caused. */
  log: LogEntry[];
  timeline: Timeline;
  onJump: (index: number) => void;
  /** Inside another app: only what was said and done here, with no projects, sessions, branches or folders. */
  embedded?: boolean;
};

const focusRing = "focus-visible:outline-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white";
const iconButton = `grid size-7 shrink-0 place-items-center rounded-md text-neutral-500 dark:text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10 hover:text-neutral-900 dark:hover:text-neutral-100 ${focusRing}`;
const row = `flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[13px] ${focusRing}`;
const rowIdle = "text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10";
const rowCurrent = "bg-black/5 dark:bg-white/10 text-neutral-900 dark:text-neutral-100 font-medium";
const menu =
  "absolute z-40 rounded-xl border border-black/10 dark:border-white/15 bg-white dark:bg-neutral-900 p-1 shadow-lg";

const TONE = {
  changed: "bg-amber-500",
  ahead: "bg-blue-500",
  clean: "bg-emerald-500",
  none: "bg-neutral-300 dark:bg-neutral-600",
};

/** A coloured dot for where a session stands in git, explained on hover and to screen readers. */
function GitDot({ session }: { session: Session }) {
  const { tone, text } = gitSummary(session);
  return (
    <span title={text} className={`size-2 shrink-0 rounded-full ${TONE[tone]}`}>
      <span className="sr-only">{text}</span>
    </span>
  );
}

/** Closes a popover on Escape or a click outside it. */
function useDismiss(open: boolean, close: () => void, host: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const onDown = (event: PointerEvent) => {
      if (!host.current?.contains(event.target as Node)) close();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open, close, host]);
}

// -- the list: workspaces, and the sessions inside each ---------------------------------------

function SessionList({ host, current, onSelect, onOpen }: Pick<Props, "host" | "current" | "onSelect"> & { onOpen: () => void }) {
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const [showArchived, setShowArchived] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState("");
  /** The workspace a new session is being started in, while its starting branch is chosen. */
  const [starting, setStarting] = useState<string | null>(null);

  const attempt = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(null);
    }
  };

  const select = (id: string | null) => {
    onSelect(id);
    onOpen();
  };

  const { workspaces, sessions } = host.state;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2">
        <button
          type="button"
          onClick={() => select(null)}
          aria-current={current === null || undefined}
          className={`${row} ${current === null ? rowCurrent : rowIdle}`}
        >
          <PencilRuler size={14} className="shrink-0 text-neutral-500 dark:text-neutral-400" />
          <span className="min-w-0 flex-1 truncate">Scratch design</span>
        </button>

        {workspaces.map((workspace: Workspace) => {
          const mine = sessions.filter((s) => s.workspaceId === workspace.id);
          const active = mine.filter((s) => !s.archived);
          const archived = mine.filter((s) => s.archived);
          const isClosed = closed[workspace.id];
          return (
            <section key={workspace.id} aria-label={workspace.name}>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setClosed({ ...closed, [workspace.id]: !isClosed })}
                  aria-expanded={!isClosed}
                  title={workspace.path}
                  className={`${row} min-w-0 flex-1 font-medium text-neutral-900 dark:text-neutral-100 hover:bg-black/5 dark:hover:bg-white/10`}
                >
                  {isClosed ? <ChevronRight size={14} className="shrink-0" /> : <ChevronDown size={14} className="shrink-0" />}
                  {isClosed ? <Folder size={14} className="shrink-0" /> : <FolderOpen size={14} className="shrink-0" />}
                  <span className="min-w-0 flex-1 truncate">{workspace.name}</span>
                </button>
                <button
                  type="button"
                  disabled={busy !== null}
                  onClick={() => {
                    // A repository's session starts from a branch, which is chosen first.
                    if (workspace.repo) return setStarting(starting === workspace.id ? null : workspace.id);
                    void attempt(workspace.id, async () => {
                      const session = await host.newSession(workspace.id);
                      select(session.id);
                    });
                  }}
                  aria-label={`New session in ${workspace.name}`}
                  aria-expanded={workspace.repo ? starting === workspace.id : undefined}
                  title={workspace.repo ? "New session: a new branch in its own copy of the code, from a branch you choose" : "New session"}
                  className={`${iconButton} disabled:opacity-40`}
                >
                  <Plus size={15} />
                </button>
              </div>

              {starting === workspace.id && (
                <div
                  role="group"
                  aria-label={`New session in ${workspace.name}`}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setStarting(null);
                  }}
                  className="ml-5 mt-1 rounded-lg border border-black/10 bg-white p-2 dark:border-white/15 dark:bg-neutral-900"
                >
                  <div className="flex items-center justify-between pb-1.5 pl-1">
                    <p className="text-xs font-medium text-neutral-900 dark:text-neutral-100">Start a new session from</p>
                    <button type="button" onClick={() => setStarting(null)} aria-label="Cancel" className={`${iconButton} size-6`}>
                      <X size={13} />
                    </button>
                  </div>
                  <BranchPicker
                    host={host}
                    workspaceId={workspace.id}
                    label="Branch to start the new session from"
                    busy={busy === workspace.id}
                    onPick={(branch) =>
                      attempt(workspace.id, async () => {
                        const session = await host.newSession(workspace.id, branch);
                        setStarting(null);
                        select(session.id);
                      })
                    }
                    fallback={{
                      label: "Start from what is checked out",
                      run: () =>
                        void attempt(workspace.id, async () => {
                          const session = await host.newSession(workspace.id);
                          setStarting(null);
                          select(session.id);
                        }),
                    }}
                  />
                  <p className="px-1 pt-1.5 text-xs leading-5 text-neutral-500 dark:text-neutral-400">
                    The session is a new branch made from the one you choose, and merges back into it.
                  </p>
                </div>
              )}

              {!isClosed && (
                <ul className="mt-0.5 space-y-0.5 pl-5">
                  {busy === workspace.id && (
                    <li className="px-2 py-1.5 text-xs text-neutral-500 dark:text-neutral-400" role="status">
                      Creating a session…
                    </li>
                  )}
                  {active.length === 0 && busy !== workspace.id && (
                    <li className="px-2 py-1.5 text-xs text-neutral-500 dark:text-neutral-400">
                      No sessions yet. Each one is a branch of its own.
                    </li>
                  )}
                  {active.map((session) => (
                    <li key={session.id} className="group flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => select(session.id)}
                        aria-current={current?.id === session.id || undefined}
                        className={`${row} min-w-0 flex-1 ${current?.id === session.id ? rowCurrent : rowIdle}`}
                      >
                        <GitDot session={session} />
                        <span className="min-w-0 flex-1 truncate">{session.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          attempt(session.id, async () => {
                            await host.archive(session.id, true);
                            if (current?.id === session.id) onSelect(null);
                          })
                        }
                        aria-label={`Archive ${session.name}`}
                        title="Archive: stops it running and hides it. Its branch and files are kept"
                        className={`${iconButton} opacity-0 focus-visible:opacity-100 group-hover:opacity-100`}
                      >
                        <Archive size={14} />
                      </button>
                    </li>
                  ))}
                  {archived.length > 0 && (
                    <li>
                      <button
                        type="button"
                        onClick={() => setShowArchived({ ...showArchived, [workspace.id]: !showArchived[workspace.id] })}
                        aria-expanded={!!showArchived[workspace.id]}
                        className={`${row} text-xs text-neutral-500 dark:text-neutral-400 hover:bg-black/5 dark:hover:bg-white/10`}
                      >
                        {showArchived[workspace.id] ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        Archived ({archived.length})
                      </button>
                      {showArchived[workspace.id] && (
                        <ul className="space-y-0.5 pl-4">
                          {archived.map((session) => (
                            <li key={session.id} className="flex items-center gap-1">
                              <span className="min-w-0 flex-1 truncate px-2 text-[13px] text-neutral-500 dark:text-neutral-400">
                                {session.name}
                              </span>
                              <button
                                type="button"
                                onClick={() => attempt(session.id, () => host.archive(session.id, false))}
                                aria-label={`Restore ${session.name}`}
                                title="Restore"
                                className={iconButton}
                              >
                                <ArchiveRestore size={14} />
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )}
                </ul>
              )}
            </section>
          );
        })}

        {host.available === false && (
          <p className="px-2 text-xs leading-5 text-neutral-500 dark:text-neutral-400" role="status">
            Projects need Pablo&apos;s local host, which is not running. Start everything with <code>./dev.sh</code>.
          </p>
        )}
        {error && (
          <p className="px-2 text-xs leading-5 text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}
      </div>

      <div className="shrink-0 border-t border-black/5 dark:border-white/10 p-2">
        {typing ? (
          <form
            className="flex items-center gap-1"
            onSubmit={(event) => {
              event.preventDefault();
              if (!typed.trim()) return;
              void attempt("folder", async () => {
                await host.addFolder(typed.trim());
                setTyping(false);
                setTyped("");
              });
            }}
          >
            <input
              autoFocus
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              placeholder="/path/to/project"
              aria-label="Folder path"
              className="h-8 min-w-0 flex-1 rounded-md bg-black/5 dark:bg-white/10 px-2 text-[13px] text-neutral-900 dark:text-neutral-100 outline-none placeholder:text-neutral-500 focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
            />
            <button type="button" onClick={() => setTyping(false)} aria-label="Cancel" className={iconButton}>
              <X size={14} />
            </button>
          </form>
        ) : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={host.available !== true || busy !== null}
              onClick={() => attempt("folder", () => host.openFolder())}
              className={`${row} flex-1 justify-center bg-black/5 dark:bg-white/10 font-medium text-neutral-900 dark:text-neutral-100 hover:bg-black/10 dark:hover:bg-white/15 disabled:opacity-40`}
            >
              <FolderOpen size={14} />
              {busy === "folder" ? "Choose a folder…" : "Open folder"}
            </button>
            <button
              type="button"
              disabled={host.available !== true}
              onClick={() => setTyping(true)}
              title="Type a folder's path instead"
              aria-label="Type a folder's path instead"
              className={`${iconButton} size-8 disabled:opacity-40`}
            >
              <MoreHorizontal size={15} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// -- one session -----------------------------------------------------------------------------------

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.5rem_1fr] gap-2 py-1 text-xs">
      <dt className="text-neutral-500 dark:text-neutral-400">{label}</dt>
      <dd className="min-w-0 break-words text-neutral-900 dark:text-neutral-100">{children}</dd>
    </div>
  );
}

/** The header of a session: back to the list, its name and details, its git state, and what can be done to it. */
function SessionHeader({
  session,
  workspace,
  host,
  onBack,
  onClose,
  onSelect,
}: {
  session: Session | null;
  workspace: Workspace | null;
  host: Host;
  onBack: () => void;
  onClose: () => void;
  onSelect: (id: string | null) => void;
}) {
  const [details, setDetails] = useState(false);
  const [actions, setActions] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  /** The branch popover: where the session came from, where its work goes, and changing that. */
  const [branching, setBranching] = useState(false);
  const [retargeting, setRetargeting] = useState(false);
  const [retargetError, setRetargetError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const bar = useRef<HTMLElement>(null);
  useDismiss(details || actions || branching, () => {
    setDetails(false);
    setActions(false);
    setBranching(false);
  }, bar);

  const name = session ? session.name : "Scratch design";

  return (
    <header ref={bar} className="relative flex h-12 shrink-0 items-center gap-1 border-b border-black/5 dark:border-white/10 px-2">
      <button type="button" onClick={onBack} aria-label="All sessions" title="All sessions" className={`${iconButton} size-8`}>
        <ArrowLeft size={16} />
      </button>

      {renaming !== null && session ? (
        <form
          className="min-w-0 flex-1"
          onSubmit={(event) => {
            event.preventDefault();
            if (renaming.trim()) void host.rename(session.id, renaming.trim());
            setRenaming(null);
          }}
        >
          <input
            autoFocus
            value={renaming}
            onChange={(event) => setRenaming(event.target.value)}
            onBlur={() => setRenaming(null)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setRenaming(null);
            }}
            aria-label="Session name"
            className="h-8 w-full rounded-md bg-black/5 dark:bg-white/10 px-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100 outline-none focus:ring-2 focus:ring-neutral-900 dark:focus:ring-white"
          />
        </form>
      ) : (
        <button
          type="button"
          onClick={() => {
            setDetails(!details);
            setActions(false);
            setBranching(false);
          }}
          aria-expanded={details}
          title="Details"
          // A ghost button: the name looks like a title until it is hovered.
          className={`flex h-8 min-w-0 items-center gap-1 rounded-md px-2 text-sm font-semibold text-neutral-900 dark:text-neutral-100 hover:bg-black/5 dark:hover:bg-white/10 ${focusRing}`}
        >
          <span className="truncate">{name}</span>
          <ChevronDown size={13} className="shrink-0 text-neutral-400 dark:text-neutral-500" />
        </button>
      )}

      <span className="flex-1" />
      {session?.branch && (
        <button
          type="button"
          onClick={() => {
            setBranching(!branching);
            setRetargeting(false);
            setRetargetError(null);
            setDetails(false);
            setActions(false);
          }}
          aria-expanded={branching}
          aria-label={`Branch: ${gitSummary(session).text}`}
          title={`Branch ${session.branch}, merges into ${session.target}. ${gitSummary(session).text}`}
          className={`${iconButton} relative size-8`}
        >
          <GitBranch size={15} />
          <span className={`absolute right-1 top-1 size-2 rounded-full ring-2 ring-white dark:ring-neutral-900 ${TONE[gitSummary(session).tone]}`} />
        </button>
      )}
      {session && (
        <button
          type="button"
          onClick={() => {
            setActions(!actions);
            setDetails(false);
            setBranching(false);
          }}
          aria-expanded={actions}
          aria-label="Session actions"
          title="Rename or archive"
          className={`${iconButton} size-8`}
        >
          <MoreHorizontal size={16} />
        </button>
      )}
      <button type="button" onClick={onClose} aria-label="Hide the side panel" className={`${iconButton} size-8`}>
        <X size={16} />
      </button>

      {details && (
        <dl className={`${menu} left-2 right-2 top-full mt-1 px-3 py-2`}>
          {session && workspace ? (
            <>
              <Detail label="Project">{workspace.name}</Detail>
              {session.branch ? (
                <>
                  <Detail label="Branch">{session.branch}</Detail>
                  <Detail label="Started from">{session.base ?? session.target}</Detail>
                  <Detail label="Merges into">{session.target}</Detail>
                </>
              ) : (
                <Detail label="Git">Not a repository. Changes are made in the folder itself.</Detail>
              )}
              <Detail label="Created">{when(session.createdAt)}</Detail>
              <Detail label="Folder">{session.worktree}</Detail>
              <Detail label="State">{gitSummary(session).text}</Detail>
              {session.skipped > 0 && (
                <Detail label="Note">
                  {session.skipped} uncommitted {session.skipped === 1 ? "change" : "changes"} in your own checkout
                  {session.skipped === 1 ? " is" : " are"} not in this session. A session starts from the last commit.
                </Detail>
              )}
            </>
          ) : (
            <Detail label="About">A design made from nothing, kept in this browser. It belongs to no project.</Detail>
          )}
        </dl>
      )}

      {branching && session?.branch && workspace && (
        <div className={`${menu} left-2 right-2 top-full mt-1 px-3 py-2`} role="group" aria-label="Branch">
          <dl>
            <Detail label="Branch">{session.branch}</Detail>
            <Detail label="Started from">{session.base ?? session.target}</Detail>
            <Detail label="Merges into">
              <span className="flex items-start gap-2">
                <span className="min-w-0 flex-1 break-words">{session.target}</span>
                <button
                  type="button"
                  onClick={() => {
                    setRetargeting(!retargeting);
                    setRetargetError(null);
                  }}
                  aria-expanded={retargeting}
                  className={`-my-0.5 h-6 shrink-0 rounded-md bg-black/5 px-2 font-medium text-neutral-900 hover:bg-black/10 dark:bg-white/10 dark:text-neutral-100 dark:hover:bg-white/15 ${focusRing}`}
                >
                  {retargeting ? "Cancel" : "Change"}
                </button>
              </span>
            </Detail>
            <Detail label="State">{gitSummary(session).text}</Detail>
          </dl>
          {retargeting && (
            <div className="mt-1.5 border-t border-black/5 pt-2 dark:border-white/10">
              <BranchPicker
                host={host}
                workspaceId={workspace.id}
                label="Branch to merge this session into"
                chosen={session.target}
                localOnly
                busy={moving}
                onPick={async (branch) => {
                  setMoving(true);
                  setRetargetError(null);
                  try {
                    await host.setTarget(session.id, branch);
                    setRetargeting(false);
                  } catch (failure) {
                    setRetargetError(failure instanceof Error ? failure.message : String(failure));
                  } finally {
                    setMoving(false);
                  }
                }}
              />
              {retargetError && (
                <p role="alert" className="px-1 pt-1.5 text-xs leading-5 text-red-600 dark:text-red-400">
                  {retargetError}
                </p>
              )}
            </div>
          )}
          <p className="mt-1.5 border-t border-black/5 pt-2 text-xs leading-5 text-neutral-500 dark:border-white/10 dark:text-neutral-400">
            A session keeps the branch it started from. To work from another one, start a new session with the plus beside the
            project and choose the branch there.
          </p>
        </div>
      )}

      {actions && session && (
        <div className={`${menu} right-10 top-full mt-1 w-40`} role="menu">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setActions(false);
              setRenaming(session.name);
            }}
            className={`${row} ${rowIdle}`}
          >
            Rename
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setActions(false);
              void host.archive(session.id, true);
              onSelect(null);
              onBack();
            }}
            className={`${row} ${rowIdle}`}
          >
            Archive
          </button>
        </div>
      )}
    </header>
  );
}

/** The scratch design's record: what was said, and every change it caused. */
function SessionLog({ log, timeline, onJump }: Pick<Props, "log" | "timeline" | "onJump">) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [log.length]);
  const viewedId = timeline.states[timeline.view]?.id;

  return (
    <div className="flex-1 space-y-2 overflow-y-auto p-3 text-sm">
      {log.length === 0 && (
        <p className="px-1 py-6 text-center text-neutral-500 dark:text-neutral-400">
          Nothing yet. What you say and every change it causes will appear here.
        </p>
      )}
      {log.map((entry) => {
        if (entry.kind === "user") {
          return (
            <p key={entry.id} className="ml-8 rounded-2xl rounded-br-md bg-neutral-900 dark:bg-white px-3 py-2 text-white dark:text-neutral-900">
              {entry.text}
            </p>
          );
        }
        if (entry.kind === "say") {
          return (
            <p key={entry.id} className="mr-8 rounded-2xl rounded-bl-md bg-black/5 dark:bg-white/10 px-3 py-2 text-neutral-900 dark:text-neutral-100">
              {entry.text}
            </p>
          );
        }
        if (entry.kind === "note") {
          return (
            <p key={entry.id} className="px-1 text-xs text-neutral-500 dark:text-neutral-400">
              {entry.text}
            </p>
          );
        }
        const index = timeline.states.findIndex((s) => s.id === entry.stateId);
        const active = entry.stateId === viewedId;
        return (
          <button
            key={entry.id}
            type="button"
            disabled={index < 0}
            onClick={() => onJump(index)}
            className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-[13px] ${focusRing} ${
              active
                ? "border-neutral-900 dark:border-white bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100"
                : "border-black/10 dark:border-white/15 text-neutral-600 dark:text-neutral-300 hover:border-black/25 dark:hover:border-white/30 hover:text-neutral-900 dark:hover:text-neutral-100"
            }`}
          >
            {entry.stateKind === "jump" ? (
              <CornerUpLeft size={13} className="shrink-0 text-neutral-400 dark:text-neutral-500" />
            ) : entry.stateKind === "repair" ? (
              <Wrench size={13} className="shrink-0 text-neutral-400 dark:text-neutral-500" />
            ) : (
              <span className="size-1.5 shrink-0 rounded-full bg-current" />
            )}
            <span className="min-w-0 flex-1">
              <span className="block truncate">{entry.label}</span>
              {/* What the page measured once the step was drawn: the step's name only says what it was meant to do. */}
              {entry.effect && (
                <span
                  className={`block line-clamp-3 text-xs ${
                    entry.effect.changed ? "text-neutral-500 dark:text-neutral-400" : "text-amber-700 dark:text-amber-400"
                  }`}
                >
                  {entry.effect.text}
                </span>
              )}
            </span>
            <span className="shrink-0 text-xs tabular-nums text-neutral-400 dark:text-neutral-500">{index + 1}</span>
          </button>
        );
      })}
      <div ref={end} />
    </div>
  );
}

/**
 * The side panel. One level up is the list of projects and the sessions in
 * each. One level down is a single session: its name, its branch, and its record.
 */
export function SidePanel({ open, onClose, host, current, onSelect, file, onLeaveFile, log, timeline, onJump, embedded = false }: Props) {
  const [level, setLevel] = useState<"list" | "session">("session");
  if (!open) return null;
  const workspace = current ? (host.state.workspaces.find((w) => w.id === current.workspaceId) ?? null) : null;

  if (embedded) {
    return (
      <aside
        aria-label="Session log"
        className="pablo-chrome absolute bottom-3 left-3 top-3 z-30 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-black/10 dark:border-white/15 bg-white/90 dark:bg-neutral-900/90 shadow-[0_8px_30px_rgba(0,0,0,0.12)] backdrop-blur-xl"
      >
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-black/5 dark:border-white/10 pl-4 pr-2">
          <h2 className="min-w-0 truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100" title={file ?? undefined}>
            {file ? file.slice(file.lastIndexOf("/") + 1) : (workspace?.name ?? "Pablo")}
          </h2>
          <button type="button" onClick={onClose} aria-label="Hide the side panel" className={`${iconButton} size-8`}>
            <X size={16} />
          </button>
        </header>
        <SessionLog log={log} timeline={timeline} onJump={onJump} />
      </aside>
    );
  }

  return (
    <aside
      aria-label={level === "list" ? "Sessions" : "Session"}
      className="pablo-chrome absolute bottom-3 left-3 top-3 z-30 flex w-[340px] max-w-[calc(100vw-2rem)] flex-col overflow-hidden rounded-2xl border border-black/10 dark:border-white/15 bg-white/90 dark:bg-neutral-900/90 shadow-[0_8px_30px_rgba(0,0,0,0.12)] backdrop-blur-xl"
    >
      {level === "list" ? (
        <>
          <header className="flex h-12 shrink-0 items-center justify-between border-b border-black/5 dark:border-white/10 pl-4 pr-2">
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">Sessions</h2>
            <button type="button" onClick={onClose} aria-label="Hide the side panel" className={`${iconButton} size-8`}>
              <X size={16} />
            </button>
          </header>
          <SessionList host={host} current={current} onSelect={onSelect} onOpen={() => setLevel("session")} />
        </>
      ) : (
        <>
          <SessionHeader
            session={current}
            workspace={workspace}
            host={host}
            onBack={() => setLevel("list")}
            onClose={onClose}
            onSelect={onSelect}
          />
          {current && file ? (
            <>
              {/* Dived into one component: this is its own record, a level below the session. */}
              <div className="flex shrink-0 items-center gap-1 border-b border-black/5 dark:border-white/10 py-1.5 pl-4 pr-2">
                <span className="min-w-0 flex-1 truncate text-xs text-neutral-500 dark:text-neutral-400" title={file}>
                  <span className="font-medium text-neutral-900 dark:text-neutral-100">{file.slice(file.lastIndexOf("/") + 1)}</span>
                  {file.includes("/") && ` in ${file.slice(0, file.lastIndexOf("/"))}`}
                </span>
                <button
                  type="button"
                  onClick={onLeaveFile}
                  title="Leave this component and go back to the whole project"
                  className={`h-7 shrink-0 rounded-md px-2 text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-black/5 dark:hover:bg-white/10 ${focusRing}`}
                >
                  Leave
                </button>
              </div>
              <SessionLog log={log} timeline={timeline} onJump={onJump} />
            </>
          ) : current ? (
            <div className="flex-1 space-y-3 overflow-y-auto p-4 text-sm leading-6 text-neutral-600 dark:text-neutral-300">
              <p>
                <span className="font-medium text-neutral-900 dark:text-neutral-100">{current.name}</span>
                {current.branch
                  ? ` is its own branch of ${workspace?.name ?? "the project"}, in its own copy of the code. Nothing here touches your checkout until you merge.`
                  : ` works in ${workspace?.name ?? "the folder"} directly, because the folder is not a git repository.`}
              </p>
              <p>
                To change something, select a component or create a new one. Pablo then works on that file: what you
                say or type changes it, and it updates as the project rebuilds.
              </p>
            </div>
          ) : (
            <SessionLog log={log} timeline={timeline} onJump={onJump} />
          )}
        </>
      )}
    </aside>
  );
}
