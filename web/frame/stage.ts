// The stage: how the design sits inside the frame.
//
// "fill" leaves the frame to the design, which is right for a page or an app.
// "fit" shows the design at its natural size, centred on a plain surface, the
// way a component is looked at on its own: a button is a button, not a button
// in a page. When it is larger than the frame, the frame scrolls.

export type StageLayout = "fill" | "fit";

type Post = (message: Record<string, unknown>) => void;

export function setupStage(root: HTMLElement, post: Post) {
  const style = document.createElement("style");
  style.textContent = `
    html[data-talkman-stage="fit"], html[data-talkman-stage="fit"] body { background: var(--talkman-surface, #fff); }
    html[data-talkman-stage="fit"] body {
      display: grid; box-sizing: border-box;
      /* Grows with the design, so a large one scrolls in both directions and is never cut off. */
      width: max-content; min-width: 100vw; min-height: 100vh;
      /* Room for Talkman's own controls, which float over the top and bottom. */
      padding: 64px 32px 96px;
    }
    /* The design sits in the middle at its own size, in a container as wide as the stage.
       The container must have a width of its own: a design that asks for a share of what
       holds it ("100%", with or without a maximum) then gets what it would get on a page.
       Were the container shrunk to fit the design, that share would be a share of the
       design's own content, and the design would never grow. Its height is left to the
       design, as a page's is. */
    html[data-talkman-stage="fit"] #root {
      display: grid; justify-items: center; align-content: center; min-width: 0; min-height: 0;
    }
  `;
  document.head.appendChild(style);

  let told = "";
  const measure = () => {
    const first = root.firstElementChild;
    const rect = (first ?? root).getBoundingClientRect();
    // A design that asks for the full height of the viewport is a page, not a
    // component, and wants the whole frame.
    let page = false;
    if (first) {
      const minHeight = parseFloat(getComputedStyle(first).minHeight) || 0;
      page = Math.abs(minHeight - window.innerHeight) < 1.5 || Math.abs(rect.height - window.innerHeight) < 1.5;
    }
    const size = { width: Math.round(rect.width * 10) / 10, height: Math.round(rect.height * 10) / 10, page };
    const key = JSON.stringify(size);
    if (key === told) return;
    told = key;
    post({ type: "size", ...size });
  };

  new ResizeObserver(measure).observe(root);
  window.addEventListener("resize", measure);

  return {
    set(layout: StageLayout, surface: string) {
      document.documentElement.setAttribute("data-talkman-stage", layout);
      document.documentElement.style.setProperty("--talkman-surface", surface);
      requestAnimationFrame(measure);
    },
    /** The design changed: its size may have too. */
    measure() {
      requestAnimationFrame(() => requestAnimationFrame(measure));
    },
  };
}
