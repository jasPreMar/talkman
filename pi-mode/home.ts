// Where Talkman keeps what is its own on this machine, outside any repository.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * Talkman's folder: `~/.talkman`. Talkman was called Pablo once and kept the same things in `~/.pablo`, so on a
 * machine that has that folder and not the new one, the old one is used: settings, and the model that hears, are
 * found where they were left.
 */
export function talkmanHome(home: string = homedir()): string {
  const now = join(home, ".talkman");
  const before = join(home, ".pablo");
  return existsSync(now) || !existsSync(before) ? now : before;
}
