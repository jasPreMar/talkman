// Pablo inside another app. The other app (Tangent first) shows this page and
// tells it which address to open; Done and Escape hand the screen back to it.
//
// The other app gives the page `window.pabloHost`: `ready()` once the page can
// take an address, `done()` to go back, and `onOpen(cb)` for each address to
// open. Outside such an app there is none, and nothing here does anything.
import { useEffect, useRef, useState } from "react";

export type OpenMessage = { address: string; size?: { width: number; height: number } };
export type EmbedHost = { ready(): void; done(): void; onOpen(cb: (m: OpenMessage) => void): () => void };

/** The window event a host fires when it sets `pabloHost` after the page has loaded. */
export const HOST_EVENT = "pablo:host";

type Raw = { ready?: () => void; done?: () => void; onOpen?: (cb: (m: unknown) => void) => (() => void) | void };

const isSize = (size: unknown): size is { width: number; height: number } =>
  !!size &&
  typeof size === "object" &&
  Number.isFinite((size as { width?: unknown }).width) &&
  Number.isFinite((size as { height?: unknown }).height);

/** An address to open, and the size to show it at when the host says. Anything else is dropped. */
function asOpen(message: unknown): OpenMessage | null {
  if (!message || typeof message !== "object") return null;
  const { address, size } = message as { address?: unknown; size?: unknown };
  if (typeof address !== "string" || !address) return null;
  return isSize(size) ? { address, size: { width: size.width, height: size.height } } : { address };
}

/** The host's calls when the page runs inside one (window.pabloHost), else null. */
export function embedHost(w: Window | undefined = typeof window === "undefined" ? undefined : window): EmbedHost | null {
  const raw = (w as (Window & { pabloHost?: Raw }) | undefined)?.pabloHost;
  if (!raw || typeof raw.onOpen !== "function") return null;
  const onOpen = raw.onOpen;
  return {
    ready: () => raw.ready?.(),
    done: () => raw.done?.(),
    onOpen: (cb) => {
      const off = onOpen((message) => {
        const open = asOpen(message);
        if (open) cb(open);
      });
      return typeof off === "function" ? off : () => {};
    },
  };
}

/** embedHost(), read on mount and again on the window event "pablo:host" (a host that sets it late, or a test). */
export function useEmbedHost(): EmbedHost | null {
  const [host, setHost] = useState<EmbedHost | null>(null);
  useEffect(() => {
    const read = () => setHost(embedHost());
    read();
    window.addEventListener(HOST_EVENT, read);
    return () => window.removeEventListener(HOST_EVENT, read);
  }, []);
  return host;
}

// -- a change stopped by opening another screen ----------------------------------------------

const stopped = new Map<string, string>();

/** A change that was still running when another screen was opened, kept for that file until it is next opened. */
export function saveStopped(fileKey: string, words: string): void {
  if (words.trim()) stopped.set(fileKey, words);
}

/** What was stopped for this file, once: it is forgotten as it is taken. */
export function takeStopped(fileKey: string): string | null {
  const words = stopped.get(fileKey) ?? null;
  stopped.delete(fileKey);
  return words;
}

// -- opening on a screen with no file of its own ------------------------------------------

export type Owner = { name?: string; file?: string };

/**
 * The file to open for a screen: of the components that wrote it, outermost
 * first, the first one written in the project. A component counts by its file
 * when the framework says it, and otherwise by its name when exactly one of the
 * session's files defines it. One defined in several files cannot be told apart
 * and is passed over for the next one in, as are components from packages.
 * Changes to what the others draw are made in their own files from there.
 */
export function topFile(owners: Owner[], files: string[], root: string, defines: Record<string, string[]> = {}): string | null {
  const prefix = root.endsWith("/") ? root : `${root}/`;
  const known = new Set(files);
  for (const owner of owners) {
    if (owner.file) {
      const file = owner.file.replace(/^file:\/\//, "");
      const relative = file.startsWith(prefix) ? file.slice(prefix.length) : file;
      if (known.has(relative)) return relative;
    }
    const defined = owner.name ? (defines[owner.name] ?? []) : [];
    if (defined.length === 1) return defined[0];
  }
  return null;
}

let asked = 0;
/** Ask Pablo's layer on a project's page which components wrote it, outermost first. Null when it does not answer. */
function askForTop(page: Window | null | undefined): Promise<Owner[] | null> {
  if (!page) return Promise.resolve(null);
  const n = ++asked;
  return new Promise((resolve) => {
    const finish = (owners: Owner[] | null) => {
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      resolve(owners);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source === page && event.data?.type === "found-top" && event.data.n === n) {
        finish(Array.isArray(event.data.owners) ? event.data.owners : []);
      }
    };
    window.addEventListener("message", onMessage);
    const timer = setTimeout(() => finish(null), 400);
    page.postMessage({ type: "find-top", n }, "*");
  });
}

/** How long a page that has not drawn yet is waited for. */
const TOP_WAIT_MS = 8000;

/**
 * A screen opened with no file of its own: while `enabled`, the page is asked
 * which components wrote it, and `onAnswer` gets them once, outermost first.
 * The page's layer starts only once the page has settled, and the page may not
 * have drawn yet, so no answer, or an empty one, is asked again for a while;
 * after that the empty answer is passed on.
 */
export function useTopOfScreen(
  getWindow: () => Window | null | undefined,
  enabled: boolean,
  onAnswer: (owners: Owner[]) => void,
) {
  const latest = useRef(onAnswer);
  useEffect(() => {
    latest.current = onAnswer;
  });
  useEffect(() => {
    if (!enabled) return;
    let over = false;
    const started = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      const owners = await askForTop(getWindow());
      if (over) return;
      if (owners?.length || Date.now() - started > TOP_WAIT_MS) latest.current(owners ?? []);
      else timer = setTimeout(ask, 250);
    };
    timer = setTimeout(ask, 0);
    return () => {
      over = true;
      clearTimeout(timer);
    };
    // The window getter is stable for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
}
