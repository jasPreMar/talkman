"use client";

import { useEffect, useRef, useState } from "react";
import type { Host } from "@/lib/host";

type Props = {
  host: Host;
  sessionId: string;
  onClose: () => void;
  /** Called with the new file's path once it exists. */
  onCreated: (file: string) => void;
};

const focusRing =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neutral-900 dark:focus-visible:outline-white";

/**
 * Asks for a name and makes a new component with it: a blank file where the
 * project keeps its components. What goes in it is then spoken or typed.
 */
export function NewComponentDialog({ host, sessionId, onClose, onCreated }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { createComponent } = host;

  useEffect(() => {
    // Opened as a modal, the dialog keeps the focus inside it and closes on Escape.
    const element = dialog.current;
    if (element && !element.open) element.showModal();
  }, []);

  const create = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      onCreated(await createComponent(sessionId, name));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      onClick={(event) => {
        // A click on the backdrop lands on the dialog element itself.
        if (event.target === dialog.current) dialog.current?.close();
      }}
      aria-labelledby="new-component-title"
      className="m-auto w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-black/10 bg-white p-0 text-neutral-900 shadow-xl backdrop:bg-black/40 dark:border-white/15 dark:bg-neutral-900 dark:text-neutral-100"
    >
      <form
        className="p-4"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <h2 id="new-component-title" className="text-sm font-medium">
          Create new component
        </h2>
        <label htmlFor="new-component-name" className="mt-3 block text-xs text-neutral-600 dark:text-neutral-300">
          Name
        </label>
        <input
          id="new-component-name"
          autoFocus
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Price card"
          autoComplete="off"
          aria-describedby={error ? "new-component-error" : undefined}
          aria-invalid={error ? true : undefined}
          className="mt-1 h-9 w-full rounded-md bg-black/5 px-2.5 text-sm outline-none placeholder:text-neutral-500 focus:ring-2 focus:ring-neutral-900 dark:bg-white/10 dark:focus:ring-white"
        />
        {error && (
          <p id="new-component-error" role="alert" className="mt-2 text-xs leading-5 text-red-600 dark:text-red-400">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={() => dialog.current?.close()}
            className={`h-9 rounded-lg px-3 text-sm text-neutral-700 hover:bg-black/5 dark:text-neutral-200 dark:hover:bg-white/10 ${focusRing}`}
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!name.trim() || busy}
            className={`h-9 rounded-lg bg-neutral-900 px-3 text-sm font-medium text-white hover:bg-neutral-800 disabled:opacity-50 dark:bg-white dark:text-neutral-900 dark:hover:bg-neutral-200 ${focusRing}`}
          >
            {busy ? "Creating…" : "Create"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
