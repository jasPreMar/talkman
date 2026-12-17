// The browser is the session's durable store: the agent is rebuilt from this on connect.
import { del, get, set } from "idb-keyval";
import type { DesignState } from "./timeline";

/** The scratch design's history. A file in a session has its own, under its own key. */
export const SCRATCH_KEY = "talkman.session";

export type SavedSession = { states: DesignState[]; view: number };

export async function loadSession(key: string = SCRATCH_KEY): Promise<SavedSession | null> {
  try {
    const saved = await get<SavedSession>(key);
    return saved && Array.isArray(saved.states) ? saved : null;
  } catch {
    return null;
  }
}

export async function saveSession(session: SavedSession, key: string = SCRATCH_KEY): Promise<void> {
  try {
    await set(key, session);
  } catch {
    // Storage can be unavailable (private windows). The session still works in memory.
  }
}

export async function clearSession(key: string = SCRATCH_KEY): Promise<void> {
  try {
    await del(key);
  } catch {
    /* nothing to clear */
  }
}
