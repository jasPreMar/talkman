// The scanner that keeps track of what is open in code that is still being written.
import assert from "node:assert/strict";
import { test } from "node:test";
import { closer, closersTo, frames, scan } from "../stream/scan.ts";

/** What is open at the end of the text, outermost first. */
const open = (text: string) => frames(scan(text).end.stack).map((frame) => (frame.name === undefined ? frame.t : `${frame.t} ${frame.name}`));
const cuts = (text: string) => scan(text).cuts.map((cut) => `${cut.pos} ${cut.kind}`);

test("what is open is kept in the order it was opened", () => {
  assert.deepEqual(open("<ul>\n  <li>a</li>\n  <li>b"), ["el ul", "el li"]);
  assert.deepEqual(open("function f() {\n  return (\n    <main className={x"), ["brace", "paren", "tag main", "jsxExpr"]);
  assert.deepEqual(open("const rows = [\n  { a: 1 },\n  { a: (2"), ["bracket", "brace", "paren"]);
  assert.deepEqual(open("<p>{`a ${b"), ["el p", "jsxExpr", "tmpl", "tmplExpr"]);
});

test("what closes it all is written from the inside out", () => {
  const half = scan("<ul>\n  <li>a</li>\n  <li>b");
  assert.equal(closersTo(half.end.stack, null), "</li></ul>");
  const code = scan("const rows = [\n  { a: (2");
  assert.equal(closersTo(code.end.stack, null), ")}]");
  // Down to something that was already open, only what was opened since is closed.
  const outer = scan("<ul>", { marks: [4] });
  assert.equal(closersTo(half.end.stack, outer.at(4)!.stack), "</li>");
});

test("something that cannot simply be closed is not closed: a tag still being written, a template", () => {
  assert.equal(closer({ t: "tag", name: "div", at: 0 }), null);
  assert.equal(closer({ t: "tmpl", at: 0 }), null);
  assert.equal(closersTo(scan("<main><div className=").end.stack, null), null);
});

test("it is not closed down to something that was never under it", () => {
  const list = scan("<ul>").end.stack;
  const table = scan("<table>").end.stack;
  assert.equal(closersTo(scan("<ul><li>").end.stack, table), null);
  assert.equal(closersTo(list, scan("<ul><li>").end.stack), null, "nor up to something deeper");
});

test("what looks like a tag in a string, a comment, a pattern or a comparison is not one", () => {
  assert.deepEqual(open('const a = "<div>"; // <p>\nconst b = \'<i>\';\n/* <b> */ const c = x.replace(/</g, "");\nif (a < b) {'), ["brace"]);
  assert.equal(scan('const a = "<div>"; if (a < b) {').broken, false);
});

test("text that ends inside something unfinished says so, and the end is then no place to cut", () => {
  assert.equal(scan("return <di").end.lex, "tag");
  assert.equal(scan('const x = "abc').end.lex, "string");
  assert.equal(scan("const x = 1; // not yet").end.lex, "comment");
  assert.equal(scan("<p>one</p").end.lex, "closeTag");
  assert.deepEqual(cuts('const x = "abc'), []);
  assert.equal(scan("const x = 1;").end.lex, null);
});

test("the places to cut: among an element's children, after a whole element, after a statement or an item", () => {
  assert.deepEqual(cuts("<ul>\n  <li>a</li>\n  <li>b"), ["4 opened", "7 text", "11 opened", "12 text", "17 jsx", "20 text", "24 opened", "25 text"]);
  assert.deepEqual(cuts("const a = 1;\nconst b = [1, 2"), ["12 sep", "24 open", "26 sep", "28 end"]);
  // Cuts before `from` are of no use to the one who asked, and are not kept.
  assert.deepEqual(scan("const a = 1;\nconst b = [1, 2", { from: 13 }).cuts.map((cut) => cut.pos), [24, 26, 28]);
});

test("what was open at a place asked for is remembered", () => {
  const text = "<main>\n  <h1>Title</h1>\n  <p>";
  const found = scan(text, { marks: [7, 24] });
  assert.deepEqual(frames(found.at(7)!.stack).map((frame) => frame.name), ["main"]);
  assert.deepEqual(frames(found.at(24)!.stack).map((frame) => frame.name), ["main"]);
  assert.equal(found.at(3), undefined, "a place not asked for is not kept");
  // A place inside a string says so: nothing there can be cut or closed.
  assert.equal(scan('const a = "one two";', { marks: [14] }).at(14)!.lex, "string");
});

test("a closer that matches nothing is noticed", () => {
  assert.equal(scan("<ul><li>a</p>").broken, true);
  assert.equal(scan("const a = [1, 2);").broken, true);
  assert.equal(scan("<ul><li>a</li></ul>").broken, false);
});
