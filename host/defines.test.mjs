import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { findDefinitions } from "./defines.mjs";

/** A throwaway project folder holding these files. */
const project = (files) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "talkman-defines-")));
  for (const [name, text] of Object.entries(files)) {
    const full = path.join(root, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return root;
};

const FILES = {
  // A file named after neither of the components it holds.
  "src/auth/sign-in.tsx": `import { Button } from "../ui/button";

function ProviderButton({ provider }) {
  return <Button>Continue with {provider}</Button>;
}

export const SignInPanel = () => (
  <div>
    <ProviderButton provider="Google" />
    <ProviderButton provider="GitHub" />
  </div>
);
`,
  "src/ui/button.tsx": `export default class Button extends React.Component {}\nexport const ButtonGroup = memo(function ButtonGroup() { return null; });\n`,
  "src/app/page.tsx": `import { SignInPanel } from "../auth/sign-in";\nexport default async function Page() {\n  return <SignInPanel />;\n}\n`,
};

test("the file that defines a component is found, whatever the file is called", () => {
  const root = project(FILES);
  const found = findDefinitions(root, Object.keys(FILES), ["ProviderButton", "SignInPanel", "Page"]);
  assert.deepEqual(found, {
    ProviderButton: ["src/auth/sign-in.tsx"],
    SignInPanel: ["src/auth/sign-in.tsx"],
    Page: ["src/app/page.tsx"],
  });
});

test("using or importing a component is not defining it", () => {
  const root = project(FILES);
  assert.deepEqual(findDefinitions(root, Object.keys(FILES), ["Button"]), { Button: ["src/ui/button.tsx"] });
});

test("a longer name is not mistaken for the component", () => {
  const root = project(FILES);
  assert.deepEqual(findDefinitions(root, Object.keys(FILES), ["Butt", "ButtonGroup"]), { Butt: [], ButtonGroup: ["src/ui/button.tsx"] });
});

test("every file that defines a name is given, and names that are not names are refused", () => {
  const root = project({ ...FILES, "src/other/button.tsx": "export function Button() {\n  return null;\n}\n" });
  const files = [...Object.keys(FILES), "src/other/button.tsx", "src/missing.tsx"];
  assert.deepEqual(findDefinitions(root, files, ["Button", "a.*b", ""]), { Button: ["src/ui/button.tsx", "src/other/button.tsx"] });
});
