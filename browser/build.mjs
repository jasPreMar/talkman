// Builds Talkman's extension for the browser into dist/, to be loaded unpacked.
//
// An extension may not load code from elsewhere, and the page script (pi-mode/overlay.js) is to have one
// source: so it is copied in here, whole, with what it uses in place of fetch and EventSource put around it,
// and what the extension adds after it. The page script starts once the page knows which tab it is in.
//
// DialKit, for the dials, is vendored in vendor/dialkit (its script-tag build and its stylesheet, MIT): copied
// in as it is, as a content script of its own before content.js, and a stylesheet of the extension's.
//
//   node browser/build.mjs [--out DIR] [--door PORT]
//
// `--door` is the port of Talkman's hub for websites (pi-mode/site/hub.ts), 3419 unless TALKMAN_HUB_PORT names another.
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** Builds the extension into `out`, for the hub at `door`. Gives the folder. */
export function build({ out = join(here, "dist"), door = Number(process.env.TALKMAN_HUB_PORT || 3419) } = {}) {
  if (!Number.isInteger(door) || door <= 0 || door > 65535) throw new Error(`No such port: ${door}`);
  const read = (path) => readFileSync(join(here, path), "utf8");
  mkdirSync(out, { recursive: true });
  const content = `// Built by browser/build.mjs from browser/bridge.js, pi-mode/overlay.js, browser/tweaks.js, browser/dials.js and browser/here.js. Do not edit.
(() => {
  // Pages of this machine bring the page script in with their own tag. Frames are left alone.
  if (!/^https?:$/.test(location.protocol) || /^(localhost|127\\.0\\.0\\.1|\\[::1\\])$/.test(location.hostname) || window.top !== window) return;
${read("bridge.js")}
  /** Starts Talkman on the page, in the tab of this name. */
  const start = (tab) => {
    window.__talkmanDoor = "http://127.0.0.1:${door}";
    window.__talkmanSite = true;
    window.__talkmanTab = tab;
    (function (fetch, EventSource) {
${read("../pi-mode/overlay.js")}
    })(bridgeFetch, BridgeSource);
${read("tweaks.js")}
${read("dials.js")}
${read("here.js")}
  };
  // Which tab this is, asked of the extension's own part (background.js). Without an answer, no Talkman is found for the page.
  chrome.runtime.sendMessage({ ask: "tab" }).then(
    (answer) => start(answer?.tab ?? null),
    () => start(null),
  );
})();
`;
  writeFileSync(join(out, "content.js"), content);
  writeFileSync(join(out, "background.js"), `// Built by browser/build.mjs from browser/background.js. Do not edit.\nconst DOOR = "http://127.0.0.1:${door}";\n${read("background.js")}`);
  copyFileSync(join(here, "manifest.json"), join(out, "manifest.json"));
  copyFileSync(join(here, "vendor", "dialkit", "dialkit.js"), join(out, "dialkit.js"));
  copyFileSync(join(here, "vendor", "dialkit", "dialkit.css"), join(out, "dialkit.css"));
  copyFileSync(join(here, "vendor", "dialkit", "LICENSE"), join(out, "DIALKIT-LICENSE"));
  copyFileSync(join(here, "talkman-dials.css"), join(out, "talkman-dials.css"));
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
