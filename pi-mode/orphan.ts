// A child pi must never go on after the pi that started it is gone: no one is there to check what it writes.
// Both side agents (dials/agent.ts and memory/agent.ts) end themselves with this.
import { rmSync } from "node:fs";

/**
 * Watches the parent from inside the child. When it is gone (killed outright, so it could not end this one),
 * `scratch` is removed and this process ends at once, without pi's usual orderly end, which would let the run
 * finish. Gives the check, to be made also before anything is written.
 */
export function endWithParent(parent?: number, scratch?: string): () => void {
  const first = process.ppid;
  const orphaned = () => {
    if (process.ppid !== first) return true;
    if (!parent) return false;
    try {
      process.kill(parent, 0);
      return false;
    } catch {
      return true;
    }
  };
  const check = () => {
    if (!orphaned()) return;
    if (scratch) rmSync(scratch, { recursive: true, force: true });
    process.kill(process.pid, "SIGKILL");
  };
  setInterval(check, 100).unref();
  return check;
}
