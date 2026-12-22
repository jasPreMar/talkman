// What the page script and the extension's scripts put on the window, or find there, for one another.
// Plain JavaScript cannot say this of the window, so it is said here, for the check alone.

/** What the page script gives whatever else is on the page, as `window.__talkman` (overlay.js). */
interface Talkman {
  /** How things stand in pi, or null while pi is not there. */
  state: import("../pi-mode/said.ts").State | null;
  follow(fn: (state: import("../pi-mode/said.ts").State | null) => void): () => void;
  sourceOf(element: Element): Promise<{ filePath: string; lineNumber: number } | null>;
  on(name: string, fn: (event: MessageEvent) => void): () => void;
  post(path: string, body: unknown): Promise<unknown>;
  extra: ((element: Element) => Record<string, unknown>) | null;
  say: import("../pi-mode/said.ts").Say;
  before: (() => Promise<unknown>) | null;
  /** What the extension adds for a site's dials (browser/dials.js). */
  putDials?: (given: unknown) => void;
}

/** The extension's fetch, from browser/bridge.js, which is put before the scripts that use it. */
declare function bridgeFetch(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; text(): Promise<string>; json(): Promise<unknown> }>;
/** DialKit's script-tag build, the extension's own script before the others: what browser/dials.js uses of it. */
declare const DialKit: {
  DialStore: DialStore & {
    registerPanel(panel: string, name: string, config: unknown): void;
    updatePanel(panel: string, name: string, config: unknown): void;
    unregisterPanel(panel: string): void;
  };
  createDialRoot(options: { position: string; defaultOpen: boolean; target: Element }): unknown;
} | undefined;
/** Of the browser's extension calls, those the extension's page scripts make. */
declare const chrome: {
  runtime: {
    id: string;
    onMessage: { addListener(listener: (message: { talkman?: unknown } | undefined, sender: { id?: string }) => void): void };
  };
};
interface Window {
  /** The page script's own, for whatever else is on the page (see overlay.js). */
  __talkman?: Talkman;
  /** Where the page asks which pi is its own, when something other than the tag brought the script in. */
  __talkmanDoor?: string;
  /** That address is the one everything of Talkman's is reached at, path and all: the app and pi are on another machine. */
  __talkmanOneAddress?: boolean;
  /** The script was brought in for websites, by the extension. */
  __talkmanSite?: boolean;
  /** Which tab of the browser this page is in, as the extension names it. */
  __talkmanTab?: string | null;
  /** The library that turns a place in built code back into a line of a file (vendor/bippy.js). */
  __talkmanSource?: { getSource(fiber: unknown): Promise<{ fileName?: string; lineNumber?: number } | null>; normalizeFileName(name: string): string };
  /** DialKit's store, and Talkman's one panel, as the app's mount or the extension gives them. */
  __talkmanDials?: DialStore;
  __talkmanPanel?: DialPanel;
}

/** Of DialKit's store, the calls the page script makes (DialKit 3, tried on the real one in spikes/dials). Values are by path. */
interface DialStore {
  /** A list of panels or of ids, a Map by id, or an object keyed by id: DialKit has given each. */
  getPanels(): Iterable<string | { id?: unknown }> | Map<string, unknown> | Record<string, unknown> | null;
  getValues(panel: string): Record<string, unknown>;
  getDefaults(panel: string): Record<string, unknown>;
  updateValues(panel: string, values: Record<string, unknown>): void;
  resetValues(panel: string): void;
  subscribeGlobal(listener: () => void): () => void;
  subscribe(panel: string, listener: () => void): () => void;
  getPresets(panel: string): { id: string; name: string }[] | undefined;
  getActivePresetId(panel: string): string | null;
  getBaseName(panel: string): string | undefined;
  savePreset(panel: string, name: string): string;
  clearActivePreset(panel: string): void;
  loadPreset(panel: string, preset: string): void;
  deletePreset(panel: string, preset: string): void;
  renamePreset(panel: string, preset: string, name: string): void;
  keepEdits(panel: string): void;
}

/** Talkman's one panel in DialKit, as the mount gives it (pi-mode/dials/setup.ts). */
interface DialPanel {
  id: string;
  /** The path of the row kept for the reset arrow. */
  hidden: string;
  shown(): boolean;
  show(on: boolean): void;
  folders(): { id: string; key: string }[];
}
