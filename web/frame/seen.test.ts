import { describe, expect, it } from "vitest";
import { compare, type Facts } from "./seen";

const STYLES = { color: "#111827", "font-size": "15px", "padding-left": "12px" };

/** One drawn element. `key` is where it sits in the tree, `uid` stays with the element itself. */
const el = (uid: number, key: string, over: Partial<Facts> = {}): Facts => ({
  uid,
  key,
  tag: "div",
  line: 0,
  text: "",
  own: "",
  cls: "",
  box: [0, 0, 100, 40],
  hidden: "",
  styles: { ...STYLES },
  ...over,
});

describe("what changed on screen between two looks", () => {
  it("is nothing when everything is drawn as before", () => {
    const before = [el(1, "0"), el(2, "0/0", { tag: "button" })];
    const after = [el(1, "0"), el(2, "0/0", { tag: "button" })];
    expect(compare(before, after)).toEqual([]);
  });

  it("names the element and each style that differs, with the value before and after", () => {
    const before = [el(1, "0"), el(2, "0/0", { tag: "button", line: 12, text: "Send" })];
    const after = [
      el(1, "0"),
      el(2, "0/0", { tag: "button", line: 12, text: "Send", styles: { ...STYLES, "padding-left": "20px" } }),
    ];
    expect(compare(before, after)).toEqual([
      { what: "changed", key: "0/0", tag: "button", line: 12, text: "Send", styles: { "padding-left": ["12px", "20px"] } },
    ]);
  });

  it("gives the size and place that differ, and ignores less than half a pixel", () => {
    const before = [el(1, "0", { box: [10, 20, 240, 48] })];
    const after = [el(1, "0", { box: [10.3, 20, 800, 48] })];
    expect(compare(before, after)).toEqual([
      { what: "changed", key: "0", tag: "div", line: 0, text: "", box: { width: [240, 800] } },
    ]);
  });

  it("reports a style that is handed down once, on the outermost element that has it", () => {
    const serif = { ...STYLES, "font-family": "serif" };
    const sans = { ...STYLES, "font-family": "sans-serif" };
    const before = [el(1, "0", { styles: sans }), el(2, "0/0", { styles: sans }), el(3, "0/0/0", { styles: sans })];
    const after = [el(1, "0", { styles: serif }), el(2, "0/0", { styles: serif }), el(3, "0/0/0", { styles: serif })];
    expect(compare(before, after)).toEqual([
      { what: "changed", key: "0", tag: "div", line: 0, text: "", styles: { "font-family": ["sans-serif", "serif"] } },
    ]);
  });

  it("keeps a handed-down style on a child that changed it differently", () => {
    const before = [el(1, "0", { styles: { color: "#000000" } }), el(2, "0/0", { styles: { color: "#000000" } })];
    const after = [el(1, "0", { styles: { color: "#ffffff" } }), el(2, "0/0", { styles: { color: "#ff0000" } })];
    expect(compare(before, after).map((change) => [change.key, change.styles])).toEqual([
      ["0", { color: ["#000000", "#ffffff"] }],
      ["0/0", { color: ["#000000", "#ff0000"] }],
    ]);
  });

  it("reports something new once, by its outermost element", () => {
    const before = [el(1, "0")];
    const after = [el(1, "0"), el(2, "0/0", { tag: "button", text: "Send" }), el(3, "0/0/0", { tag: "svg" })];
    expect(compare(before, after)).toEqual([{ what: "added", key: "0/0", tag: "button", line: 0, text: "Send" }]);
  });

  it("reports something that is gone once, by its outermost element", () => {
    const before = [el(1, "0"), el(2, "0/0", { tag: "button", text: "Send" }), el(3, "0/0/0", { tag: "svg" })];
    const after = [el(1, "0")];
    expect(compare(before, after)).toEqual([{ what: "removed", key: "0/0", tag: "button", line: 0, text: "Send" }]);
  });

  it("compares an element that was made again in the same place, and does not call it new", () => {
    const before = [el(1, "0"), el(2, "0/0", { tag: "button", box: [0, 0, 36, 36] })];
    const after = [el(1, "0"), el(7, "0/0", { tag: "button", box: [0, 0, 84, 36] })];
    expect(compare(before, after)).toEqual([
      { what: "changed", key: "0/0", tag: "button", line: 0, text: "", box: { width: [36, 84] } },
    ]);
  });

  it("says when the words changed", () => {
    const before = [el(1, "0", { tag: "button", text: "Send", own: "Send" })];
    const after = [el(1, "0", { tag: "button", text: "Submit", own: "Submit" })];
    expect(compare(before, after)).toEqual([
      { what: "changed", key: "0", tag: "button", line: 0, text: "Submit", words: ["Send", "Submit"] },
    ]);
  });

  it("puts new words down to the element they are written in, not to everything around it", () => {
    // The box shows the button's words too, but they are the button's.
    const before = [el(1, "0", { text: "Send" }), el(2, "0/0", { tag: "button", text: "Send", own: "Send" })];
    const after = [el(1, "0", { text: "Submit" }), el(2, "0/0", { tag: "button", text: "Submit", own: "Submit" })];
    expect(compare(before, after).map((change) => [change.key, change.words])).toEqual([["0/0", ["Send", "Submit"]]]);
  });

  it("says when something can no longer be seen, and why", () => {
    const before = [el(1, "0", { tag: "img" })];
    const after = [el(1, "0", { tag: "img", hidden: "facing away or clipped" })];
    expect(compare(before, after)).toEqual([
      { what: "changed", key: "0", tag: "img", line: 0, text: "", hidden: ["", "facing away or clipped"] },
    ]);
  });

  it("notes an attribute that changed, apart from what is drawn", () => {
    // A tooltip is set on the element and nothing about how it is drawn differs.
    const before = [el(1, "0", { tag: "button", attrs: { type: "button" } })];
    const after = [el(1, "0", { tag: "button", attrs: { type: "button", title: "Follow Alex" } })];
    expect(compare(before, after)).toEqual([
      { what: "changed", key: "0", tag: "button", line: 0, text: "", attrs: { title: ["", "Follow Alex"] } },
    ]);
  });

  it("compares only size and place where the styles were not read", () => {
    const before = [el(1, "0", { styles: undefined, box: [0, 0, 100, 40] })];
    const after = [el(1, "0", { styles: { ...STYLES, color: "#ff0000" }, box: [0, 60, 100, 40] })];
    expect(compare(before, after)).toEqual([
      { what: "changed", key: "0", tag: "div", line: 0, text: "", box: { top: [0, 60] } },
    ]);
  });

  it("lists changes in the order the elements are drawn, with what is gone last", () => {
    const before = [el(1, "0"), el(2, "0/0", { text: "a" }), el(3, "0/1", { text: "b" })];
    const after = [el(1, "0"), el(3, "0/0", { text: "b", box: [0, 0, 50, 40] }), el(4, "0/1", { tag: "p" })];
    expect(compare(before, after).map((change) => [change.what, change.key])).toEqual([
      ["changed", "0/0"],
      ["added", "0/1"],
      ["removed", "0/0"],
    ]);
  });
});
