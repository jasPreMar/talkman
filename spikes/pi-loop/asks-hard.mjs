// The harder round: the same page, now split over component files, a stylesheet
// and a content file. Twenty asks of the kinds that went wrong in real sessions:
//
//   component  the change lives in a component's own file
//   styles     the change lives in the stylesheet
//   content    the change lives in the content file
//   pointing   "this", with the element the designer pointed at
//   vague      no exact target: the check is that the named part changed and nothing else did
//
// A check is the body of `(h) => boolean`, run in the page (helpers in asks.mjs).
// A `region` is an expression for one element: that part must change and the rest must not.

const feature = (title) => `h.card(h.text("h3", "${title}"))`;
const plan = (name) => `h.card(h.text("h3", "${name}") || h.has("h3", "${name}")[0])`;
const price = (amount) => `h.text("p", "${amount}") || h.text("span", "${amount}") || h.text("div", "${amount}")`;
const purple = (c) => `(${c}[0] > 80 && ${c}[2] > 120 && ${c}[1] < ${c}[0] && ${c}[1] < ${c}[2] - 40)`;

export const asks = [
  // -- lives in a component's file
  { kind: "component", say: "Make the plan buttons full width.", check: `const c = ${plan("Pro")}; const b = h.text("button", "Go Pro"); return h.box(b).width >= h.box(c).width * 0.8` },
  { kind: "component", say: "Put the price above the plan name.", check: `const c = ${plan("Pro")}; return h.box(${price("$8")}).top < h.box(h.text("h3", "Pro") || h.has("h3", "Pro")[0]).top && !!c` },
  { kind: "component", say: "Make the logo purple.", check: `const c = h.rgb(h.text("span", "Lumen") || h.text("a", "Lumen") || h.text("div", "Lumen"), "color"); return ${purple("c")}` },
  { kind: "component", say: "Change the footer to say Made with care in Lisbon.", check: `return h.has("footer", "Made with care in Lisbon").length === 1 && h.has("footer", "people who write").length === 0` },
  { kind: "component", say: "Make the feature titles bold and a bit larger.", check: `const t = h.text("h3", "Write anywhere"); return h.px(t, "fontSize") > 17 && Number(h.css(t, "fontWeight")) >= 700 && h.px(h.text("h3", "Pro"), "fontSize") === 17` },
  { kind: "component", say: "Add a Most popular label on the Pro card only.", check: `return ${plan("Pro")}.textContent.toLowerCase().includes("most popular") && !${plan("Free")}.textContent.toLowerCase().includes("most popular")` },
  { kind: "component", say: "Make the headline say Write it down. Find it later.", check: `return h.$("h1").textContent.trim().replace(/\\s+/g, " ") === "Write it down. Find it later."` },

  // -- lives in the stylesheet
  { kind: "styles", say: "Make the page background a warm off-white.", check: `let el = h.$("h1"); let c = []; while (el) { c = h.rgb(el, "backgroundColor"); if (c.length && !h.clear(c)) break; el = el.parentElement; } return h.light(c) > 232 && h.light(c) < 254 && c[0] >= c[2]` },
  { kind: "styles", say: "Make every button pill-shaped.", check: `return h.all("button").length >= 4 && h.all("button").every((b) => h.px(b, "borderTopLeftRadius") >= h.box(b).height / 2 - 1)` },
  { kind: "styles", say: "Put more space between the feature cards.", check: `const a = h.box(${feature("Write anywhere")}), b = h.box(${feature("Works offline")}); return b.left - (a.left + a.width) > 26` },
  { kind: "styles", say: "Use a serif font for the headings.", check: `const f = h.css(h.$("h1"), "fontFamily").toLowerCase(); return /georgia|times|garamond|playfair|merriweather|lora|baskerville|palatino|(^|,\\s*)serif/.test(f) && !/georgia|times|garamond|(^|,\\s*)serif/.test(h.css(h.$(".subtitle") || h.has("p", "fast, quiet")[0], "fontFamily").toLowerCase())` },

  // -- lives in the content file
  { kind: "content", say: "Change the Pro price to 12 dollars.", check: `const c = ${plan("Pro")}.textContent; return c.includes("$12") && !c.includes("$8") && ${plan("Free")}.textContent.includes("$0")` },
  { kind: "content", say: "Add a fourth feature card about search.", check: `const cards = h.all("h3").filter((t) => !["Free", "Pro"].includes(t.textContent.trim())); return cards.length === 4 && cards.some((t) => /search|find/i.test(h.card(t).textContent)) && h.box(h.card(cards[3])).width > 0` },
  { kind: "content", say: "Put the Pro plan first.", check: `const a = h.box(${plan("Pro")}), b = h.box(${plan("Free")}); return a.left < b.left || a.top < b.top` },

  // -- "this", with what was pointed at
  { kind: "pointing", say: "Make this blue.", point: { tag: "p", text: "$8", by: ["PricingCard", "App"] }, check: `return h.blue(h.rgb(${price("$8")}, "color")) && !h.blue(h.rgb(${price("$0")}, "color"))` },
  { kind: "pointing", say: "Remove this.", point: { tag: "a", text: "Pricing", by: ["Nav", "App"] }, check: `const links = h.all("nav a").map((a) => a.textContent.trim()); return !links.includes("Pricing") && links.includes("Features") && links.includes("Sign in")` },
  { kind: "pointing", say: "Make this bigger.", point: { tag: "p", text: "Lumen is a fast, quiet place to write things down and find them again.", cls: "subtitle", by: ["Hero", "App"] }, check: `return h.px(h.has("p", "fast, quiet place")[0], "fontSize") > 18 && h.px(h.$("h1"), "fontSize") === 48` },
  { kind: "pointing", say: "Make this one dark.", point: { tag: "div", text: "Free $0 100 notes One device Start free", by: ["PricingCard", "App"] }, check: `return h.light(h.rgb(${plan("Free")}, "backgroundColor")) < 90 && h.light(h.rgb(${plan("Pro")}, "backgroundColor")) > 200` },

  // -- vague: that part changes, the rest does not
  { kind: "vague", say: "Make the hero feel more premium.", region: `h.$("h1").closest("section") || h.$("h1").parentElement` },
  { kind: "vague", say: "The pricing section looks cramped, give it more room.", region: `(h.text("h3", "Pro") || h.has("h3", "Pro")[0]).closest("section")` },
];
