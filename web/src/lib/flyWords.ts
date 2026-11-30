// Spoken words leave the pointer and fly into the toolbar.
//
// When the designer talks while pointing at something, each word they say
// appears at the pointer and is drawn into the toolbar: it drifts for a moment,
// then gathers speed and wisps away. It shows, without any box on the design,
// that what they are pointing at is going along with their words.

type Point = { x: number; y: number };

const TILT_DEG = 14;
const STAGGER_MS = 70;
/** Faint, but readable while it hangs at the pointer. */
const PEAK = 0.6;

const spread = (amount: number) => (Math.random() * 2 - 1) * amount;

export function flyWords(layer: HTMLElement, words: string[], from: Point, to: Point) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  words.forEach((word, index) => {
    const element = document.createElement("span");
    element.textContent = word;
    element.style.cssText =
      "position:absolute;left:0;top:0;white-space:nowrap;pointer-events:none;will-change:transform,opacity;" +
      "font:italic 15px/1 var(--font-serif);color:#fff;transform-origin:center;";
    layer.appendChild(element);

    // Start just off the pointer's tip, each word in a slightly different place and at its own tilt.
    const x = from.x + 14 + spread(10);
    const y = from.y - 8 + spread(10);
    const tilt = spread(TILT_DEG);
    const at = (px: number, py: number, deg: number, scale: number) =>
      `translate(${px}px, ${py}px) translate(-50%, -50%) rotate(${deg}deg) scale(${scale})`;

    const animation = element.animate(
      [
        // It appears where it was said and hangs there long enough to be read...
        { transform: at(x, y, tilt, 1), opacity: 0, easing: "ease-out" },
        { transform: at(x + (to.x - x) * 0.02, y + (to.y - y) * 0.02 - 5, tilt, 1), opacity: PEAK, offset: 0.15 },
        // ...then it is pulled in, faster and faster, and fades as it arrives.
        {
          transform: at(x + (to.x - x) * 0.06, y + (to.y - y) * 0.06 - 8, tilt, 1),
          opacity: PEAK,
          offset: 0.42,
          easing: "cubic-bezier(0.7, 0, 1, 0.5)",
        },
        { transform: at(to.x, to.y, tilt + spread(24), 0.5), opacity: 0 },
      ],
      { duration: 1000 + Math.random() * 250, delay: index * STAGGER_MS, fill: "both" },
    );
    animation.onfinish = () => element.remove();
    animation.oncancel = () => element.remove();
  });
}
