// Makes the trial extension in a folder: the manifest and content script from here, with DialKit's
// script-tag build and its styles copied in, and our one rule (the panel's hidden row). Load the folder as an unpacked extension.
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = import.meta.dirname;
const DIALKIT = join(HERE, "..", "node_modules", "dialkit", "dist", "vanilla");

export function build(out) {
  mkdirSync(out, { recursive: true });
  copyFileSync(join(HERE, "manifest.json"), join(out, "manifest.json"));
  copyFileSync(join(HERE, "content.js"), join(out, "content.js"));
  copyFileSync(join(HERE, "talkman.css"), join(out, "talkman.css"));
  copyFileSync(join(DIALKIT, "browser.global.js"), join(out, "dialkit.js"));
  copyFileSync(join(DIALKIT, "styles.css"), join(out, "dialkit.css"));
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[2] ?? join(HERE, "..", "built-extension");
  console.log(`Built in ${build(out)}`);
}
