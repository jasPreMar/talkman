import { describe, expect, it } from "vitest";
import { compare as compareAll, Readings, stylesApart, type Change, type Facts } from "./seen";

/** What changed, without where in the old page it happened: that has tests of its own below. */
const compare = (before: Facts[], after: Facts[]): Change[] =>
  compareAll(before, after).map((change) => {
    const rest = { ...change };
    delete rest.within;
    return rest;
  });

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
    // The icon in it has no words: it is counted as a part.
    expect(compare(before, after)).toEqual([{ what: "added", key: "0/0", tag: "button", line: 0, text: "Send", wordless: 1 }]);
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

describe("which earlier reading a look is measured from", () => {
  const a = [el(1, "0")];
  const b = [el(1, "0", { box: [0, 0, 200, 40] })];
  const c = [el(1, "0", { box: [0, 0, 300, 40] })];

  it("is the latest one, unless another is asked for", () => {
    const readings = new Readings();
    expect(readings.before()).toBeNull();
    readings.keep("s1", a);
    readings.keep("s2", b);
    expect(readings.before()).toEqual({ id: "s2", facts: b });
  });

  it("is the one kept under a state's name when that is asked for", () => {
    const readings = new Readings();
    readings.keep("s1", a);
    readings.keep("s2", b);
    readings.keep("s3", c);
    expect(readings.before("s1")).toEqual({ id: "s1", facts: a });
  });

  it("falls back to the latest when the one asked for was never read or has been let go", () => {
    const readings = new Readings(2);
    readings.keep("s1", a);
    readings.keep("s2", b);
    readings.keep("s3", c);
    expect(readings.before("s1")).toEqual({ id: "s3", facts: c });
    expect(readings.before("s9")).toEqual({ id: "s3", facts: c });
  });

  it("keeps a reading that has no name only as the latest", () => {
    const readings = new Readings();
    readings.keep("s1", a);
    readings.keep(null, b);
    expect(readings.before()).toEqual({ id: null, facts: b });
    expect(readings.before("s1")).toEqual({ id: "s1", facts: a });
  });

  // The same page in a window of another size is drawn elsewhere and at other sizes, and parts
  // of it are out of view. Comparing the two would report changes nobody made.
  it("is never one read in a window of another size", () => {
    const readings = new Readings();
    readings.keep("s1", a, "384x280");
    expect(readings.before(null, "1024x768")).toBeNull();
    expect(readings.before("s1", "1024x768")).toBeNull();
    expect(readings.before("s1", "384x280")).toEqual({ id: "s1", facts: a });
  });

  it("falls back to the latest when the one asked for was read in a window of another size", () => {
    const readings = new Readings();
    readings.keep("s1", a, "384x280");
    readings.keep("s2", b, "1024x768");
    expect(readings.before("s1", "1024x768")).toEqual({ id: "s2", facts: b });
  });

  it("says which state was read last", () => {
    const readings = new Readings();
    expect(readings.latest()).toBeNull();
    readings.keep("s1", a, "384x280");
    readings.keep(null, b, "384x280");
    expect(readings.latest()).toBeNull();
    readings.keep("s2", c, "384x280");
    expect(readings.latest()).toBe("s2");
  });

  it("says what size of window the last reading was taken in", () => {
    const readings = new Readings();
    expect(readings.viewed()).toBeNull();
    readings.keep("s1", a, "0x0");
    readings.keep("s2", b, "900x700");
    expect(readings.viewed()).toBe("900x700");
  });
});

describe("elements the framework made again somewhere else", () => {
  const input = (uid: number, key: string, over: Partial<Facts> = {}) =>
    el(uid, key, { tag: "input", cls: "sr-only", attrs: { type: "file" }, box: [0, 100, 1, 1], ...over });

  it("are the same elements, moved: not something added and something removed", () => {
    // A paragraph was put in before the field, so the framework made the field again one place on.
    const before = [el(1, "0"), el(2, "0/0", { tag: "button", own: "Browse" }), input(3, "0/1")];
    const after = [
      el(1, "0"),
      el(2, "0/0", { tag: "button", own: "Browse" }),
      el(9, "0/1", { tag: "p", own: "PNG or JPG", text: "PNG or JPG" }),
      input(10, "0/2", { box: [0, 120, 1, 1] }),
    ];
    expect(compare(before, after)).toEqual([
      { what: "added", key: "0/1", tag: "p", line: 0, text: "PNG or JPG" },
      { what: "changed", key: "0/2", tag: "input", line: 0, text: "", box: { top: [100, 120] } },
    ]);
  });

  it("are matched in the order they are drawn when several look the same", () => {
    const item = (uid: number, key: string, top: number) => el(uid, key, { tag: "li", cls: "row", box: [0, top, 100, 20] });
    const before = [el(1, "0"), item(2, "0/0", 0), item(3, "0/1", 20)];
    const after = [el(1, "0"), el(7, "0/0", { tag: "h3", own: "List" }), item(8, "0/1", 30), item(9, "0/2", 50)];
    expect(compare(before, after).map((change) => [change.what, change.key, change.box?.top])).toEqual([
      ["added", "0/0", undefined],
      ["changed", "0/1", [0, 30]],
      ["changed", "0/2", [20, 50]],
    ]);
  });

  it("are not taken for each other when what they show or how they are written differs", () => {
    const before = [el(1, "0"), el(2, "0/0", { tag: "button", own: "Save", cls: "primary" })];
    const after = [el(1, "0"), el(8, "0/1", { tag: "button", own: "Cancel", cls: "primary" })];
    expect(compare(before, after).map((change) => change.what)).toEqual(["added", "removed"]);
  });
});

describe("what something new holds", () => {
  it("is listed with it, so that a new thing is known by more than its outermost element", () => {
    const before = [el(1, "0")];
    const after = [
      el(1, "0"),
      el(2, "0/0", { text: "Drop a file Browse" }),
      el(3, "0/0/0", { tag: "svg", text: "upload icon" }),
      el(4, "0/0/1", { tag: "p", own: "Drop a file", text: "Drop a file" }),
      el(5, "0/0/2", { tag: "button", own: "Browse", text: "Browse" }),
    ];
    expect(compare(before, after)).toEqual([
      {
        what: "added",
        key: "0/0",
        tag: "div",
        line: 0,
        text: "Drop a file Browse",
        holds: [
          { tag: "svg", text: "upload icon" },
          { tag: "p", text: "Drop a file" },
          { tag: "button", text: "Browse" },
        ],
      },
    ]);
  });

  it("is cut short for something large, with the rest counted", () => {
    const after = [el(1, "0"), el(2, "0/0"), ...Array.from({ length: 30 }, (_, i) => el(10 + i, `0/0/${i}`, { tag: "p", own: `Line ${i}` }))];
    const [added] = compare([el(1, "0")], after);
    expect(added.holds).toHaveLength(12);
    expect(added.more).toBe(18);
  });
});

describe("an element the framework reused for something else", () => {
  it("is the new thing, and what it used to show is still the thing that shows it now", () => {
    // A button was put in before "Today". The framework kept Today's own element for the new
    // button and made a new element for Today. To the designer a button was added.
    const before = [el(1, "0"), el(2, "0/0", { tag: "button", own: "Today", text: "Today", cls: "ghost", box: [200, 0, 60, 30] })];
    const after = [
      el(1, "0"),
      el(2, "0/0", { tag: "button", own: "New event", text: "New event", cls: "solid", box: [200, 0, 90, 30] }),
      el(9, "0/1", { tag: "button", own: "Today", text: "Today", cls: "ghost", box: [300, 0, 60, 30] }),
    ];
    expect(compare(before, after)).toEqual([
      { what: "added", key: "0/0", tag: "button", line: 0, text: "New event" },
      { what: "changed", key: "0/1", tag: "button", line: 0, text: "Today", box: { left: [200, 300] } },
    ]);
  });

  it("is still the same element when it only changed where it is", () => {
    const row = (uid: number, key: string, top: number) => el(uid, key, { tag: "li", cls: "row", own: "Row", box: [0, top, 100, 20] });
    const before = [el(1, "0"), row(2, "0/0", 0), row(3, "0/1", 20)];
    const after = [el(1, "0"), row(2, "0/0", 0), row(3, "0/1", 40)];
    expect(compare(before, after).map((change) => [change.key, change.box?.top])).toEqual([["0/1", [20, 40]]]);
  });
});

describe("an element made again that also looks a little different", () => {
  it("is still the same thing when it has the same tag and shows the same words", () => {
    // The controls were written out again with a smaller icon: a new node, new attributes, a new place.
    const icon = (uid: number, key: string, size: string, left: number) =>
      el(uid, key, { tag: "svg", text: "skip-back icon", attrs: { width: size, height: size }, box: [left, 0, Number(size), Number(size)] });
    const before = [el(1, "0"), icon(2, "0/0", "28", 100)];
    const after = [el(1, "0"), el(8, "0/0", { tag: "span" }), icon(9, "0/1", "26", 140)];
    expect(compare(before, after)).toEqual([
      { what: "added", key: "0/0", tag: "span", line: 0, text: "" },
      {
        what: "changed",
        key: "0/1",
        tag: "svg",
        line: 0,
        text: "skip-back icon",
        box: { left: [100, 140], width: [28, 26], height: [28, 26] },
        attrs: { width: ["28", "26"], height: ["28", "26"] },
      },
    ]);
  });

  it("is not matched by words when it has none: an unnamed box could be anything", () => {
    const before = [el(1, "0"), el(2, "0/0", { cls: "a" })];
    const after = [el(1, "0"), el(8, "0/0", { tag: "span" }), el(9, "0/1", { cls: "b" })];
    expect(compare(before, after).map((change) => change.what)).toEqual(["added", "added", "removed"]);
  });
});

describe("an element whose tag was changed where it stands", () => {
  it("is the same element under another tag, and what it holds is not gone", () => {
    // The page's outer <div> was made a <main>. Everything in it is still there.
    const before = [el(1, "0", { text: "My tasks Add", attrs: {} }), el(2, "0/0", { tag: "h1", own: "My tasks", text: "My tasks" })];
    const after = [
      el(7, "0", { tag: "main", text: "My tasks Add", attrs: { "aria-label": "Task list" } }),
      el(8, "0/0", { tag: "h1", own: "My tasks", text: "My tasks" }),
    ];
    expect(compare(before, after)).toEqual([
      { what: "changed", key: "0", tag: "main", line: 0, text: "My tasks Add", was: "div", attrs: { "aria-label": ["", "Task list"] } },
    ]);
  });
});

describe("the parts of something new that have no words", () => {
  it("are counted, since a bar or a line is part of what was made", () => {
    const after = [
      el(1, "0"),
      el(2, "0/0", { text: "Midnight City" }),
      el(3, "0/0/0", { tag: "p", own: "Midnight City", text: "Midnight City" }),
      el(4, "0/0/1", { cls: "bar" }),
      el(5, "0/0/1/0", { cls: "fill" }),
    ];
    const [added] = compare([el(1, "0")], after);
    expect(added.holds).toEqual([{ tag: "p", text: "Midnight City" }]);
    expect(added.wordless).toBe(2);
  });
});

describe("where in the page as it was each change happened", () => {
  it("is the element itself for one that changed, by where it was", () => {
    const before = [el(1, "0"), el(2, "0/0", { tag: "button", own: "Go", text: "Go" })];
    const after = [el(1, "0"), el(9, "0/0", { tag: "span" }), el(2, "0/1", { tag: "button", own: "Go", text: "Go", box: [0, 40, 100, 40] })];
    const changes = compareAll(before, after);
    // The button is now second among its parent's elements. It was first, and that is where it is known by.
    expect(changes.find((change) => change.tag === "button")?.within).toBe("0/0");
  });

  it("is the nearest thing around it that was already there, for something added", () => {
    const before = [el(1, "0"), el(2, "0/0", { cls: "card" })];
    const after = [el(1, "0"), el(2, "0/0", { cls: "card" }), el(8, "0/0/0", { tag: "p", own: "Hi", text: "Hi" }), el(9, "0/0/0/0", { tag: "b" })];
    expect(compareAll(before, after).map((change) => [change.what, change.within])).toEqual([["added", "0/0"]]);
  });

  it("is where it was, for something removed", () => {
    const before = [el(1, "0"), el(2, "0/0", { tag: "p", own: "Hi", text: "Hi" })];
    const after = [el(1, "0")];
    expect(compareAll(before, after).map((change) => [change.what, change.within])).toEqual([["removed", "0/0"]]);
  });

  it("is nothing for something added at the very top", () => {
    expect(compareAll([], [el(1, "0")])[0].within).toBe("");
  });
});

describe("what changed without being drawn as the page stands", () => {
  // look.ts keeps the styles for states the page is not in as one entry beside the elements.
  const states = (attrs: Record<string, string>): Facts => ({
    uid: -1,
    key: "~styles",
    tag: "style",
    line: 0,
    text: "for other states",
    own: "",
    cls: "",
    box: [0, 0, 0, 0],
    hidden: "",
    attrs,
  });

  it("is a new style for a state the page is not in, when everything is drawn as before", () => {
    const before = [el(1, "0", { tag: "button" }), states({})];
    const after = [el(1, "0", { tag: "button" }), states({ ".btn:hover": "sets #1" })];
    expect(compareAll(before, after)).toMatchObject([
      { what: "changed", tag: "style", text: "for other states", attrs: { ".btn:hover": ["", "sets #1"] } },
    ]);
  });

  it("is what an element does when its handler was written again", () => {
    const before = [el(1, "0", { tag: "button", attrs: { onClick: "does #a" } }), states({})];
    const after = [el(1, "0", { tag: "button", attrs: { onClick: "does #b" } }), states({})];
    expect(compareAll(before, after)).toMatchObject([{ what: "changed", tag: "button", attrs: { onClick: ["does #a", "does #b"] } }]);
  });

  it("is nothing when the styles for other states are as they were", () => {
    const same = { ".btn:hover": "sets #1" };
    expect(compareAll([el(1, "0"), states(same)], [el(1, "0"), states({ ...same })])).toEqual([]);
  });
});

describe("the styles that make an element look as it does", () => {
  it("are the ones a bare element of its kind does not have", () => {
    const styled = { display: "flex", "padding-left": "16px", color: "#ffffff", "font-size": "14px" };
    const bare = { display: "inline-block", "padding-left": "0px", color: "#000000", "font-size": "14px" };
    expect(stylesApart(styled, bare)).toEqual({ display: "flex", "padding-left": "16px", color: "#ffffff" });
  });

  it("leave out the colours that only follow the colour of the text", () => {
    const styled = { color: "#ffffff", "caret-color": "#ffffff", "outline-color": "#ffffff", "background-color": "#ffffff", "border-top-color": "#ff0000" };
    const bare = { color: "#000000", "caret-color": "#000000", "outline-color": "#000000", "background-color": "transparent", "border-top-color": "#000000" };
    expect(stylesApart(styled, bare)).toEqual({ color: "#ffffff", "background-color": "#ffffff", "border-top-color": "#ff0000" });
  });
});
