// The browser is the session's durable store: the agent is rebuilt from this on connect.
import { del, get, set } from "idb-keyval";
import type { DesignState } from "./timeline";

const KEY = "pablo.session";

export type SavedSession = { states: DesignState[]; view: number };

export async function loadSession(): Promise<SavedSession | null> {
  try {
    const saved = await get<SavedSession>(KEY);
    return saved && Array.isArray(saved.states) ? saved : null;
  } catch {
    return null;
  }
}

export async function saveSession(session: SavedSession): Promise<void> {
  try {
    await set(KEY, session);
  } catch {
    // Storage can be unavailable (private windows). The session still works in memory.
  }
}

export async function clearSession(): Promise<void> {
  try {
    await del(KEY);
  } catch {
    /* nothing to clear */
  }
}
