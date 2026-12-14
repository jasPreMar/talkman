// The scanner that keeps track of what is open in code that is still being written.
import assert from "node:assert/strict";
import { test } from "node:test";
import { closer, closersTo, frames, scan } from "../stream/scan.ts";

/** What is open at the end of the text, outermost first. */
const open = (text: string) => frames(scan(text).end.stack).map((frame) => (frame.call ? "call" : frame.name === undefined ? frame.t : `${frame.t} ${frame.name}`));
const cuts = (text: string) => scan(text).cuts.map((cut) => `${cut.pos} ${cut.kind}`);

test("what is open is kept in the order it was opened", () => {
  assert.deepEqual(open("<ul>\n  <li>a</li>\n  <li>b"), ["el ul", "el li"]);
  assert.deepEqual(open("function f() {\n  return (\n    <main className={x"), ["brace", "paren", "tag main", "jsxExpr"]);
  assert.deepEqual(open("const rows = [\n  { a: 1 },\n  { a: (2"), ["bracket", "object", "paren"]);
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

test("a brace that opens an object written out is told from one that opens a block", () => {
  const innermost = (text: string) => open(text).at(-1);
  // A block: after a parenthesis, after an arrow, after a word that takes one, and where a statement starts.
  for (const text of ["function f() {", "if (a) {", "const f = () => {", "items.map((item) =>\n  {", "if (a) {} else {", "try {", "class A {", "a = 1;\n{", "{", "function f() {\n  {"]) assert.equal(innermost(text), "brace", text);
  // An object: wherever a value is expected.
  for (const text of ["const a = {", "f({", "[{", "return {", "const f = () => ({", "x = y || {", "export default {", "const a = b >= {"]) assert.equal(innermost(text), "object", text);
  assert.deepEqual(open("<p style={{"), ["tag p", "jsxExpr", "object"]);
  assert.deepEqual(open("<p>{`${{"), ["el p", "jsxExpr", "tmpl", "tmplExpr", "object"]);
  // Closed, either is gone, and both are closed the same way.
  assert.deepEqual(open("const a = { b: 1 };\nif (a) { a.b = 2; }\nfor (;;) {"), ["brace"]);
  assert.equal(closer({ t: "object", at: 0 }), "}");
  assert.equal(scan("const a = { b: { c: [1] } };").broken, false);
});

test("an either-or whose second half is not typed yet is open, and is closed with nothing for that half", () => {
  assert.deepEqual(open("<p>{wide ? ("), ["el p", "jsxExpr", "cond", "paren"]);
  assert.deepEqual(open("<p>{wide ? (<b>Yes</b>) : ("), ["el p", "jsxExpr", "paren"], "the second half is typed: it is whole again");
  assert.equal(closersTo(scan("<p>{wide ? (<b>Yes").end.stack, null), "</b>) : null}</p>");
  assert.equal(closersTo(scan("<p>{a ? b ? <i>1").end.stack, null), "</i> : null : null}</p>", "one inside another");
  assert.equal(closer({ t: "cond", at: 0 }), " : null");
});

test("a question mark that is no either-or opens nothing", () => {
  // Something that may not be there, asked for or given: `?.` and `??`. Looked at before anything closes:
  // one taken for an either-or here would be closed with " : null", and that is no code.
  assert.deepEqual(open("const a = b?.c"), []);
  assert.deepEqual(open("const a = b ?? c"), []);
  assert.deepEqual(open("<ul>{items?.map((item) => ("), ["el ul", "jsxExpr", "call", "fn", "paren"]);
  // `?:` in what a thing is said to be: its own colon ends it.
  assert.deepEqual(open("function f(a?: string"), ["call"]);
  assert.deepEqual(open("const a = b?.c ?? d;\nfunction f(a?: string, b?: number) {"), ["brace"]);
  // One opened by mistake is dropped where an either-or could not go on: at a comma, at a semicolon, and at whatever closes.
  assert.deepEqual(open("const f = (a?, b"), ["paren"]);
  assert.deepEqual(open("const f = (a?) =>"), []);
  assert.deepEqual(open("interface A {\n  a?;\n  b"), ["brace"]);
  assert.deepEqual(open("type A = { a? };\nconst b = ["), ["bracket"]);
  assert.equal(scan("type A = { a? };").broken, false);
  assert.deepEqual(open("type A = B extends C ? D : E;\nconst g = [a ? 1 : 2, {"), ["bracket", "object"]);
  assert.equal(scan("const f = (a?, b?) => { return [a ? 1 : 2]; };\nconst g = { a: b ? 1 : 2 };").broken, false);
  // A decimal after it is the either-or's first half: `a ?.5 : 1`.
  assert.deepEqual(open("const a = b ?.5"), ["cond"]);
});

test("what is handed to a call is told from what a function given to the call draws", () => {
  // A parenthesis after a name, or after something that closed, takes what a call is handed. After a word of
  // the language, or anything else, it only groups.
  for (const text of ["f(", "a.b(", "f(1)(", "list[0](", "new Thing(", "await load("]) assert.deepEqual(open(text), ["call"], text);
  for (const text of ["return (", "const a = (", "a && (", "typeof (", "const f = async (", "export default (", "const f = function (", "a instanceof (", "a as (", "a satisfies ("]) assert.deepEqual(open(text), ["paren"], text);
  for (const text of ["if (", "while (", "for (", "switch (", "with (", "try {} catch (", "class A extends ("]) assert.deepEqual(open(text).at(-1), "paren", text);
  assert.deepEqual(open("createPortal(<div>"), ["call", "el div"]);
  // A function written with an arrow and given to a call: what it draws is its own, up to the next comma or the end of the call.
  assert.deepEqual(open("items.map((item) => <li>"), ["call", "fn", "el li"]);
  assert.deepEqual(open("items.map((item) => ("), ["call", "fn", "paren"]);
  assert.deepEqual(open("useEffect(() => {"), ["call", "fn", "brace"]);
  assert.deepEqual(open("useMemo(() => <b>x</b>, ["), ["call", "bracket"]);
  assert.deepEqual(open("items.map((item) => <li>{item}</li>);\nshow("), ["call"]);
  assert.deepEqual(open("f(g((x) => <b>x</b>), <i>"), ["call", "el i"]);
  // An arrow that is not given to a call opens nothing.
  assert.deepEqual(open("const f = () => <b>"), ["el b"]);
  assert.deepEqual(open("<button onClick={() => go("), ["tag button", "jsxExpr", "call"]);
  // It is closed with nothing, and loses no track.
  assert.equal(closer({ t: "fn", at: 0 }), "");
  assert.equal(closersTo(scan("<ul>{items.map((item) => <li>a").end.stack, null), "</li>)}</ul>");
  assert.equal(scan("f((a, b) => a, (c) => c);\nconst g = h((x) => (x ? [1] : { a: 2 }));").broken, false);
});
