// A preview of one component: a page of its own in the project.
//
// Talkman pulls a picked component out of the running app when the app is
// drawing it. When it is not, Talkman shows a small page that draws just that
// component with example content. The host knows where such a page goes in
// this kind of project, the agent writes it, and the project's own dev server
// serves it. This is the order things happen in, with nothing about React or
// the network in it: see usePreview.ts for those.

import type { PreviewInfo } from "./host";

/** How many times a preview is written before giving up: once, then again for each one that breaks. */
export const MAX_ATTEMPTS = 3;

export type PreviewState = {
  /** The preview's address inside the project, while it is the page to show. Null while the app itself shows. */
  path: string | null;
  /**
   * `opening`: one exists and is loading. `making`: one is being written or checked.
   * `ready`: it is showing. `failed` and `unsupported`: there will be none, and `detail` says why.
   */
  status: "idle" | "opening" | "making" | "ready" | "failed" | "unsupported";
  detail: string;
};

export const NO_PREVIEW: PreviewState = { path: null, status: "idle", detail: "" };

/** What the agent needs in order to write a preview. */
export type PreviewAsk = {
  importPath: string;
  rules: string;
  uses: { file: string; text: string }[];
  /** The component's source as it is now, and the components it defines. */
  code: string;
  names: string[];
  /** The last attempt and what went wrong with it. Empty the first time. */
  previous: string;
  error: string;
};

export type PreviewDeps = {
  /** Ask the host about this file's preview. */
  describe: () => Promise<PreviewInfo>;
  source: () => { code: string; names: string[] };
  /** Have the agent write the preview's file. */
  write: (ask: PreviewAsk) => Promise<string>;
  save: (code: string) => Promise<void>;
  /**
   * Look at the preview once it is on screen. Resolves with what is wrong with
   * it, or null when the component is there. `opening` is true when the page is
   * being opened, false when it was rewritten while already showing.
   */
  inspect: (opening: boolean) => Promise<string | null>;
};

/**
 * Get a working preview on screen: open the one that exists, or have one
 * written. One that breaks is written again with what went wrong.
 */
export async function runPreview(
  deps: PreviewDeps,
  signal: { cancelled: boolean },
  set: (state: PreviewState) => void,
): Promise<void> {
  const tell = (state: PreviewState) => {
    if (!signal.cancelled) set(state);
  };
  try {
    const info = await deps.describe();
    if (signal.cancelled) return;
    if (!info.supported) return tell({ path: null, status: "unsupported", detail: info.reason });

    const ready: PreviewState = { path: info.url, status: "ready", detail: "" };
    let showing = false;
    let previous = "";
    let error = "";

    if (info.exists) {
      tell({ path: info.url, status: "opening", detail: "" });
      showing = true;
      error = (await deps.inspect(true)) ?? "";
      if (signal.cancelled) return;
      if (!error) return tell(ready);
    }

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      tell({ path: showing ? info.url : null, status: "making", detail: "" });
      const code = await deps.write({
        importPath: info.importPath,
        rules: info.rules,
        uses: info.uses,
        ...deps.source(),
        previous,
        error,
      });
      if (signal.cancelled) return;
      await deps.save(code);
      if (signal.cancelled) return;
      tell({ path: info.url, status: "making", detail: "" });
      error = (await deps.inspect(!showing)) ?? "";
      showing = true;
      if (signal.cancelled) return;
      if (!error) return tell(ready);
      previous = code;
    }
    tell({ path: null, status: "failed", detail: error });
  } catch (failure) {
    tell({ path: null, status: "failed", detail: failure instanceof Error ? failure.message : String(failure) });
  }
}
