import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { git } from "./git.mjs";
import { describePreview, findUses, keepOutOfGit, slugFor, untilServed, writePreview } from "./preview.mjs";

/** A throwaway project folder holding these files. */
const project = (files) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "talkman-preview-")));
  for (const [name, text] of Object.entries(files)) {
    const full = path.join(root, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return root;
};

const PAGE = `import { GitButton } from "@/components/GitButton";

export default function Page() {
  return (
    <main>
      <GitButton session={session} host={host} />
    </main>
  );
}
`;
const BUTTON = "export function GitButton({ session }) {\n  return <button>{session.name}</button>;\n}\n";

const NEXT_APP = {
  "package.json": JSON.stringify({ dependencies: { next: "16.0.0", react: "19.0.0" } }),
  "tsconfig.json": "{}",
  "src/app/layout.tsx": "export default function Layout({ children }) {\n  return children;\n}\n",
  "src/app/page.tsx": PAGE,
  "src/components/GitButton.tsx": BUTTON,
};
const FILE = "src/components/GitButton.tsx";
const describe = (root, extra = {}) =>
  describePreview({ root, appDir: root, file: FILE, names: ["GitButton"], files: Object.keys(NEXT_APP), ...extra });

test("a preview is named after the whole path of its file", () => {
  assert.equal(slugFor("src/components/GitButton.tsx"), "src-components-gitbutton");
  assert.notEqual(slugFor("src/ui/Button/index.tsx"), slugFor("src/forms/Button/index.tsx"));
});

test("a Next.js app gets the preview as a page of its own", () => {
  const preview = describe(project(NEXT_APP));
  assert.equal(preview.supported, true);
  // The agent writes what is drawn. The page around it is Talkman's.
  assert.equal(preview.file, "src/app/talkman-preview/src-components-gitbutton/preview.tsx");
  assert.equal(preview.url, "/talkman-preview/src-components-gitbutton");
  assert.equal(preview.exists, false);
  // The preview file reaches the component by a path that needs no alias.
  assert.equal(preview.importPath, "../../../components/GitButton");
  assert.match(preview.rules, /Default-export a React component/);
});

test("the page around a Next.js preview is written with it, and holds the component at its own size", async () => {
  const root = project(NEXT_APP);
  await writePreview({ root, appDir: root, file: FILE, code: "export default () => null;\n" });
  const page = fs.readFileSync(path.join(root, "src/app/talkman-preview/src-components-gitbutton/page.tsx"), "utf8");
  assert.match(page, /^"use client";$/m);
  assert.match(page, /import Preview from "\.\/preview";/);
  // A component whose outer box would stretch across the page is held to the width of what is in it.
  assert.match(page, /fit-content/);
});

test("a Next.js app that routes by its pages folder gets one there, in plain JavaScript", async () => {
  const root = project({
    "package.json": JSON.stringify({ dependencies: { next: "14.0.0" } }),
    "pages/index.jsx": PAGE,
    "src/components/GitButton.jsx": BUTTON,
  });
  const file = "src/components/GitButton.jsx";
  const preview = describePreview({ root, appDir: root, file, names: ["GitButton"], files: [] });
  // Every file in the pages folder is a page, so what the agent writes is kept beside it.
  assert.equal(preview.file, "talkman-preview/src-components-gitbutton.jsx");
  assert.equal(preview.url, "/talkman-preview/src-components-gitbutton");
  assert.equal(preview.importPath, "../src/components/GitButton");
  await writePreview({ root, appDir: root, file, code: "export default () => null;\n" });
  const page = fs.readFileSync(path.join(root, "pages/talkman-preview/src-components-gitbutton.jsx"), "utf8");
  assert.match(page, /import Preview from "\.\.\/\.\.\/talkman-preview\/src-components-gitbutton";/);
});

test("an app in a subfolder of the project keeps its previews inside the app", () => {
  const files = Object.fromEntries(Object.entries(NEXT_APP).map(([name, text]) => [`web/${name}`, text]));
  const root = project(files);
  const preview = describePreview({
    root,
    appDir: path.join(root, "web"),
    file: "web/src/components/GitButton.tsx",
    names: ["GitButton"],
    files: Object.keys(files),
  });
  assert.equal(preview.file, "web/src/app/talkman-preview/web-src-components-gitbutton/preview.tsx");
  assert.equal(preview.url, "/talkman-preview/web-src-components-gitbutton");
});

test("a kind of project Talkman cannot add a page to yet says so", () => {
  const root = project({ "package.json": JSON.stringify({ dependencies: { "some-framework": "1.0.0" } }), [FILE]: BUTTON });
  const preview = describePreview({ root, appDir: root, file: FILE, names: ["GitButton"], files: [FILE] });
  assert.equal(preview.supported, false);
  assert.match(preview.reason, /does not know how/);
});

test("where the app uses a component is found, with the lines around it", () => {
  const root = project(NEXT_APP);
  const uses = findUses(root, Object.keys(NEXT_APP), ["GitButton"], FILE);
  assert.deepEqual(uses.map((use) => use.file), ["src/app/page.tsx"]);
  assert.match(uses[0].text, /<main>\n\s+<GitButton session=\{session\} host=\{host\} \/>/);
});

test("a component with a longer name is not mistaken for a use", () => {
  const root = project({ ...NEXT_APP, "src/app/page.tsx": "export default () => <GitButtonGroup />;\n" });
  assert.deepEqual(findUses(root, Object.keys(NEXT_APP), ["GitButton"], FILE), []);
});

test("writing a preview puts it in place, and it is then known to exist", async () => {
  const root = project(NEXT_APP);
  const written = await writePreview({ root, appDir: root, file: FILE, code: '"use client";\nexport default () => null;\n' });
  assert.equal(written.url, "/talkman-preview/src-components-gitbutton");
  const preview = describe(root);
  assert.equal(preview.exists, true);
  assert.match(fs.readFileSync(path.join(root, preview.file), "utf8"), /use client/);
});

test("previews never show up as changes to commit", async () => {
  const root = project(NEXT_APP);
  await git(root, "init", "-q");
  await git(root, "add", "-A");
  await git(root, "-c", "user.name=t", "-c", "user.email=t@example.com", "commit", "-q", "-m", "start");
  await writePreview({ root, appDir: root, file: FILE, code: "export default () => null;\n" });
  assert.equal(await git(root, "status", "--porcelain"), "");
  // Asked again, the rule is not added twice.
  await keepOutOfGit(root);
  const rules = fs.readFileSync(path.join(root, ".git", "info", "exclude"), "utf8");
  assert.equal(rules.split("\n").filter((line) => line === "talkman-preview/").length, 1);
});

test("a folder that is not a git repository still gets its preview", async () => {
  const root = project(NEXT_APP);
  await writePreview({ root, appDir: root, file: FILE, code: "export default () => null;\n" });
  assert.equal(describe(root).exists, true);
});

// A dev server takes a moment to notice a page that was just added, and says "not found" until it has.
test("a new page is waited for until the project serves it", async () => {
  const answers = [404, 404, 200];
  const asked = [];
  const served = await untilServed("http://127.0.0.1:1/talkman-preview/x", {
    pause: 0,
    get: async (url) => {
      asked.push(url);
      return answers.shift();
    },
  });
  assert.equal(served, true);
  assert.equal(asked.length, 3);
});

test("a page that fails to build counts as served, so its error can be seen", async () => {
  assert.equal(await untilServed("http://127.0.0.1:1/x", { pause: 0, get: async () => 500 }), true);
});

test("waiting for a page gives up when it never appears or the server cannot be reached", async () => {
  let asked = 0;
  const never = await untilServed("http://127.0.0.1:1/x", { pause: 0, tries: 4, get: async () => (asked++, 404) });
  assert.equal(never, false);
  assert.equal(asked, 4);
  const down = await untilServed("http://127.0.0.1:1/x", {
    pause: 0,
    tries: 2,
    get: async () => {
      throw new Error("refused");
    },
  });
  assert.equal(down, false);
});
