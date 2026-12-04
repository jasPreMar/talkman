// Pablo inside another app. The other app (Tangent first) shows this page and
// tells it which address to open; Done and Escape hand the screen back to it.
//
// The other app gives the page `window.pabloHost`: `ready()` once the page can
// take an address, `done()` to go back, and `onOpen(cb)` for each address to
// open. Outside such an app there is none, and nothing here does anything.
import { useEffect, useRef, useState } from "react";
import { FrameBridge } from "./frame";
import type { PointTarget } from "./protocol";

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

// -- the first pick, on a screen with no file open yet -------------------------------------

/**
 * The file that draws a picked element: the nearest owner whose file is one of
 * the session's files, relative to the session. An owner known only by name
 * (React says only names) counts when exactly one of the session's files
 * defines it; one defined in several files cannot be told apart, so the answer
 * is null rather than a guess further out. Owners defined nowhere in the
 * project, such as a library's components, are passed over.
 */
export function fileFromOwners(
  owners: { name?: string; file?: string }[],
  files: string[],
  root: string,
  defines: Record<string, string[]> = {},
): string | null {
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
    if (defined.length > 1) return null;
  }
  return null;
}

/**
 * Picking on a project's page while no file is open. The page's own Pablo layer
 * does the pointing; this only listens for the element picked. It runs only
 * while `enabled`, and each pick is passed to `onPick`. The page fills the
 * window then, so the pointer moving over it is passed on too (`onMoved`):
 * Pablo's controls, faded while the pointer rests, come back when it moves.
 */
export function usePickWithoutFile(
  getWindow: () => Window | null | undefined,
  enabled: boolean,
  onPick: (pin: PointTarget) => void,
  onMoved: () => void = () => {},
) {
  const latest = useRef({ onPick, onMoved });
  useEffect(() => {
    latest.current = { onPick, onMoved };
  });
  useEffect(() => {
    if (!enabled) return;
    const frame = new FrameBridge(getWindow);
    frame.setPointing({ picking: true, sticky: true });
    let last = "";
    frame.onPoint = (_hover, pin) => {
      const key = JSON.stringify(pin);
      if (!pin || key === last) return;
      last = key;
      latest.current.onPick(pin);
    };
    frame.onCursor = (at) => {
      if (at) latest.current.onMoved();
    };
    return () => {
      frame.setPointing({ picking: false });
      frame.dispose();
    };
    // The window getter is stable for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);
}
