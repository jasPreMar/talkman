// Twenty small asks a designer might say, each with a check that runs in the page
// afterwards. A check finds things by what they are (the heading, the button
// that says X), never by class name, so it holds however the change was made.
//
// `check` is the body of a function `(h) => boolean`, run in the browser, where
// `h` holds the helpers in `helpers` below.

export const helpers = `({
  $: (selector) => document.querySelector(selector),
  all: (selector) => [...document.querySelectorAll(selector)],
  text: (tag, words) => [...document.querySelectorAll(tag)].find((el) => el.textContent.trim().toLowerCase() === words.toLowerCase()),
  has: (tag, words) => [...document.querySelectorAll(tag)].filter((el) => el.textContent.toLowerCase().includes(words.toLowerCase())),
  css: (el, prop) => (el ? getComputedStyle(el)[prop] : ""),
  px: (el, prop) => (el ? parseFloat(getComputedStyle(el)[prop]) || 0 : 0),
  rgb: (el, prop) => ((el ? getComputedStyle(el)[prop] : "").match(/[\\d.]+/g) || []).map(Number),
  box: (el) => (el ? el.getBoundingClientRect() : { top: 0, left: 0, width: 0, height: 0, bottom: 0 }),
  // The box around a card: the nearest ancestor of its title that has a border or its own background.
  card: (title) => {
    let el = title;
    while (el && el.parentElement && el.parentElement.id !== "root") {
      el = el.parentElement;
      const s = getComputedStyle(el);
      if (parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderRadius) > 0) return el;
    }
    return title ? title.parentElement : null;
  },
  blue: (c) => c.length >= 3 && c[2] > 110 && c[2] > c[0] + 40 && c[2] >= c[1],
  gray: (c) => c.length >= 3 && Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]) < 18,
  light: (c) => (c[0] + c[1] + c[2]) / 3,
  clear: (c) => c.length === 4 && c[3] === 0,
})`;

const feature = (title) => `h.card(h.text("h3", "${title}"))`;
const plan = (name) => `h.card(h.has("h3", "${name}").find((el) => el.textContent.trim().toLowerCase().startsWith("${name.toLowerCase()}")))`;
const button = (words) => `h.text("button", "${words}") || h.text("a", "${words}")`;

export const asks = [
  { say: "Make the main heading blue.", check: `return h.blue(h.rgb(h.$("h1"), "color"))` },
  { say: "Make the Get started button fully rounded, like a pill.", check: `const b = ${button("Get started")}; return h.px(b, "borderTopLeftRadius") >= h.box(b).height / 2 - 1` },
  { say: "Make the heading bigger.", check: `return h.px(h.$("h1"), "fontSize") > 50` },
  { say: "Remove the footer.", check: `return !h.has("*", "Made for people who write").some((el) => h.box(el).height > 0)` },
  { say: "Change the Get started button to say Try it free.", check: `return !!(${button("Try it free")}) && !(${button("Get started")})` },
  { say: "Give the feature cards a light gray background.", check: `const c = h.rgb(${feature("Write anywhere")}, "backgroundColor"); return !h.clear(c) && h.gray(c) && h.light(c) > 195 && h.light(c) < 252` },
  { say: "Center the hero text.", check: `const b = h.box(h.$("h1")); const mid = b.left + b.width / 2; return h.css(h.$("h1"), "textAlign") === "center" && Math.abs(mid - innerWidth / 2) < innerWidth * 0.08` },
  { say: "Make the Pro card stand out with a dark background and white text.", check: `const card = ${plan("Pro")}; const t = h.has("h3", "Pro")[0]; return h.light(h.rgb(card, "backgroundColor")) < 90 && h.light(h.rgb(t, "color")) > 200 && h.light(h.rgb(${plan("Free")}, "backgroundColor")) > 200` },
  { say: "Add a third pricing card called Team at 29 dollars a month.", check: `const t = h.has("h3", "Team")[0]; return !!t && h.card(t).textContent.includes("29") && h.has("h3", "Free").length === 1 && h.has("h3", "Pro").length >= 1` },
  { say: "Stack the three feature cards in a single column.", check: `const a = h.box(${feature("Write anywhere")}), b = h.box(${feature("Works offline")}), c = h.box(${feature("Share a page")}); return Math.abs(a.left - b.left) < 2 && Math.abs(b.left - c.left) < 2 && b.top >= a.bottom - 1 && c.top >= b.bottom - 1` },
  { say: "Make the nav links uppercase and smaller.", check: `const a = h.text("a", "Features") || h.text("a", "FEATURES"); return h.css(a, "textTransform") === "uppercase" && h.px(a, "fontSize") < 15` },
  { say: "Add more space between the hero and the feature cards.", check: `const hero = h.box(${button("Get started")}).bottom; return h.box(${feature("Write anywhere")}).top - hero > 80` },
  { say: "Make the See how it works button an outline button with a blue border.", check: `const b = ${button("See how it works")}; const bg = h.rgb(b, "backgroundColor"); return h.px(b, "borderTopWidth") >= 1 && h.css(b, "borderTopStyle") !== "none" && h.blue(h.rgb(b, "borderTopColor")) && (h.clear(bg) || h.light(bg) > 245)` },
  { say: "Remove the Works offline card.", check: `return !h.text("h3", "Works offline") && !!h.text("h3", "Write anywhere") && !!h.text("h3", "Share a page")` },
  { say: "Add a small badge that says New next to the Pro title.", check: `const card = ${plan("Pro")}; return !!card && [...card.querySelectorAll("*")].some((el) => el.children.length === 0 && el.textContent.trim().toLowerCase() === "new" && el.tagName !== "H3" && h.box(el).width > 0) && h.has("h3", "Pro").length === 1` },
  { say: "Make the subtitle a lighter gray.", check: `const c = h.rgb(h.has("p", "fast, quiet place")[0], "color"); return h.gray(c) && h.light(c) > 95 && h.light(c) < 215` },
  { say: "Make the prices much larger and bold.", check: `const p = h.text("*", "$8"); return h.px(p, "fontSize") >= 36 && Number(h.css(p, "fontWeight")) >= 600` },
  { say: "Add a thin line under the nav.", check: `const n = h.$("nav"); const next = n && n.nextElementSibling; return h.px(n, "borderBottomWidth") >= 1 || h.css(n, "boxShadow") !== "none" || (!!next && h.box(next).height > 0 && h.box(next).height <= 2)` },
  { say: "Round the corners of the feature cards a lot more.", check: `return h.px(${feature("Write anywhere")}, "borderTopLeftRadius") >= 14` },
  { say: "Give the hero a soft gradient background from light blue to white.", check: `let el = h.$("h1"); while (el && el.id !== "root") { if (h.css(el, "backgroundImage").includes("gradient")) return true; el = el.parentElement; } return false` },
];
