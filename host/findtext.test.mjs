import assert from "node:assert/strict";
import test from "node:test";

import { findText, importsOf } from "./findtext.mjs";

const STORY = { path: "stories/Card.stories.tsx", text: "export default { title: 'Card' };\nexport const Empty = { args: { title: 'No projects yet', hint: 'a+b (c)' } };\n" };
const CARD = { path: "src/Card.tsx", text: "export function Card({ title }) {\n  return (\n    <div>\n      <h2>{title}</h2>\n      <button>Create project</button>\n      <p>No projects yet</p>\n    </div>\n  );\n}\n" };

test("a text is found in the file it is written in, with its line", () => {
  assert.deepEqual(findText([STORY, CARD], "Create project"), [{ path: "src/Card.tsx", line: 5 }]);
});

test("a text written in both is given for both, the shorter file first", () => {
  assert.deepEqual(findText([CARD, STORY], "  No projects yet "), [
    { path: "stories/Card.stories.tsx", line: 2 },
    { path: "src/Card.tsx", line: 6 },
  ]);
});

test("a text that is nowhere, or too short to mean anything, is not found", () => {
  assert.deepEqual(findText([STORY, CARD], "Delete project"), []);
  assert.deepEqual(findText([STORY, CARD], "a"), []);
  assert.deepEqual(findText([STORY, CARD], "   "), []);
});

test("a text with characters that mean something in a pattern is looked for as it is", () => {
  assert.deepEqual(findText([STORY, CARD], "a+b (c)"), [{ path: "stories/Card.stories.tsx", line: 2 }]);
});

test("at most five places are given", () => {
  const many = { path: "a.ts", text: Array(9).fill("same words").join("\n") };
  assert.equal(findText([many], "same words").length, 5);
});

test("the files a story brings in from beside it are found, and packages are not", () => {
  const text = "import { rows } from './fixtures/rows';\nimport Card from '../src/Card';\nimport { fn } from 'storybook/test';\nimport data from \"./data.json\";\n";
  assert.deepEqual(importsOf(text, "stories/Card.stories.tsx"), ["stories/fixtures/rows", "src/Card", "stories/data.json"]);
});
