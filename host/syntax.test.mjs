import assert from "node:assert/strict";
import test from "node:test";
import { syntaxProblem } from "./syntax.mjs";

const GOOD = `export function Panel({ items }: { items: string[] }) {
  return (
    <ul className="panel">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
`;

test("a change that leaves a file unreadable is caught, with where it went wrong", () => {
  // A tag closed with the wrong name: the commonest way an edit to markup goes wrong.
  const problem = syntaxProblem("components/Panel.tsx", GOOD, GOOD.replace("</li>", "</div>"));
  assert.match(problem, /closing tag|Expected corresponding/i);
  assert.match(problem, /\(5:\d+\)$/);
  assert.ok(syntaxProblem("components/Panel.tsx", GOOD, GOOD.replace("))}", ")}")));
});

test("a change that still reads as code is let through", () => {
  assert.equal(syntaxProblem("components/Panel.tsx", GOOD, GOOD.replace("panel", "panel wide")), null);
});

test("plain scripts, scripts with types and markup in a .js file are all read", () => {
  assert.ok(syntaxProblem("lib/sum.js", "export const sum = (a, b) => a + b;\n", "export const sum = (a, b) => a + ;\n"));
  assert.ok(syntaxProblem("lib/n.ts", "export const n: number = 1;\n", "export const n: number = ;\n"));
  assert.equal(syntaxProblem("lib/kinds.ts", "export const n = 1;\n", "export const a = <T,>(x: T) => x;\nenum Kind { A }\n"), null);
  assert.equal(syntaxProblem("app/App.js", "export const App = () => <p>Hi</p>;\n", "export const App = () => <p>Hello</p>;\n"), null);
  assert.ok(syntaxProblem("app/App.js", "export const App = () => <p>Hi</p>;\n", "export const App = () => <p>Hello</b>;\n"));
});

test("a file that could not be read before the change is not judged after it", () => {
  // Whatever the parser cannot follow in this project's code, the change did not put there.
  assert.equal(syntaxProblem("components/Odd.tsx", "export const = ;\n", "export const = = ;\n"), null);
});

test("other kinds of file are left to the project's own dev server", () => {
  assert.equal(syntaxProblem("components/Card.vue", "<template><div></div></template>", "<template><div>"), null);
  assert.equal(syntaxProblem("app/globals.css", "a { color: red; }", "a { color: "), null);
});

test("a new, empty file may be written, and an emptied one too", () => {
  assert.equal(syntaxProblem("components/New.tsx", "", GOOD), null);
  assert.equal(syntaxProblem("components/New.tsx", GOOD, ""), null);
});
