"use client";

// The page's side of Pablo's local host: workspaces (project folders), their
// sessions (each a branch in its own worktree), and what can be done to them.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CoupledStep } from "./commit";
import type { Story } from "./stories";
import { back, dive, pick, readWhere, writeWhere, type Where } from "./trail";

export type Workspace = {
  id: string;
  name: string;
  path: string;
  /** The git repository the folder is in. Null when it is not in one. */
  repo: string | null;
  subdir: string;
};

/**
 * `changed` counts the files a commit would take. Changes to the data stories are shown with
 * are not among them: `files` names the ones that are, and `unprepared` the stories' files
 * whose part of a change to the design could not be got ready, and would be left out.
 */
export type GitStatus = { changed: number; ahead: number; behind: number; files?: string[]; unprepared?: string[] };

export type Preview = {
  /** "choose" when the project has several Storybooks and none is picked; "unsupported" when it has none. */
  status: "stopped" | "starting" | "ready" | "failed" | "choose" | "unsupported";
  step: string;
  url: string | null;
  error: string | null;
  log: string[];
  /** Which app of the project is running, as a folder inside it. Empty for the project's own folder. */
  app: string | null;
  /** The picked file the app was last asked to show. */
  file: string | null;
  /** The address of that file's page, when its path says: `route` can be opened, `pattern` has a part that changes. */
  route: string | null;
  pattern: string | null;
  /** The picked file is itself a page, or what wraps one, and not a part of a page. */
  whole: boolean;
  /** Set when the project is shown through its Storybook. */
  kind?: "storybook";
  /** The open story, the address of its own page, and the files it is made of. */
  story?: string | null;
  path?: string | null;
  files?: { story: string; component: string | null; name?: string } | null;
  /** The project's Storybooks, when which one is meant has to be said. Folders inside the project. */
  storybooks?: string[];
};

/** A branch a session can start from or merge into. One that only exists on a remote is named with it: `origin/feature`. */
export type Branch = { name: string; remote: boolean };
export type Branches = { current: string | null; branches: Branch[] };

export type Session = {
  id: string;
  workspaceId: string;
  name: string;
  createdAt: string;
  archived: boolean;
  /** Null when the workspace is not a git repository: the session then works in the folder itself. */
  branch: string | null;
  /** The branch it started from. Missing on sessions made before this was recorded. */
  base?: string | null;
  /** The branch its work merges back into. */
  target: string | null;
  worktree: string;
  /** Uncommitted changes in the designer's own checkout that the session did not start with. */
  skipped: number;
  git: GitStatus | null;
  preview: Preview;
  /** Whether the project has a Storybook: it is then shown a story at a time, and otherwise as its app. */
  storybook?: boolean;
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
    /** A new session. In a git repository it starts from `base`, or from what is checked out when none is given. */
    newSession: useCallback(
      (workspaceId: string, base?: string) => act<Session>("POST", `/workspaces/${workspaceId}/sessions`, base ? { base } : {}),
      [act],
    ),
    branches: useCallback((workspaceId: string) => call<Branches>("GET", `/workspaces/${workspaceId}/branches`), [call]),
    /** Change the branch a session's work merges into. */
    setTarget: useCallback((id: string, target: string) => act<Session>("PATCH", `/sessions/${id}`, { target }), [act]),
    rename: useCallback((id: string, name: string) => act<Session>("PATCH", `/sessions/${id}`, { name }), [act]),
    archive: useCallback((id: string, archived: boolean) => act<Session>("PATCH", `/sessions/${id}`, { archived }), [act]),
    /** Run the session's project: the app that owns `file`, when the project holds several. */
    start: useCallback(
      (id: string, file?: string | null) => act<Session>("POST", `/sessions/${id}/start`, file ? { file } : {}),
      [act],
    ),
    /** Show the session's project through its Storybook, and open a story of it. */
    storybook: useCallback(
      (id: string, story?: string | null, storybook?: string) =>
        act<Session>("POST", `/sessions/${id}/storybook`, { ...(story ? { story } : {}), ...(storybook !== undefined ? { storybook } : {}) }),
      [act],
    ),
    /** The stories of the session's Storybook, once it is running. */
    stories: useCallback((id: string) => call<{ stories: Story[]; error?: string }>("GET", `/sessions/${id}/stories`), [call]),
    /** Where a text on screen is written, among the open story's files. */
    find: useCallback(
      async (id: string, text: string) => {
        try {
          return (await call<{ found: { path: string; line: number }[] }>("GET", `/sessions/${id}/find?text=${encodeURIComponent(text)}`)).found;
        } catch {
          return [];
        }
      },
      [call],
    ),
    /** Which changes to mock data went with a change to the design, in one file's history: see lib/commit.ts. */
    coupled: useCallback(
      async (id: string, key: string, files: Record<string, CoupledStep[]>) => {
        try {
          await act<Session>("PUT", `/sessions/${id}/coupled`, { key, files });
        } catch {
          // A host from before this was kept: it commits everything, as it always did.
        }
      },
      [act],
    ),
    /** What is needed to write the version to commit of a story's file whose changes could not be merged. */
    unprepared: useCallback(
      async (id: string, path: string) => {
        try {
          return await call<{ original: string; steps: CoupledStep[]; standing: CoupledStep[] }>("GET", `/sessions/${id}/unprepared?path=${encodeURIComponent(path)}`);
        } catch {
          return null;
        }
      },
      [call],
    ),
    /** That version, written for the changes in `standing`. */
    prepared: useCallback(
      async (id: string, path: string, text: string, standing: CoupledStep[]) => {
        try {
          await act<Session>("POST", `/sessions/${id}/prepared`, { path, text, standing });
        } catch {
          // The file is left out of the commit, as it was going to be.
        }
      },
      [act],
    ),
    commit: useCallback((id: string, message: string) => act<Session>("POST", `/sessions/${id}/commit`, { message }), [act]),
    /** The files in a session that hold interface: components and pages. */
    files: useCallback(async (id: string) => (await call<{ files: string[] }>("GET", `/sessions/${id}/files`)).files, [call]),
    /** For each component's name, the files that define it. Empty from a host that cannot say. */
    defines: useCallback(
      async (id: string, names: string[]) => {
        try {
          const route = `/sessions/${id}/defines?names=${encodeURIComponent(names.join(","))}`;
          return (await call<{ defines: Record<string, string[]> }>("GET", route)).defines ?? {};
        } catch {
          // A host started before it learned this answers "Not found": go by file names alone.
          return {};
        }
      },
      [call],
    ),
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
    /** What is wrong with this text as code, were it written to the file. Null when nothing is, or the host cannot say. */
    check: useCallback(
      async (id: string, path: string, content: string) => {
        try {
          return (await call<{ problem: string | null }>("POST", `/sessions/${id}/check`, { path, content })).problem ?? null;
        } catch {
          // A host started before it learned this: the change is written and judged by the page, as before.
          return null;
        }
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
  const where = useMemo(() => readWhere(search), [search]);
  const go = useCallback((next: Where) => {
    const url = new URL(window.location.href);
    writeWhere(url, next);
    window.history.pushState(null, "", url);
    window.dispatchEvent(new Event(CHANGED));
  }, []);
  // Read afresh when acting: the address may have moved on since this was drawn.
  const now = () => readWhere(window.location.search);
  return {
    sessionId: where.session,
    file: where.file,
    story: where.story ?? null,
    /** Open a story: the file to change is its component, or the story's own file when it has no one component. */
    setStory: useCallback(
      (story: Story | null) =>
        go(story ? { session: now().session, file: story.component ?? story.file, trail: [], story: story.id } : pick(now(), null)),
      [go],
    ),
    /** The component this one was opened from, when it was reached from another and not picked from the list. */
    cameFrom: where.trail.length ? where.trail[where.trail.length - 1] : null,
    setSession: useCallback((id: string | null) => go({ session: id, file: null, trail: [] }), [go]),
    /** Pick a component from the list, or leave the one open. */
    setFile: useCallback((file: string | null) => go(pick(now(), file)), [go]),
    /** Open a component from the one being worked on, keeping the way back. */
    openFrom: useCallback((file: string) => go(dive(now(), file)), [go]),
    /** Back to the component this one was opened from. */
    goBack: useCallback(() => go(back(now())), [go]),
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
