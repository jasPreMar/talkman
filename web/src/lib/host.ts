"use client";

// The page's side of Pablo's local host: workspaces (project folders), their
// sessions (each a branch in its own worktree), and what can be done to them.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

export type Workspace = {
  id: string;
  name: string;
  path: string;
  /** The git repository the folder is in. Null when it is not in one. */
  repo: string | null;
  subdir: string;
};

export type GitStatus = { changed: number; ahead: number; behind: number };

export type Preview = {
  status: "stopped" | "starting" | "ready" | "failed";
  step: string;
  url: string | null;
  error: string | null;
  log: string[];
};

export type Session = {
  id: string;
  workspaceId: string;
  name: string;
  createdAt: string;
  archived: boolean;
  /** Null when the workspace is not a git repository: the session then works in the folder itself. */
  branch: string | null;
  target: string | null;
  worktree: string;
  /** Uncommitted changes in the designer's own checkout that the session did not start with. */
  skipped: number;
  git: GitStatus | null;
  preview: Preview;
};

export type HostState = { workspaces: Workspace[]; sessions: Session[] };

/** What the host knows about one file's preview: a page of the project that draws just that component. */
export type PreviewInfo =
  | { supported: false; reason: string }
  | {
      supported: true;
      kind: string;
      /** Where the preview's file is in the session, and the address the project serves it at. */
      file: string;
      url: string;
      exists: boolean;
      /** What the agent needs to write it: the framework's rules, the import, and where the app uses the component. */
      rules: string;
      importPath: string;
      uses: { file: string; text: string }[];
    };

const EMPTY: HostState = { workspaces: [], sessions: [] };
const POLL_MS = 2000;

export function useHost() {
  const [state, setState] = useState<HostState>(EMPTY);
  /** Null until the first answer. False when the host is not running. */
  const [available, setAvailable] = useState<boolean | null>(null);
  const connection = useRef<{ url: string; token: string } | null>(null);
  const last = useRef("");

  const call = useCallback(async <T,>(method: string, route: string, body?: unknown): Promise<T> => {
    if (!connection.current) {
      const response = await fetch("/api/host", { method: "POST" });
      if (!response.ok) throw new Error((await response.json()).error ?? "The local host is not running.");
      connection.current = await response.json();
    }
    const { url, token } = connection.current!;
    const response = await fetch(url + route, {
      method,
      headers: { "x-pablo-token": token, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.error ?? "The local host could not do that.");
    return result as T;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await call<HostState>("GET", "/state");
      const text = JSON.stringify(next);
      // Asked every couple of seconds: only a real change should redraw anything.
      if (text !== last.current) {
        last.current = text;
        setState(next);
      }
      setAvailable(true);
    } catch {
      // Not running, or restarted with a new secret: ask again from scratch next time.
      connection.current = null;
      setAvailable(false);
    }
  }, [call]);

  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    tick();
    const timer = setInterval(tick, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  /** Do something, then show its result straight away. */
  const act = useCallback(
    async <T,>(method: string, route: string, body?: unknown) => {
      const result = await call<T>(method, route, body);
      await refresh();
      return result;
    },
    [call, refresh],
  );

  return {
    state,
    available,
    /** Opens the system's folder dialog. Resolves with the workspace, or null when cancelled. */
    openFolder: useCallback(() => act<Workspace | null>("POST", "/workspaces/pick"), [act]),
    addFolder: useCallback((path: string) => act<Workspace>("POST", "/workspaces", { path }), [act]),
    newSession: useCallback((workspaceId: string) => act<Session>("POST", `/workspaces/${workspaceId}/sessions`), [act]),
    rename: useCallback((id: string, name: string) => act<Session>("PATCH", `/sessions/${id}`, { name }), [act]),
    archive: useCallback((id: string, archived: boolean) => act<Session>("PATCH", `/sessions/${id}`, { archived }), [act]),
    start: useCallback((id: string) => act<Session>("POST", `/sessions/${id}/start`), [act]),
    commit: useCallback((id: string, message: string) => act<Session>("POST", `/sessions/${id}/commit`, { message }), [act]),
    /** The files in a session that hold interface: components and pages. */
    files: useCallback(async (id: string) => (await call<{ files: string[] }>("GET", `/sessions/${id}/files`)).files, [call]),
    readFile: useCallback(
      async (id: string, path: string) =>
        (await call<{ content: string }>("GET", `/sessions/${id}/file?path=${encodeURIComponent(path)}`)).content,
      [call],
    ),
    writeFile: useCallback(
      async (id: string, path: string, content: string) => {
        await call("PUT", `/sessions/${id}/file`, { path, content });
      },
      [call],
    ),
    merge: useCallback((id: string) => act<Session>("POST", `/sessions/${id}/merge`), [act]),
    /** Make a new, blank component with this name. Resolves with its file's path in the session. */
    createComponent: useCallback(
      async (id: string, name: string) => (await call<{ path: string }>("POST", `/sessions/${id}/components`, { name })).path,
      [call],
    ),
    previewInfo: useCallback(
      (id: string, path: string, names: string[]) =>
        call<PreviewInfo>(
          "GET",
          `/sessions/${id}/preview?path=${encodeURIComponent(path)}&names=${encodeURIComponent(names.join(","))}`,
        ),
      [call],
    ),
    savePreview: useCallback(
      async (id: string, path: string, code: string) => {
        await call("PUT", `/sessions/${id}/preview`, { path, code });
      },
      [call],
    ),
  };
}

export type Host = ReturnType<typeof useHost>;

// -- which session this tab is in --------------------------------------------------------
// Kept in the address, so each tab has its own and a reload keeps it.

const CHANGED = "pablo:session";
const watch = (onChange: () => void) => {
  window.addEventListener("popstate", onChange);
  window.addEventListener(CHANGED, onChange);
  return () => {
    window.removeEventListener("popstate", onChange);
    window.removeEventListener(CHANGED, onChange);
  };
};
const read = () => window.location.search;

/**
 * Where this tab is: which session, and which of its files is being worked on.
 * No session is the scratch design, which belongs to no project. A session with
 * no file shows the project running, with nothing picked to change yet.
 */
export function useWhere() {
  const search = useSyncExternalStore(watch, read, () => "");
  const params = new URLSearchParams(search);
  const go = useCallback((session: string | null, file: string | null) => {
    const url = new URL(window.location.href);
    if (session) url.searchParams.set("s", session);
    else url.searchParams.delete("s");
    if (session && file) url.searchParams.set("f", file);
    else url.searchParams.delete("f");
    window.history.pushState(null, "", url);
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  const sessionId = params.get("s");
  return {
    sessionId,
    file: sessionId ? params.get("f") : null,
    setSession: useCallback((id: string | null) => go(id, null), [go]),
    setFile: useCallback(
      (file: string | null) => go(new URLSearchParams(window.location.search).get("s"), file),
      [go],
    ),
  };
}

/** What a session's git state means, in words. */
export function gitSummary(session: Session): { tone: "changed" | "ahead" | "clean" | "none"; text: string } {
  if (!session.branch || !session.git) return { tone: "none", text: "Not a git repository: changes are made in the folder itself" };
  const { changed, ahead } = session.git;
  const files = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;
  const commits = (n: number) => `${n} ${n === 1 ? "commit" : "commits"}`;
  if (changed > 0) return { tone: "changed", text: `${files(changed)} changed, not committed` };
  if (ahead > 0) return { tone: "ahead", text: `${commits(ahead)} not yet merged into ${session.target}` };
  return { tone: "clean", text: `Nothing to commit or merge into ${session.target}` };
}
