"use client";
// Talkman's: draws DialKit's panel, hands DialKit's store to the page, and gives the dials Talkman adds their
// useDialKit. Each call is a folder in one DialKit panel, "Talkman", which the page shows while the dials are
// on. Talkman writes this file, and writes it again when it changes.
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { DialRoot } from "dialkit";
import type { DialConfig, ResolvedValues } from "dialkit";
import { DialStore, resolveDialValues } from "dialkit/store";
import "dialkit/styles.css";

const PANEL = "talkman";
const NAME = "Talkman";
/** A row the page keeps at 1 while a reset could take something back, so DialKit's reset arrow is live. Never shown. */
const HIDDEN = "talkmanChanges";
/** Hides that row: the class and the label are DialKit's own. */
const RULE = '.dialkit-lock-row:has([role="slider"][aria-label="Talkman Changes"]) { display: none; }';

/** Each call there is, by its id: its folder's key, its title, its config, and how many are mounted. */
const calls = new Map<string, { key: string; title: string; config: DialConfig; mounted: number }>();
let shown = false;
/** The page asked for the panel to go while folders were left: it goes with the last of them. */
let leaving = false;

function configOf(): DialConfig {
  const config: DialConfig = { [HIDDEN]: [0, 0, 1, 1] };
  for (const call of calls.values()) config[call.key] = call.config;
  return config;
}

function push() {
  if (shown) DialStore.updatePanel(PANEL, NAME, configOf());
}

/** A folder's key: DialKit's title for it is the title asked. Another call's key is not taken. */
function keyFor(id: string, title: string): string {
  const base = title.replace(/\./g, "").replace(/\s+(?=[A-Z])/g, "").trim() || "Dials";
  const taken = (key: string) => key === HIDDEN || [...calls].some(([other, call]) => other !== id && call.key === key);
  let key = base;
  for (let n = 2; taken(key); n += 1) key = `${base} ${n}`;
  return key;
}

function place(id: string, title: string, config: DialConfig) {
  const call = calls.get(id);
  if (call && call.title === title && JSON.stringify(call.config) === JSON.stringify(config)) return;
  const key = call && call.title === title ? call.key : keyFor(id, title);
  calls.set(id, { key, title, config, mounted: call ? call.mounted : 0 });
  push();
}

function release(id: string) {
  const call = calls.get(id);
  if (!call) return;
  call.mounted -= 1;
  queueMicrotask(() => {
    if (calls.get(id) !== call || call.mounted > 0) return;
    calls.delete(id);
    if (leaving && !calls.size) talkmanPanel.show(false);
    else push();
  });
}

/** What the page is given: the panel, shown or not, and the folders in it by their calls' ids. */
const talkmanPanel = {
  id: PANEL,
  hidden: HIDDEN,
  /** The panel goes once no folder is left, so the dials do not fall back to their first values before the code is baked. */
  show(on: boolean) {
    leaving = !on && calls.size > 0;
    if (on === shown || leaving) return;
    shown = on;
    if (on) DialStore.registerPanel(PANEL, NAME, configOf());
    else DialStore.unregisterPanel(PANEL);
  },
  shown: () => shown,
  folders: () => [...calls].map(([id, call]) => ({ id, key: call.key, title: call.title })),
};

const follow = (listener: () => void) => DialStore.subscribe(PANEL, listener);
const read = () => DialStore.getValues(PANEL);

/** DialKit's useDialKit, for the dials Talkman adds: the call is a folder of the Talkman panel. */
export function useDialKit<T extends DialConfig>(title: string, config: T, options: { id: string }): ResolvedValues<T> {
  const id = options.id;
  const call = calls.get(id);
  const key = call && call.title === title ? call.key : keyFor(id, title);
  const flat = useSyncExternalStore(follow, read, read);
  const text = JSON.stringify(config);
  useEffect(() => {
    place(id, title, config);
    calls.get(id)!.mounted += 1;
    return () => release(id);
    // Once for each id: what changes is placed below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  useEffect(() => place(id, title, config));
  return useMemo(() => {
    const own: Record<string, any> = {};
    for (const [path, value] of Object.entries(flat)) if (path.startsWith(`${key}.`)) own[path.slice(key.length + 1)] = value;
    return resolveDialValues(config, own);
    // The config is read by its text: a new object each render is the same config.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flat, key, text]);
}

export default function TalkmanDials() {
  useEffect(() => {
    Reflect.set(window, "__talkmanDials", DialStore);
    Reflect.set(window, "__talkmanPanel", talkmanPanel);
  }, []);
  return (
    <>
      <style>{RULE}</style>
      <DialRoot />
    </>
  );
}
