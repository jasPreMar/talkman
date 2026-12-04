// Which folder a dev server runs from, found from the port it listens on.
//
// A page shown somewhere else (another app's preview of `localhost:5173`, say)
// says only its address. The process listening on that port was started in
// the app's own folder, and that is the folder Pablo works in.
import { run } from "./git.mjs";

/**
 * The real path of the working folder of the process listening on `port` on
 * this machine, or null when nothing listens there or it cannot be read.
 */
export async function folderListeningOn(port) {
  if (!Number.isInteger(port) || port <= 0) return null;
  try {
    const pids = (await run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"])).split("\n").filter(Boolean);
    for (const pid of pids) {
      const fields = await run("lsof", ["-a", "-p", pid, "-d", "cwd", "-Fn"]);
      const folder = fields.split("\n").find((line) => line.startsWith("n"))?.slice(1);
      if (folder) return folder;
    }
  } catch {
    // lsof exits with an error when nothing matches.
  }
  return null;
}
