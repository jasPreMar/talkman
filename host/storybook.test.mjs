import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { componentOf, findStorybooks, isMockData, storyList, storyPath } from "./storybook.mjs";

function project(folders) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "pablo-sb-"));
  for (const folder of folders) fs.mkdirSync(path.join(root, folder), { recursive: true });
  return root;
}

test("a project's own Storybook is the one in its folder", () => {
  const root = project([".storybook", "src"]);
  assert.deepEqual(findStorybooks(root, root), [{ dir: root, depth: 0 }]);
});

test("from inside an app, the Storybook above it is the nearest", () => {
  const root = project(["apps/cloud/.storybook", "apps/cloud/components", "apps/www/.storybook"]);
  const found = findStorybooks(path.join(root, "apps/cloud/components"), root);
  assert.deepEqual(found, [{ dir: path.join(root, "apps/cloud"), depth: 0 }]);
});

test("from the top of a repository with several, each is given, nearest first and by path", () => {
  const root = project(["apps/www/.storybook", "apps/cloud/.storybook", "packages/ui/.storybook", "node_modules/x/.storybook", "tools/.storybook"]);
  assert.deepEqual(
    findStorybooks(root, root).map((found) => [path.relative(root, found.dir), found.depth]),
    [
      ["tools", 1],
      ["apps/cloud", 2],
      ["apps/www", 2],
      ["packages/ui", 2],
    ],
  );
});

test("a project with no Storybook has none", () => {
  const root = project(["src"]);
  assert.deepEqual(findStorybooks(root, root), []);
});

const INDEX = {
  v: 5,
  entries: {
    "changelog--docs": { id: "changelog--docs", title: "Changelog", name: "Docs", importPath: "./stories/Changelog.mdx", type: "docs" },
    "components-cookiebanner--default": {
      type: "story",
      id: "components-cookiebanner--default",
      name: "Default",
      title: "Components/CookieBanner",
      importPath: "./stories/components/CookieBanner.stories.tsx",
      componentPath: "./components/CookieBanner.tsx",
    },
    "overview--overview": { type: "story", id: "overview--overview", name: "Overview", title: "Overview", importPath: "./stories/Overview.stories.tsx" },
  },
};

test("the list of stories leaves out pages of documentation and keeps the order", () => {
  assert.deepEqual(storyList(INDEX), [
    {
      id: "components-cookiebanner--default",
      title: "Components/CookieBanner",
      name: "Default",
      file: "stories/components/CookieBanner.stories.tsx",
      component: "components/CookieBanner.tsx",
    },
    { id: "overview--overview", title: "Overview", name: "Overview", file: "stories/Overview.stories.tsx", component: null },
  ]);
});

test("a list that is not one gives no stories", () => {
  for (const junk of [null, {}, { entries: 3 }, "x", { entries: { a: null, b: { type: "story" } } }]) assert.deepEqual(storyList(junk), []);
});

test("a story's own page is addressed by its id, whatever is in it", () => {
  assert.equal(storyPath("components-cookiebanner--default"), "/iframe.html?id=components-cookiebanner--default&viewMode=story");
  assert.equal(storyPath("forms-search field--a&b"), "/iframe.html?id=forms-search%20field--a%26b&viewMode=story");
});

test("the component a story is about is read from its file when it is imported from beside it", () => {
  const story = "import type { Meta } from '@storybook/react';\nimport Banner from '../Banner';\nconst meta = { title: 'X', component: Banner } satisfies Meta;\nexport default meta;\n";
  assert.equal(componentOf(story, "src/stories/Banner.stories.tsx"), "src/Banner");
  const named = "import { Card as PriceCard } from './PriceCard.tsx';\nexport default { component: PriceCard };\n";
  assert.equal(componentOf(named, "src/PriceCard.stories.tsx"), "src/PriceCard.tsx");
});

test("a story with no single component, or one imported by another name for a folder, gives none", () => {
  assert.equal(componentOf("export default { title: 'X' };\n", "a.stories.tsx"), null);
  assert.equal(componentOf("import Banner from '@/components/Banner';\nexport default { component: Banner };\n", "a.stories.tsx"), null);
});

test("mock data is a story's file, or a file named or foldered as mocks or fixtures", () => {
  for (const file of [
    "stories/components/CookieBanner.stories.tsx",
    "src/Button.stories.js",
    "src/mocks/users.ts",
    "src/__mocks__/api.ts",
    "test/fixtures/orders.json",
    "src/__fixtures__/a.ts",
    "src/users.mock.ts",
    "src/users.mocks.ts",
    "src/orders.fixture.json",
    "src/orders.fixtures.ts",
    "src/fixtures.ts",
  ]) {
    assert.equal(isMockData(file), true, file);
  }
  for (const file of ["src/components/Mockingbird.tsx", "src/components/Button.tsx", "src/storiesList.tsx", "app/fixturesPage/page.tsx"]) {
    assert.equal(isMockData(file), false, file);
  }
});
