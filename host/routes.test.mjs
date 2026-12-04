import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileForAddress, routeFor } from "./routes.mjs";

/** A throwaway app folder holding these files. Returns a function giving a file's route. */
const app = (uses, files, kind = "dev") => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pablo-routes-")));
  const all = { "package.json": JSON.stringify({ dependencies: Object.fromEntries(uses.map((name) => [name, "1.0.0"])) }) };
  for (const [file, content] of Array.isArray(files) ? files.map((name) => [name, ""]) : Object.entries(files)) all[file] = content;
  for (const [file, content] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  // Most tests are about the address alone. `whole` is asked for by name.
  return (file, full = false) => {
    const found = routeFor({ kind, dir: root }, path.join(root, file));
    if (!found || full) return found;
    const { whole: _whole, ...rest } = found;
    return rest;
  };
};

test("a Next.js page's address is its folder, without the folders that only group", () => {
  const route = app(["next"], [
    "app/page.tsx",
    "app/accept-terms/page.tsx",
    "app/(marketing)/pricing/page.tsx",
    "app/shop/@modal/cart/page.tsx",
  ]);
  assert.deepEqual(route("app/page.tsx"), { path: "/" });
  assert.deepEqual(route("app/accept-terms/page.tsx"), { path: "/accept-terms" });
  assert.deepEqual(route("app/(marketing)/pricing/page.tsx"), { path: "/pricing" });
  assert.deepEqual(route("app/shop/@modal/cart/page.tsx"), { path: "/shop/cart" });
});

test("an address with a part that changes cannot be opened, and is given as a pattern", () => {
  const route = app(["next"], [
    "app/page.tsx",
    "app/admin/advisories/[advisoryId]/page.tsx",
    "app/projects/[projectId]/(dashboard)/logs/page.tsx",
    "app/projects/[projectId]/(dashboard)/logs/LogsTable.tsx",
    "app/docs/[...slug]/page.tsx",
  ]);
  assert.deepEqual(route("app/admin/advisories/[advisoryId]/page.tsx"), { pattern: "/admin/advisories/[advisoryId]" });
  assert.deepEqual(route("app/projects/[projectId]/(dashboard)/logs/LogsTable.tsx"), { pattern: "/projects/[projectId]/logs" });
  assert.deepEqual(route("app/docs/[...slug]/page.tsx"), { pattern: "/docs/[...slug]" });
});

test("a component kept beside a page opens that page", () => {
  const route = app(["next"], [
    "src/app/page.tsx",
    "src/app/products/try/page.tsx",
    "src/app/products/try/_components/Builder.tsx",
    "src/app/products/try/Hero.tsx",
    "src/components/Header.tsx",
  ]);
  assert.deepEqual(route("src/app/products/try/_components/Builder.tsx"), { path: "/products/try" });
  assert.deepEqual(route("src/app/products/try/Hero.tsx"), { path: "/products/try" });
  // A component kept apart from the pages says nothing about where it is used.
  assert.equal(route("src/components/Header.tsx"), null);
});

test("a layout opens the nearest page it wraps", () => {
  const route = app(["next"], [
    "app/page.tsx",
    "app/(account)/layout.tsx",
    "app/(account)/settings/page.tsx",
    "app/(account)/team/[id]/page.tsx",
  ]);
  assert.deepEqual(route("app/(account)/layout.tsx"), { path: "/settings" });
});

test("the Next.js pages router, Astro and Nuxt give every file in the pages folder an address", () => {
  const next = app(["next"], ["pages/index.tsx", "pages/about.tsx", "pages/blog/[slug].tsx", "pages/_app.tsx", "pages/api/hello.ts"]);
  assert.deepEqual(next("pages/index.tsx"), { path: "/" });
  assert.deepEqual(next("pages/about.tsx"), { path: "/about" });
  assert.deepEqual(next("pages/blog/[slug].tsx"), { pattern: "/blog/[slug]" });
  assert.equal(next("pages/_app.tsx"), null);
  assert.equal(next("pages/api/hello.ts"), null);

  const astro = app(["astro"], ["src/pages/index.astro", "src/pages/work/index.astro", "src/components/Card.astro"]);
  assert.deepEqual(astro("src/pages/work/index.astro"), { path: "/work" });
  assert.equal(astro("src/components/Card.astro"), null);

  const nuxt = app(["nuxt"], ["pages/index.vue", "pages/team.vue"]);
  assert.deepEqual(nuxt("pages/team.vue"), { path: "/team" });
});

test("SvelteKit pages are folders too", () => {
  const route = app(["@sveltejs/kit"], ["src/routes/+page.svelte", "src/routes/(app)/inbox/+page.svelte", "src/routes/(app)/inbox/Row.svelte"]);
  assert.deepEqual(route("src/routes/(app)/inbox/+page.svelte"), { path: "/inbox" });
  assert.deepEqual(route("src/routes/(app)/inbox/Row.svelte"), { path: "/inbox" });
});

test("a Next.js app served under a base path has it in every address", () => {
  const route = app(["next"], { "app/guide/page.tsx": "", "next.config.mjs": 'export default { basePath: "/docs" };\n' });
  assert.deepEqual(route("app/guide/page.tsx"), { path: "/docs/guide" });
});

test("an HTML file is its own address", () => {
  const plain = app([], ["index.html", "pages/about.html", "pages/index.html"], "static");
  assert.deepEqual(plain("index.html"), { path: "/" });
  assert.deepEqual(plain("pages/about.html"), { path: "/pages/about.html" });
  assert.deepEqual(plain("pages/index.html"), { path: "/pages/" });
  // A dev server such as Vite's serves its HTML the same way, and the public folder from the top.
  const vite = app(["vite"], ["index.html", "nested/index.html", "public/terms.html", "src/App.tsx"]);
  assert.deepEqual(vite("nested/index.html"), { path: "/nested/" });
  assert.deepEqual(vite("public/terms.html"), { path: "/terms.html" });
  assert.equal(vite("src/App.tsx"), null);
});

test("a page or a layout is a whole page, and a component beside it is a part of one", () => {
  const route = app(["next"], ["app/shop/page.tsx", "app/shop/layout.tsx", "app/shop/Cart.tsx", "app/shop/[id]/page.tsx"]);
  assert.deepEqual(route("app/shop/page.tsx", true), { path: "/shop", whole: true });
  assert.deepEqual(route("app/shop/layout.tsx", true), { path: "/shop", whole: true });
  assert.deepEqual(route("app/shop/Cart.tsx", true), { path: "/shop", whole: false });
  assert.deepEqual(route("app/shop/[id]/page.tsx", true), { pattern: "/shop/[id]", whole: true });
  const plain = app([], ["about.html"], "static");
  assert.deepEqual(plain("about.html", true), { path: "/about.html", whole: true });
});

/** A throwaway app holding these files. Returns the page file for an address, relative to the app, or null. */
const pageAt = (uses, files, kind = "dev") => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pablo-pages-")));
  const all = { "package.json": JSON.stringify({ dependencies: Object.fromEntries(uses.map((name) => [name, "1.0.0"])) }) };
  for (const file of files) all[file] = "";
  for (const [file, content] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
  const full = files.map((file) => path.join(root, file));
  return (pathname) => {
    const found = fileForAddress({ kind, dir: root }, full, pathname);
    return found && path.relative(root, found);
  };
};

test("fileForAddress gives the page that draws an address, values in it included", () => {
  const next = pageAt(["next"], ["app/layout.tsx", "app/page.tsx", "app/projects/[id]/logs/page.tsx", "app/projects/[id]/logs/Table.tsx"]);
  assert.equal(next("/projects/abc/logs"), "app/projects/[id]/logs/page.tsx");
  assert.equal(next("/"), "app/page.tsx");
  assert.equal(next("/nowhere"), null);
});

test("fileForAddress knows the pages router, SvelteKit and plain HTML", () => {
  assert.equal(pageAt(["next"], ["pages/about.tsx", "pages/_app.tsx"])("/about"), "pages/about.tsx");
  assert.equal(pageAt(["@sveltejs/kit"], ["src/routes/+layout.svelte", "src/routes/blog/[slug]/+page.svelte"])("/blog/x"), "src/routes/blog/[slug]/+page.svelte");
  assert.equal(pageAt([], ["about.html", "index.html"], "static")("/about.html"), "about.html");
});

test("fileForAddress is null for an app that routes in its own code, even at its shell page", () => {
  const vite = pageAt(["vite", "react-router"], ["src/App.tsx", "src/pages/Home.tsx", "index.html"]);
  assert.equal(vite("/home"), null);
  // A dev server's index.html is the shell the app is mounted in, not what draws the screen.
  assert.equal(vite("/"), null);
});
