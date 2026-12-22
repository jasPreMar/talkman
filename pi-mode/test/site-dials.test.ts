// A site's dials: the file that holds them (dials.json), read and checked, a move written into it, the
// check of what the dial agent made, and the dials whose stylesheet no longer reads them taken out.
import assert from "node:assert/strict";
import { test } from "node:test";
import { cssOf, prune, readDials, reads, siteCheck, substitute, withValues } from "../site/dials.ts";

const SIZE = { type: "slider", var: "--tm-title-size", value: 40, min: 16, max: 96, step: 1, unit: "px" };
const TINT = { type: "color", var: "--tm-title-tint", value: "#1a1a1a" };
const GROUP = { id: "title", title: "Title", for: "make the title bigger", controls: { size: SIZE, tint: TINT } };
const file = (groups: unknown) => `${JSON.stringify(groups, null, 2)}\n`;

test("dials.json: a list of groups, each control a kind with its value and the variable it sets", () => {
  const read = readDials(file([GROUP, { id: "nav", title: "Nav", controls: {
    weight: { type: "select", var: "--tm-nav-weight", value: "600", options: ["400", "600", "700"] },
    caps: { type: "toggle", var: "--tm-nav-caps", value: false, on: "uppercase", off: "none" },
    font: { type: "text", var: "--tm-nav-font", value: "Georgia, serif" },
  } }]));
  assert.equal(read.ok, true);
  if (!read.ok) return;
  assert.deepEqual(read.groups.map((group) => group.id), ["title", "nav"]);
  assert.deepEqual(read.groups.flatMap((group) => Object.values(group.controls).map(cssOf)), ["40px", "#1a1a1a", "600", "none", "Georgia, serif"]);
  // Nothing, or no file, is no dials.
  assert.deepEqual(readDials(""), { ok: true, groups: [] });
  assert.deepEqual(readDials(null), { ok: true, groups: [] });
});

test("dials.json that is wrong says why, in a few words", () => {
  const why = (groups: unknown) => {
    const read = readDials(typeof groups === "string" ? groups : file(groups));
    return read.ok ? null : read.why;
  };
  assert.match(why("[{")!, /JSON/);
  assert.equal(why({}), "it is not a list of groups");
  assert.equal(why([{ ...GROUP, id: "Not An Id" }]), 'group 1: its id "Not An Id" is not lower-case letters, digits and dashes');
  assert.equal(why([GROUP, GROUP]), 'group 2: the id "title" is used twice');
  assert.equal(why([{ ...GROUP, title: "" }]), "group 1: it has no title");
  assert.equal(why([{ ...GROUP, controls: { size: { ...SIZE, var: "--brand" } } }]), 'title.size: its var "--brand" does not start --tm-');
  assert.equal(why([{ ...GROUP, controls: { size: SIZE, again: { ...TINT, var: SIZE.var } } }]), "title.again: the var --tm-title-size is set by another dial");
  assert.equal(why([{ ...GROUP, controls: { size: { ...SIZE, value: 200 } } }]), "title.size: its value 200 is not between 16 and 96");
  assert.equal(why([{ ...GROUP, controls: { size: { ...SIZE, unit: "furlongs" } } }]), 'title.size: the unit "furlongs" is not one CSS has');
  assert.equal(why([{ ...GROUP, controls: { tint: { ...TINT, value: "red; }" } } }]), 'title.tint: "red; }" is not a colour');
  assert.equal(why([{ ...GROUP, controls: { pick: { type: "select", var: "--tm-x", value: "a", options: ["b"] } } }]), 'title.pick: its value "a" is not one of its options');
  assert.equal(why([{ ...GROUP, controls: { font: { type: "text", var: "--tm-x", value: "x } body { color: red" } } }]), "title.font: its value cannot be put in a stylesheet as it is");
  assert.equal(why([{ ...GROUP, controls: { spring: { type: "spring", var: "--tm-x", value: 1 } } }]), 'title.spring: the type "spring" is not slider, color, select, toggle or text');
  assert.equal(why([{ ...GROUP, controls: { "two.parts": SIZE } }]), 'title: the key "two.parts" is not a name of letters and digits');
});

test("the variables a stylesheet reads, and the stylesheet with each put back as its value", () => {
  const css = "h1 { font-size: var(--tm-title-size) !important; color: var( --tm-title-tint , #000); margin: var(--site-own); }\n";
  assert.deepEqual([...reads(css)], ["--tm-title-size", "--tm-title-tint"]);
  const read = readDials(file([GROUP]));
  assert.ok(read.ok);
  assert.equal(substitute(css, read.ok ? read.groups : []), "h1 { font-size: 40px !important; color: #1a1a1a; margin: var(--site-own); }\n");
});

const BEFORE = "h1 { font-size: 40px !important; color: #1a1a1a; }\n";
const AFTER = "h1 { font-size: var(--tm-title-size) !important; color: var(--tm-title-tint); }\n";

test("the dial agent's work is in shape when the page looks the same and every dial is read", () => {
  const checked = siteCheck({ cssBefore: BEFORE, cssAfter: AFTER, dialsBefore: null, dialsAfter: file([GROUP]) });
  assert.equal(checked.ok, true);
  assert.deepEqual(checked.ok && checked.groups.map((group) => group.id), ["title"]);
  // Earlier dials kept, and a new one beside them.
  const more = { id: "lead", title: "Lead", controls: { gap: { type: "slider", var: "--tm-lead-gap", value: 1.5, min: 0, max: 4, step: 0.1, unit: "rem" } } };
  const next = siteCheck({ cssBefore: `${AFTER}p { margin-top: 1.5rem; }\n`, cssAfter: `${AFTER}p { margin-top: var(--tm-lead-gap); }\n`, dialsBefore: file([GROUP]), dialsAfter: file([GROUP, more]) });
  assert.equal(next.ok, true);
});

test("the dial agent's work is refused when the page would look different, a dial is read nowhere, or a variable has no dial", () => {
  const why = (cssAfter: string, groups: unknown, dialsBefore: string | null = null, cssBefore = BEFORE) => {
    const checked = siteCheck({ cssBefore, cssAfter, dialsBefore, dialsAfter: typeof groups === "string" ? groups : file(groups) });
    return checked.ok ? null : checked.why;
  };
  // A dial that does not start at the value it took the place of.
  assert.equal(why(AFTER, [{ ...GROUP, controls: { size: { ...SIZE, value: 48 }, tint: TINT } }]), "the page would not look the same: a dial does not start at the value it took the place of, or something else in tweaks.css changed");
  // Something else changed.
  assert.match(why(AFTER.replace("!important", ""), [GROUP])!, /^the page would not look the same/);
  assert.equal(why("h1 { font-size: var(--tm-title-size) !important; color: #1a1a1a; }\n", [GROUP]), "the dial title.tint sets --tm-title-tint, which tweaks.css does not read");
  assert.equal(why(AFTER, [{ ...GROUP, controls: { size: SIZE } }]), "tweaks.css reads --tm-title-tint, which no dial sets");
  assert.match(why(AFTER, "[")!, /^dials\.json is not valid: /);
  // An earlier dial's value changed by it.
  const was = file([GROUP]);
  assert.match(why(AFTER, [{ ...GROUP, controls: { size: { ...SIZE, value: 50 }, tint: TINT } }], was, AFTER)!, /^the page would not look the same/);
});

test("a dial whose variable the stylesheet no longer reads is taken out, and a group left empty with it", () => {
  const two = file([GROUP, { id: "lead", title: "Lead", controls: { gap: { type: "slider", var: "--tm-lead-gap", value: 1, min: 0, max: 4, unit: "rem" } } }]);
  const pruned = prune("h1 { font-size: var(--tm-title-size); }\n", two);
  assert.ok(pruned !== null);
  const read = readDials(pruned);
  assert.ok(read.ok);
  assert.deepEqual(read.ok && read.groups.map((group) => [group.id, Object.keys(group.controls)]), [["title", ["size"]]]);
  // All still read: nothing to do.
  assert.equal(prune(AFTER, file([GROUP])), null);
  // A file that cannot be read is left alone.
  assert.equal(prune("", "[{"), null);
});

test("values told for a site's dials are written into its file, and the move is from and to them", () => {
  const was = file([GROUP]);
  const moved = withValues(was, { title: { size: 44, tint: "#1a1a1a" } });
  assert.ok(moved);
  assert.deepEqual(moved!.move, { from: { title: { size: 40 } }, to: { title: { size: 44 } } });
  const read = readDials(moved!.text);
  assert.ok(read.ok && read.groups[0].controls.size.value === 44);
  // The same values are no move; values out of range, of another kind, or for no dial are not taken.
  assert.equal(withValues(was, { title: { size: 40 } }), null);
  assert.equal(withValues(was, { title: { size: 400 } }), null);
  assert.equal(withValues(was, { title: { size: "big" } }), null);
  assert.equal(withValues(was, { other: { size: 50 } }), null);
  assert.equal(withValues("[", { title: { size: 50 } }), null);
});
