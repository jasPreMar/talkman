import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// Talkman's local host manages folders, git and dev servers on this machine. It
// only answers requests that carry its secret, which it keeps in a file. This
// hands that secret to Talkman's own page, and to nothing else.
export async function POST(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") {
    return Response.json({ error: "Not allowed." }, { status: 403 });
  }
  const home = process.env.TALKMAN_HOME ?? path.join(os.homedir(), ".talkman");
  try {
    const token = (await readFile(path.join(home, "token"), "utf8")).trim();
    return Response.json({ url: `http://127.0.0.1:${process.env.TALKMAN_HOST_PORT ?? 3210}`, token });
  } catch {
    return Response.json({ error: "Talkman's local host has not been started." }, { status: 503 });
  }
}
