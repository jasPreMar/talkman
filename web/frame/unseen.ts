// What a change can do that is not drawn as the page stands: what an element does when it is
// clicked or typed in, and how things look in a state the page is not in (hovered, focused,
// in a window of another size). The page cannot draw these to compare them. It can tell that
// they changed, which is enough to know that an edit which draws the same did something.
//
// Nothing here says which handlers or which states matter. Whatever is there is given a mark,
// and a mark that differs between two readings is a change.

/** A short mark for a piece of text: the same for the same text, and almost surely another for another. */
function markOf(text: string): string {
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return (hash >>> 0).toString(36);
}

/**
 * The handlers React has put on an element, each with a mark of its code. React keeps an
 * element's props on the element itself, under a name that starts the same way everywhere.
 */
export function handlersOf(element: object): Record<string, string> {
  const handlers: Record<string, string> = {};
  for (const key of Object.keys(element)) {
    if (!key.startsWith("__reactProps$")) continue;
    const props = (element as Record<string, unknown>)[key];
    if (!props || typeof props !== "object") continue;
    for (const [name, value] of Object.entries(props)) {
      if (typeof value === "function") handlers[name] = `does #${markOf(String(value))}`;
    }
  }
  return handlers;
}

/** As much of a style rule, or of a group of them, as is read here. */
type RuleLike = {
  selectorText?: string;
  cssText?: string;
  style?: { length: number };
  media?: { mediaText: string };
  cssRules?: Iterable<unknown>;
  constructor?: { name?: string };
};

const MAX_IDLE_RULES = 400;

/**
 * The style rules that apply to nothing as the page stands, each with a mark of what it sets:
 * rules for a state no element is in, for a window of another size, for something that is not
 * on the page now. `applies` says whether a selector matches anything now, and `matches`
 * whether a media condition holds now.
 */
export function idleRules(
  sheets: Iterable<{ cssRules: Iterable<unknown> }>,
  applies: (selector: string) => boolean,
  matches: (media: string) => boolean,
): Record<string, string> {
  const idle: Record<string, string> = {};
  let kept = 0;
  const keep = (name: string, text: string) => {
    if (kept >= MAX_IDLE_RULES) return;
    const key = name.replace(/\s+/g, " ").trim().slice(0, 120);
    if (!(key in idle)) kept += 1;
    idle[key] = `sets #${markOf(`${idle[key] ?? ""}${text}`)}`;
  };

  const walk = (rules: Iterable<unknown>, parent: string, off: boolean, when: string) => {
    for (const raw of rules) {
      const rule = raw as RuleLike;
      if (typeof rule.selectorText === "string") {
        // A rule written inside another stands for the outer one's selector with its own added.
        const selector = !parent
          ? rule.selectorText
          : rule.selectorText.includes("&")
            ? rule.selectorText.replaceAll("&", parent)
            : `${parent} ${rule.selectorText}`;
        let here = off;
        if (!here) {
          try {
            here = !applies(selector);
          } catch {
            here = true; // not a selector an element can match: a part of one, say
          }
        }
        if (here && rule.style && rule.style.length > 0) keep(`${when}${selector}`, rule.cssText ?? "");
        if (rule.cssRules) walk(rule.cssRules, selector, here, when);
      } else if (rule.cssRules) {
        // A group: for a kind of window, a container of some size, a layer.
        const media = rule.media?.mediaText;
        const container = /container/i.test(rule.constructor?.name ?? "");
        const closed = media !== undefined ? !matches(media) : container;
        walk(rule.cssRules, parent, off || closed, closed ? `${when}@${media ?? "container"} ` : when);
      } else if (parent && off && rule.style && rule.style.length > 0) {
        // What a rule sets, written inside a condition inside that rule.
        keep(`${when}${parent}`, rule.cssText ?? "");
      }
    }
  };

  for (const sheet of sheets) {
    try {
      walk(sheet.cssRules, "", false, "");
    } catch {
      // A sheet from somewhere else may not be read. What it holds is not this design's doing.
    }
  }
  return idle;
}
