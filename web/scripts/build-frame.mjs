// Bundles the code that runs inside the sandboxed canvas frame.
import { build } from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(root, "public/frame");
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [resolve(root, "frame/runtime.tsx")],
  outfile: resolve(out, "runtime.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  jsx: "automatic",
  // react-refresh only works with the development build of React.
  define: { "process.env.NODE_ENV": '"development"' },
  logLevel: "info",
});

// Talkman's layer for pages from real projects. Small and self-contained: it is added to pages Talkman did not build.
await build({
  entryPoints: [resolve(root, "frame/layer.ts")],
  outfile: resolve(out, "layer.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2020",
  logLevel: "info",
});

const require = createRequire(import.meta.url);
copyFileSync(require.resolve("@tailwindcss/browser"), resolve(out, "tailwind.js"));
