import assert from "node:assert/strict";
import test from "node:test";
import { componentFileFor, componentName } from "./components.mjs";

const FILES = [
  "web/src/app/page.tsx",
  "web/src/app/layout.tsx",
  "web/src/components/Dock.tsx",
  "web/src/components/GitButton.tsx",
  "web/src/components/SidePanel.tsx",
];

test("what the designer types becomes a component's name", () => {
  assert.equal(componentName("price card"), "PriceCard");
  assert.equal(componentName("  git-button_v2 "), "GitButtonV2");
  assert.equal(componentName("Header.tsx"), "Header");
  assert.equal(componentName("3d view"), "View3d");
});

test("a name with nothing usable in it is refused", () => {
  assert.throws(() => componentName("  !!! "), /name/i);
});

test("a new component goes where the project keeps its components, in the same kind of file", () => {
  assert.equal(componentFileFor(FILES, "price card", "web"), "web/src/components/PriceCard.tsx");
  assert.equal(componentFileFor(["src/lib/Button.svelte", "src/lib/Card.svelte", "src/routes/+page.svelte"], "tag", ""), "src/lib/Tag.svelte");
});

test("a project with no components yet gets a components folder in its app", () => {
  assert.equal(componentFileFor(["web/src/app/page.tsx"], "tag", "web"), "web/src/components/Tag.tsx");
  assert.equal(componentFileFor(["index.jsx"], "tag", ""), "components/Tag.jsx");
});

test("a name that is already a component there is refused", () => {
  assert.throws(() => componentFileFor(FILES, "dock", "web"), /already/);
});
