// What Talkman's extension adds to the page script on a page of any site.
//
// The site's code is not on this machine, so what the model changes is two files for the site (see
// pi-mode/site.ts): a stylesheet and a list of changes to elements, each found by a selector. pi sends them
// here (`event: tweaks`) each time they are written, and this puts them on the page: the stylesheet over
// the site's own, and each change in turn, having first taken back those made before. When the site draws
// its page anew and a change is lost, the changes are made again.
//
// The site's dials come with its tweaks, and are put on by dials.js.
//
// It tells pi which page this is, and sends a picture of the page as it is drawn, with the tweaks on and
// nothing of Talkman's: one element to a line, without scripts or styles, for the model to search. And what
// is pointed at is told with a selector that finds it and a few words on how it looks.
(() => {
  const talkman = window.__talkman;
  if (!talkman) return;

  /** Talkman's own elements, and DialKit's that it puts on the body: never pointed at, changed, or put in the picture. */
  const OWN = "talkman-overlay, talkman-flash, talkman-dials, .dialkit-version-overlay, .dialkit-appshot";
  const ownOf = (node) => {
    const element = node instanceof Element ? node : node?.parentElement;
    return Boolean(element && element.closest(OWN));
  };

  // What is pointed at.

  /** A class or an id that looks written by a person, not made up by a build. */
  const STABLE = /^[a-zA-Z_][\w-]*$/;
  const MADE_UP = /\d{3,}|^(css|sc|jsx|emotion|styled)-|[a-z][A-Z0-9]{4,}|__[\w-]{5,}$/;
  const stable = (name) => STABLE.test(name) && !MADE_UP.test(name) && name.length <= 40;
  const finds = (selector, element) => {
    try {
      const all = document.querySelectorAll(selector);
      return all.length === 1 && all[0] === element;
    } catch {
      return false;
    }
  };

  /** A selector that finds the element and nothing else: its id when that is the only one, else a short path of kinds and classes, from the nearest that is sure. */
  function selectorOf(element) {
    if (element.id && stable(element.id) && finds(`#${CSS.escape(element.id)}`, element)) return `#${CSS.escape(element.id)}`;
    const parts = [];
    for (let at = element; at && at !== document.documentElement; at = at.parentElement) {
      if (at !== element && at.id && stable(at.id) && finds(`#${CSS.escape(at.id)}`, at)) {
        parts.unshift(`#${CSS.escape(at.id)}`);
        break;
      }
      let part = at.tagName.toLowerCase();
      part += [...at.classList].filter(stable).slice(0, 2).map((name) => `.${CSS.escape(name)}`).join("");
      const same = at.parentElement ? [...at.parentElement.children].filter((other) => other.tagName === at.tagName) : [];
      if (same.length > 1) part += `:nth-of-type(${same.indexOf(at) + 1})`;
      parts.unshift(part);
      if (finds(parts.join(" > "), element)) return parts.join(" > ");
    }
    return parts.join(" > ");
  }

  /** A color as it is written by hand: #fff, #2563eb, or rgba() when it is see-through. Null when it cannot be seen at all. */
  function colorOf(value) {
    const found = value.match(/rgba?\(([\d.]+),?\s*([\d.]+),?\s*([\d.]+)(?:,?\s*\/?\s*([\d.]+))?\)/);
    if (!found) return value;
    const [r, g, b] = found.slice(1, 4).map(Number);
    const alpha = found[4] === undefined ? 1 : Number(found[4]);
    if (alpha === 0) return null;
    if (alpha < 1) return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    const hex = [r, g, b].map((part) => Math.round(part).toString(16).padStart(2, "0"));
    return hex.every((pair) => pair[0] === pair[1]) ? `#${hex.map((pair) => pair[0]).join("")}` : `#${hex.join("")}`;
  }
  /** Four sides as CSS writes them short. */
  /** @type {(four: string[]) => string} */
  const sides = ([top, right, bottom, left]) => (top === right && top === bottom && top === left ? top : top === bottom && right === left ? `${top} ${right}` : `${top} ${right} ${bottom} ${left}`);

  /** A few words on how an element looks: its type and colors, its padding, border and corners, and its size. */
  function lookOf(element) {
    const style = getComputedStyle(element);
    let words = `${parseFloat(style.fontSize)}px/${style.fontWeight} ${colorOf(style.color) ?? "clear"}`;
    const ground = colorOf(style.backgroundColor);
    if (ground) words += ` on ${ground}`;
    const said = [words];
    const padding = [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft];
    if (padding.some((one) => parseFloat(one))) said.push(`padding ${sides(padding)}`);
    if (parseFloat(style.borderTopWidth) && style.borderTopStyle !== "none") said.push(`border ${style.borderTopWidth} ${colorOf(style.borderTopColor) ?? "clear"}`);
    if (parseFloat(style.borderTopLeftRadius)) said.push(`radius ${style.borderTopLeftRadius}`);
    const box = element.getBoundingClientRect();
    said.push(`${Math.round(box.width)}×${Math.round(box.height)}`);
    return said.join(", ");
  }

  talkman.extra = (element) => (ownOf(element) ? {} : { select: selectorOf(element), look: lookOf(element) });

  // What the page is watched for. What this does to the page itself is not news to it.

  let watching = null;
  /** Does something to the page without hearing of it. */
  function quietly(fn) {
    try {
      return fn();
    } finally {
      watching?.takeRecords();
    }
  }

  /** The page's path, on its root, for a rule meant for one page of the site. */
  const markPath = () => {
    if (document.documentElement.getAttribute("data-talkman-path") !== location.pathname) quietly(() => document.documentElement.setAttribute("data-talkman-path", location.pathname));
  };
  markPath();

  // The tweaks.

  const sheet = new CSSStyleSheet();
  const adopt = () => {
    if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  };
  /** HTML as nodes, never run. */
  function nodesOf(html) {
    const holder = document.createElement("template");
    holder.innerHTML = String(html);
    return [...holder.content.childNodes];
  }

  /** Makes one change to one element. Gives how to take it back, and how to tell it still holds. */
  function change(element, one) {
    if (typeof one.text === "string") {
      const kids = [...element.childNodes];
      element.textContent = one.text;
      return { undo: () => element.replaceChildren(...kids), holds: () => element.isConnected && element.textContent === one.text, nodes: [element] };
    }
    if (typeof one.html === "string") {
      const kids = [...element.childNodes];
      element.replaceChildren(...nodesOf(one.html));
      const made = element.innerHTML;
      return { undo: () => element.replaceChildren(...kids), holds: () => element.isConnected && element.innerHTML === made, nodes: [element] };
    }
    if (one.attrs && typeof one.attrs === "object") {
      const before = {};
      for (const [name, value] of Object.entries(one.attrs)) {
        try {
          before[name] = element.getAttribute(name);
          if (value === null) element.removeAttribute(name);
          else element.setAttribute(name, String(value));
        } catch {
          delete before[name];
        }
      }
      return {
        undo: () => {
          for (const [name, value] of Object.entries(before)) value === null ? element.removeAttribute(name) : element.setAttribute(name, value);
        },
        holds: () => element.isConnected && Object.keys(before).every((name) => element.getAttribute(name) === (one.attrs[name] === null ? null : String(one.attrs[name]))),
        nodes: [element],
      };
    }
    if (one.remove === true) {
      const parent = element.parentNode;
      const next = element.nextSibling;
      const was = element.outerHTML;
      element.remove();
      return {
        undo: () => parent.insertBefore(element, next && next.parentNode === parent ? next : null),
        // The site may draw the same element again.
        holds: () => !element.isConnected && document.querySelector(one.select)?.outerHTML !== was,
        nodes: [],
      };
    }
    if (typeof one.add === "string") {
      const nodes = nodesOf(one.add);
      for (const node of nodes) if (node instanceof Element) node.setAttribute("data-talkman-added", "");
      const where = { before: "before", after: "after", first: "prepend" }[one.where] ?? "append";
      element[where](...nodes);
      return { undo: () => nodes.forEach((node) => node.remove()), holds: () => nodes.every((node) => node.isConnected), nodes: nodes.filter((node) => node instanceof Element) };
    }
    return null;
  }

  /** The changes made, each with how to take it back, in the order made. */
  let made = [];
  function undoAll() {
    for (const one of made.reverse()) {
      try {
        one.undo();
      } catch {}
    }
    made = [];
  }
  /** Takes back every change made, and makes all of these. */
  function applyAll(changes) {
    quietly(() => {
      undoAll();
      for (const one of changes) {
        if (!one || typeof one !== "object" || typeof one.select !== "string") continue;
        if (typeof one.path === "string" && one.path !== location.pathname) continue;
        let targets;
        try {
          targets = one.all ? [...document.querySelectorAll(one.select)] : [document.querySelector(one.select)].filter(Boolean);
        } catch {
          continue;
        }
        for (const element of targets.filter((target) => !ownOf(target))) {
          try {
            const done = change(element, one);
            if (done) made.push({ ...done, said: JSON.stringify(one) });
          } catch {}
        }
      }
    });
  }

  /** The site's tweaks last put on, and whether any have been since the page was loaded. */
  let shown = { css: null, changes: [] };
  let first = true;

  /** Puts a site's tweaks on the page. After the first time, what is new or different is shown for a moment. */
  function put(tweaks) {
    const rulesBefore = new Set([...sheet.cssRules].map((rule) => rule.cssText));
    const changesBefore = new Set(shown.changes.map((one) => JSON.stringify(one)));
    if (tweaks.css !== shown.css) sheet.replaceSync(tweaks.css);
    adopt();
    applyAll(Array.isArray(tweaks.changes) ? tweaks.changes : []);
    // The site's dials: their variables, and DialKit's panel for them (dials.js).
    talkman.putDials?.(tweaks.dials);
    shown = { css: tweaks.css, changes: Array.isArray(tweaks.changes) ? tweaks.changes : [] };
    if (!first) {
      const flashed = new Set();
      for (const rule of sheet.cssRules) {
        const selector = /** @type {CSSStyleRule} */ (rule).selectorText;
        if (rulesBefore.has(rule.cssText) || !selector) continue;
        try {
          for (const element of document.querySelectorAll(selector)) flashed.add(element);
        } catch {}
      }
      for (const one of made) if (!changesBefore.has(one.said)) for (const element of one.nodes) flashed.add(element);
      flash([...flashed].filter((element) => !ownOf(element)).slice(0, 50));
    }
    first = false;
    soon();
  }

  /** A green outline, a moment long, on what has just changed. */
  function flash(elements) {
    if (!elements.length) return;
    quietly(() => {
      const host = document.createElement("talkman-flash");
      const root = host.attachShadow({ mode: "open" });
      for (const element of elements) {
        const box = element.getBoundingClientRect();
        if (!box.width && !box.height) continue;
        const ring = document.createElement("div");
        ring.style.cssText = `position:fixed;left:${box.left - 2}px;top:${box.top - 2}px;width:${box.width + 4}px;height:${box.height + 4}px;border:2px solid oklch(0.627 0.17 149.2);border-radius:4px;box-sizing:border-box;pointer-events:none;z-index:2147483646;transition:opacity 300ms;`;
        root.appendChild(ring);
      }
      document.documentElement.appendChild(host);
      setTimeout(() => {
        for (const ring of /** @type {HTMLCollectionOf<HTMLElement>} */ (root.children)) ring.style.opacity = "0";
      }, 400);
      setTimeout(() => quietly(() => host.remove()), 700);
    });
  }

  // The picture of the page.

  const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
  /** What is kept without what is in it. */
  const HOLLOW = new Set(["script", "style", "noscript", "template", "svg", "iframe", "canvas"]);
  const MOST_VALUE = 200;
  const MOST_TEXT = 300;
  /** The most letters of the picture: pi cuts it there too. */
  const MOST_PICTURE = 1_500_000;
  const escaped = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const wordsOf = (text) => {
    const line = text.replace(/\s+/g, " ").trim();
    return line.length > MOST_TEXT ? `${line.slice(0, MOST_TEXT)}…` : line;
  };
  const attributesOf = (element) =>
    [...element.attributes]
      .map(({ name, value }) => {
        const kept = value.startsWith("data:") || value.length > MOST_VALUE ? `${value.slice(0, 40)}…` : value;
        return ` ${name}="${kept.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`;
      })
      .join("");

  /** The page as it is drawn now, one element to a line. */
  function picture() {
    const lines = [`<!-- ${location.href} as the browser draws it, with this site's tweaks on. Talkman writes this file again as the page changes: editing it changes nothing. -->`];
    let size = lines[0].length;
    let cut = false;
    const put = (depth, line) => {
      if (cut) return;
      const indented = `${"  ".repeat(depth)}${line}`;
      if (size + indented.length > MOST_PICTURE) return void (cut = true);
      lines.push(indented);
      size += indented.length + 1;
    };
    const counted = (node) => (node.nodeType === Node.ELEMENT_NODE && !node.matches(OWN)) || (node.nodeType === Node.TEXT_NODE && node.data.trim());
    const walk = (node, depth) => {
      if (cut) return;
      if (node.nodeType === Node.TEXT_NODE) return void (wordsOf(node.data) && put(depth, escaped(wordsOf(node.data))));
      if (node.nodeType !== Node.ELEMENT_NODE || node.matches(OWN)) return;
      const tag = node.tagName.toLowerCase();
      const open = `<${tag}${attributesOf(node)}>`;
      if (VOID.has(tag)) return put(depth, open);
      const kids = HOLLOW.has(tag) ? [] : [...node.childNodes].filter(counted);
      if (!kids.length) return put(depth, `${open}</${tag}>`);
      if (kids.length === 1 && kids[0].nodeType === Node.TEXT_NODE && wordsOf(kids[0].data).length <= 120) return put(depth, `${open}${escaped(wordsOf(kids[0].data))}</${tag}>`);
      put(depth, open);
      for (const kid of kids) walk(kid, depth + 1);
      put(depth, `</${tag}>`);
    };
    walk(document.documentElement, 0);
    if (cut) lines.push("<!-- The page goes on: it was cut here, for being too long. -->");
    return `${lines.join("\n")}\n`;
  }

  // Telling pi.

  /** The site's name as pi knows it, once pi has said, and every site's tweaks last sent. */
  let host = null;
  const latest = new Map();
  let toldAt = 0;
  /** Tells pi which page this is, with its picture. pi answers with the site's name and sends its tweaks. */
  async function tell() {
    if (!talkman.state) return;
    toldAt = Date.now();
    const answer = /** @type {{ host?: unknown } | null} */ (await talkman.post("/site", { url: location.href, html: picture() }));
    if (!answer || typeof answer.host !== "string") return;
    const was = host;
    host = answer.host;
    if (host !== was && latest.has(host)) put(latest.get(host));
  }
  /** Tells pi again once the page has been still for a moment, and not more often than every few seconds, while the page is seen. */
  const STILL = 1000;
  const AT_MOST = 3000;
  let waiting;
  function soon() {
    clearTimeout(waiting);
    waiting = setTimeout(function again() {
      if (document.visibilityState !== "visible") return;
      const wait = AT_MOST - (Date.now() - toldAt);
      if (wait > 0) waiting = setTimeout(again, wait);
      else tell();
    }, STILL);
  }

  talkman.on("tweaks", (event) => {
    let tweaks;
    try {
      tweaks = JSON.parse(event.data);
    } catch {
      return;
    }
    if (!tweaks || typeof tweaks.host !== "string") return;
    latest.set(tweaks.host, tweaks);
    if (tweaks.host === host) put(tweaks);
  });

  // Told as soon as this page has a pi, and each time it is turned to.
  let had = false;
  talkman.follow((state) => {
    if (state && !had) tell();
    had = Boolean(state);
  });
  addEventListener("focus", () => tell());

  // The extension's button in Chrome's toolbar: put away, Talkman starts again; on, it does what the X does
  // with the toolbar open. With no pi for this page there is nothing to do.
  chrome.runtime.onMessage.addListener((message, sender) => {
    if (sender.id !== chrome.runtime.id || message?.talkman !== "button") return;
    const state = talkman.state;
    if (!state) return;
    talkman.say(state.resting ? "start" : state.working ? "stop" : "end");
  });
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && tell());

  // A site that changes its page without loading another: the page's own address is looked at every second.
  let address = location.href;
  setInterval(() => {
    if (location.href === address) return;
    address = location.href;
    markPath();
    if (shown.css !== null) applyAll(shown.changes);
    tell();
  }, 1000);

  // When the site draws anew, a change it lost is made again, and pi is sent the page as it now is.
  let checking;
  let checkedAt = 0;
  function check() {
    clearTimeout(checking);
    checking = setTimeout(() => {
      checkedAt = Date.now();
      markPath();
      if (shown.css !== null) adopt();
      if (made.some((one) => !one.holds())) applyAll(shown.changes);
    }, Math.max(150, 500 - (Date.now() - checkedAt)));
  }
  const ours = (node) => ownOf(node) || (node instanceof Element && node.matches(OWN));
  watching = new MutationObserver((records) => {
    const theirs = records.some((record) => {
      if (ours(record.target)) return false;
      if (record.type !== "childList") return true;
      return [...record.addedNodes, ...record.removedNodes].some((node) => !ours(node));
    });
    if (!theirs) return;
    check();
    soon();
  });
  watching.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
})();
