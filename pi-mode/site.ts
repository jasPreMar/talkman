// Talkman on any website: where what is changed on a site is kept.
//
// On a site the designer does not have the code of, there is no source to change. So each site, by its host,
// has a folder of its own in one folder for all sites, and in it two files that stand in for the source: a
// stylesheet that is put over every page of the site (tweaks.css), and a list of changes to what is on its
// pages, each found by a selector (changes.json). A third, the site's dials (dials.json, see site/dials.ts),
// is written by Talkman alone. The model edits the first two as it edits any code, so undoing, the
// line that says what changed, and the rules all work as they do for an app. A page in the browser puts them
// on, and puts them on again when it is loaded anew.
//
// Beside them is a picture of the page as the browser now draws it (page.html), written only by Talkman, for
// the model to find what to change in.
//
// This file knows nothing of pi, of the channel, or of a page.
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, watch, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { talkmanHome } from "./home.ts";
import { DIALS, type Group, readDials } from "./site/dials.ts";

/**
 * A site's tweaks, as a page is sent them: its stylesheet, its changes, and its dials (see site/dials.ts), and
 * why its changes or its dials could not be read, when they could not.
 */
export type Tweaks = { host: string; css: string; changes: unknown[]; dials: Group[]; bad?: string; dialsBad?: string };

export const CSS = "tweaks.css";
export const CHANGES = "changes.json";
export const PICTURE = "page.html";
export { DIALS };
/** The notes the model is given in the sites' folder. */
export const NOTES = join(dirname(fileURLToPath(import.meta.url)), "site", "AGENTS.md");
/** The most letters of a page's picture that are kept. */
export const MOST_PICTURE = 1_500_000;
/** How long the files of a site are let settle after a change before it is said, in milliseconds: one edit may write more than once. */
const SETTLE = 30;
/** How often the folder is looked at where it cannot be watched, in milliseconds. */
const POLL = 250;

/** Where the sites' folders are kept: `TALKMAN_SITES` names another folder. */
export function sitesDir(): string {
  return process.env.TALKMAN_SITES || join(talkmanHome(), "sites");
}

/** The name of a site's folder, from the address of any of its pages: its host, with the port when it is not the usual one. Null for what is no site. */
export function folderFor(address: string): string | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/[^a-z0-9.-]/g, "-").replace(/^\.+/, "");
  if (!host) return null;
  return url.port ? `${host}_${url.port}` : host;
}

/** Copies the notes for the model into the sites' folder, over what was there: they are always this Talkman's. */
export function copyNotes(dir: string): void {
  mkdirSync(dir, { recursive: true });
  copyFileSync(NOTES, join(dir, "AGENTS.md"));
}

const readOr = (path: string, or: string) => {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return or;
  }
};

/**
 * The first line of the notes, as each Talkman has written it: what says that a notes file is Talkman's own
 * and not someone else's. The newest last. A heading given to the notes is added here, never put in place of one.
 */
export const NOTES_HEADINGS = ["# Talkman on a live website", "# Talkman on a live website: notes for the model"];

/**
 * Takes away the notes in a folder when they are Talkman's own, by their first line, and leaves any other file
 * of that name alone. pi gives the model the notes of every folder above the one it runs in, with where each
 * is: notes left in the sites' folder from before tabs, beside the site folders of then, lead a tab's model to
 * those folders in place of its own.
 */
export function removeOwnNotes(dir: string): boolean {
  const file = join(dir, "AGENTS.md");
  const first = readOr(file, "").split("\n")[0].replace(/\r$/, "");
  if (!NOTES_HEADINGS.includes(first)) return false;
  rmSync(file, { force: true });
  return true;
}

/**
 * Where a path truly is, once every link on the way is followed, for a file that may not be there yet: the
 * nearest folder that is there, truly, and the rest of the path after it. Null for a link that leads nowhere,
 * as where writing through it would go cannot be known.
 */
function trulyAt(path: string): string | null {
  let at = resolve(path);
  const rest: string[] = [];
  for (;;) {
    try {
      return join(realpathSync(at), ...rest);
    } catch {
      try {
        if (lstatSync(at).isSymbolicLink()) return null;
      } catch {}
      const up = dirname(at);
      if (up === at) return null;
      rest.unshift(basename(at));
      at = up;
    }
  }
}

/** Whether a file is inside a folder, where each truly is: a link out of it, or `..`, is not inside. The folder itself is not. */
export function inside(file: string, dir: string): boolean {
  const [truly, folder] = [trulyAt(file), trulyAt(dir)];
  if (!truly || !folder) return false;
  const path = relative(folder, truly);
  return path !== "" && path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

/** The sites in one folder. */
export class Sites {
  readonly dir: string;
  /** The last changes, and dials, of each site that could be read. */
  private good = new Map<string, unknown[]>();
  private goodDials = new Map<string, Group[]>();

  constructor(dir: string) {
    this.dir = dir;
  }

  /** Makes a site's folder and its files, when they are not there. What is in them is left as it is. */
  ensure(host: string): void {
    const folder = join(this.dir, host);
    mkdirSync(folder, { recursive: true });
    if (!existsSync(join(folder, CSS))) writeFileSync(join(folder, CSS), "/* Styles put over every page of this site. */\n");
    if (!existsSync(join(folder, CHANGES))) writeFileSync(join(folder, CHANGES), "[]\n");
  }

  /** A site's tweaks as its files now hold them. Changes that cannot be read are the last that could, with why. */
  tweaks(host: string): Tweaks {
    const folder = join(this.dir, host);
    const css = readOr(join(folder, CSS), "");
    const raw = readOr(join(folder, CHANGES), "[]");
    let bad: string | undefined;
    let changes: unknown[] | undefined;
    try {
      const read = raw.trim() ? JSON.parse(raw) : [];
      if (Array.isArray(read)) changes = read;
      else bad = "it is not a list of changes";
    } catch (error) {
      bad = (error as Error).message;
    }
    if (changes) this.good.set(host, changes);
    const dials = readDials(readOr(join(folder, DIALS), ""));
    if (dials.ok) this.goodDials.set(host, dials.groups);
    return { host, css, changes: changes ?? this.good.get(host) ?? [], dials: dials.ok ? dials.groups : (this.goodDials.get(host) ?? []), ...(bad ? { bad } : {}), ...(dials.ok ? {} : { dialsBad: dials.why }) };
  }

  /** Writes the picture of a site's page, cut short when it is too long to be of use. */
  picture(host: string, html: string): void {
    this.ensure(host);
    const kept = html.length > MOST_PICTURE ? `${html.slice(0, html.lastIndexOf("\n", MOST_PICTURE) + 1 || MOST_PICTURE)}<!-- The page goes on: it was cut here, for being too long. -->\n` : html;
    writeFileSync(join(this.dir, host, PICTURE), kept);
  }

  /**
   * Watches every site's folder, and gives a site's tweaks each time its stylesheet, its changes or its dials are
   * written: once for what was written together. Where the folder cannot be watched it is looked at every
   * little while. Gives a function that stops it.
   */
  watch(fn: (tweaks: Tweaks) => void): () => void {
    mkdirSync(this.dir, { recursive: true });
    const waiting = new Map<string, ReturnType<typeof setTimeout>>();
    const changed = (name: string | null) => {
      const parts = (name ?? "").split(/[/\\]/);
      if (parts.length !== 2 || (parts[1] !== CSS && parts[1] !== CHANGES && parts[1] !== DIALS)) return;
      const host = parts[0];
      clearTimeout(waiting.get(host));
      waiting.set(host, setTimeout(() => {
        waiting.delete(host);
        fn(this.tweaks(host));
      }, SETTLE));
    };
    let stop: () => void;
    try {
      const watcher = watch(this.dir, { recursive: true }, (_kind, name) => changed(name ? String(name).split(sep).join("/") : null));
      watcher.on("error", () => {});
      stop = () => watcher.close();
    } catch {
      // Looked at instead: when each site's files were last written.
      const seen = new Map<string, number>();
      const look = () => {
        let hosts: string[] = [];
        try {
          hosts = readdirSync(this.dir);
        } catch {}
        for (const host of hosts) for (const file of [CSS, CHANGES, DIALS]) {
          let at = 0;
          try {
            at = statSync(join(this.dir, host, file)).mtimeMs;
          } catch {}
          const key = `${host}/${file}`;
          const was = seen.get(key);
          seen.set(key, at);
          if (was !== undefined && was !== at) changed(key);
        }
      };
      look();
      const timer = setInterval(look, POLL);
      timer.unref();
      stop = () => clearInterval(timer);
    }
    return () => {
      stop();
      for (const timer of waiting.values()) clearTimeout(timer);
    };
  }
}
