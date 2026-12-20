// Builds Talkman's extension for the browser into dist/, to be loaded unpacked.
//
// An extension may not load code from elsewhere, and the page script (pi-mode/overlay.js) is to have one
// source: so it is copied in here, whole, with what it uses in place of fetch and EventSource put around it,
// and what the extension adds after it.
//
//   node browser/build.mjs [--out DIR] [--door PORT]
//
// `--door` is the port of pi's front door, 3418 unless TALKMAN_PAGE_PORT names another.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** Builds the extension into `out`, for pi's front door at `door`. Gives the folder. */
export function build({ out = join(here, "dist"), door = Number(process.env.TALKMAN_PAGE_PORT || 3418) } = {}) {
  if (!Number.isInteger(door) || door <= 0 || door > 65535) throw new Error(`No such port: ${door}`);
  const read = (path) => readFileSync(join(here, path), "utf8");
  mkdirSync(out, { recursive: true });
  const content = `// Built by browser/build.mjs from browser/bridge.js, pi-mode/overlay.js and browser/tweaks.js. Do not edit.
(() => {
  // Pages of this machine bring the page script in with their own tag. Frames are left alone.
  if (!/^https?:$/.test(location.protocol) || /^(localhost|127\\.0\\.0\\.1|\\[::1\\])$/.test(location.hostname) || window.top !== window) return;
${read("bridge.js")}
  window.__talkmanDoor = "http://127.0.0.1:${door}";
  window.__talkmanSite = true;
  (function (fetch, EventSource) {
${read("../pi-mode/overlay.js")}
  })(bridgeFetch, BridgeSource);
${read("tweaks.js")}
})();
`;
  writeFileSync(join(out, "content.js"), content);
  copyFileSync(join(here, "background.js"), join(out, "background.js"));
  copyFileSync(join(here, "manifest.json"), join(out, "manifest.json"));
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const value = (name) => {
    const at = args.indexOf(name);
    return at >= 0 ? args[at + 1] : undefined;
  };
  const door = value("--door");
  const out = build({ ...(value("--out") ? { out: resolve(value("--out")) } : {}), ...(door ? { door: Number(door) } : {}) });
  console.log(out);
}
