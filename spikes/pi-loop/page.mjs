// How the runner reads the page: what it looks like, and one part of it against the rest.
import { helpers } from "./asks.mjs";

const STYLES = `["color","backgroundColor","backgroundImage","fontSize","fontWeight","fontFamily","textAlign","textTransform","letterSpacing","borderRadius","borderTopWidth","borderBottomWidth","borderTopColor","boxShadow","opacity","display","paddingTop","paddingLeft","gap"]`;
const SEEN = `
  const props = ${STYLES};
  const own = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent.trim()).join(" ");
  const look = (el) => { const s = getComputedStyle(el); return [el.tagName, own(el), ...props.map((p) => s[p])].join("|"); };
  const place = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(","); };
  const root = document.getElementById("root");
  const all = [...root.querySelectorAll("*")].filter((el) => el.tagName !== "STYLE");
`;
// What the page looks like, as text: every element's place, words and the styles a designer would notice.
export const SNAPSHOT = `(() => { ${SEEN}
  const overlay = document.querySelector("vite-error-overlay");
  return { look: all.map((el) => look(el) + "@" + place(el)).join("\\n"), blank: all.length === 0, error: overlay ? (overlay.shadowRoot?.querySelector(".message-body")?.textContent || "the build failed").slice(0, 400) : "" };
})()`;
// One part of the page against the rest of it, by look only: where things sit may shift when a part grows.
export const PARTS = (region) => `(() => { ${SEEN}
  const h = ${helpers};
  let part = null; try { part = ${region}; } catch {}
  if (!part) return null;
  // What holds the part (the page's own wrappers) is neither inside it nor "the rest".
  return { inside: all.filter((el) => part.contains(el)).map(look).join("\\n"), outside: all.filter((el) => !part.contains(el) && !el.contains(part)).map(look).join("\\n") };
})()`;

