"use client";

// Runs the preview flow (see preview.ts) for the component that is picked:
// when the app is not drawing it, show a page that draws just it.

import { useCallback, useEffect, useRef, useState } from "react";
import type { Host } from "./host";
import { NO_PREVIEW, type PreviewDeps, type PreviewState, runPreview } from "./preview";
import { askForError, type PreviewRequest } from "./useTalkman";

/** How long the component must be missing from the app's screen before a preview takes over. */
const MISSING_MS = 800;
/** How long a page may take to open. A dev server builds a page the first time it is asked for. */
const OPEN_MS = 45_000;
/** How long a preview rewritten while showing may take to reload, when it reloads at all. */
const REWRITE_MS = 2_500;
/** Once the page is there, how long the component has to appear on it. */
const APPEAR_MS = 6_000;
/** How long to wait for the agent, which connects a few seconds after a component is picked. */
const AGENT_MS = 30_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

type Args = {
  host: Host;
  sessionId: string | null;
  file: string | null;
  /** The components the file defines, joined with commas, and its source as it is now. */
  names: string;
  code: string;
  /** The component is wanted on its own, not where the app uses it. */
  alone: boolean;
  /** Whether the page that is showing draws the component. Null until that page has said. */
  found: boolean | null;
  agentReady: boolean;
  write: (request: PreviewRequest) => Promise<string>;
  /** The window of the project's page. */
  page: () => Window | null | undefined;
};

export function usePreview(args: Args): PreviewState & { retry: () => void } {
  const { host, sessionId, file, alone, found } = args;
  const { previewInfo, savePreview } = host;
  // The flow outlives the render that started it, and reads what is current when it needs it.
  const latest = useRef(args);
  useEffect(() => {
    latest.current = args;
  });

  // Each stretch of looking at the component on its own starts afresh: the app
  // is tried first, so a component the app has since come to draw is shown live.
  const [period, setPeriod] = useState(0);
  const [wasAlone, setWasAlone] = useState(alone);
  if (wasAlone !== alone) {
    setWasAlone(alone);
    if (alone) setPeriod(period + 1);
  }
  const [entry, setEntry] = useState({ period: -1, preview: NO_PREVIEW });
  const preview = alone && entry.period === period ? entry.preview : NO_PREVIEW;

  const flow = useRef<{ cancelled: boolean } | null>(null);
  const wanted = !!sessionId && !!file && alone && found === false && preview.status === "idle";

  useEffect(() => {
    if (!wanted || !sessionId || !file) return;
    const timer = setTimeout(() => {
      const signal = { cancelled: false };
      flow.current = signal;
      const page = () => latest.current.page();

      /** Resolves true when the project's page announces itself, as it does each time it loads. */
      const loaded = (ms: number) =>
        new Promise<boolean>((resolve) => {
          const done = (ok: boolean) => {
            window.removeEventListener("message", onMessage);
            clearTimeout(timeout);
            resolve(ok);
          };
          const onMessage = (event: MessageEvent) => {
            if (event.source === page() && event.data?.type === "ready") done(true);
          };
          window.addEventListener("message", onMessage);
          const timeout = setTimeout(() => done(false), ms);
        });

      const deps: PreviewDeps = {
        describe: () => previewInfo(sessionId, file, latest.current.names.split(",").filter(Boolean)),
        source: () => ({ code: latest.current.code, names: latest.current.names.split(",").filter(Boolean) }),
        write: async (ask) => {
          for (const until = Date.now() + AGENT_MS; !latest.current.agentReady && Date.now() < until; ) {
            if (signal.cancelled) throw new Error("Cancelled.");
            await sleep(200);
          }
          return latest.current.write({ ...ask, path: file });
        },
        save: async (code) => {
          // Forget errors from an attempt that is being replaced.
          page()?.postMessage({ type: "mark" }, "*");
          await savePreview(sessionId, file, code);
        },
        inspect: async (opening) => {
          const arrived = await loaded(opening ? OPEN_MS : REWRITE_MS);
          if (opening && !arrived) return "The preview's page did not open.";
          for (const until = Date.now() + APPEAR_MS; Date.now() < until && !signal.cancelled; ) {
            const error = await askForError(page());
            if (error) return error;
            if (latest.current.found) return null;
            await sleep(300);
          }
          if (signal.cancelled) return null;
          return "The preview drew nothing: the component returned no elements. Give it example content with which it draws something.";
        },
      };
      void runPreview(deps, signal, (next) => setEntry({ period, preview: next }));
    }, MISSING_MS);
    return () => clearTimeout(timer);
  }, [wanted, sessionId, file, period, previewInfo, savePreview]);

  // A flow belongs to one stretch of looking at one component.
  useEffect(
    () => () => {
      if (flow.current) flow.current.cancelled = true;
    },
    [sessionId, file, alone, period],
  );

  const retry = useCallback(() => setPeriod((current) => current + 1), []);
  return { ...preview, retry };
}
