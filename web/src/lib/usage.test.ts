import { describe, expect, it } from "vitest";
import type { Gauge, Usage } from "./protocol";
import { aiming, arc, fullest, highest, inside, placeSubmenu, tone } from "./usage";

function gauge(id: string, used: number): Gauge {
  return { id, label: id.toUpperCase(), used, amount: `${used} of 100`, span: "last minute", own: true };
}

/** The limits of the models in use, in the agent's order, with these figures. */
function usage(figures: Record<string, number>, credits: Usage["credits"] = { out: false, used: null }): Usage {
  return { gauges: Object.entries(figures).map(([id, used]) => gauge(id, used)), credits, link: "https://example.test/usage" };
}

describe("the one figure the toolbar shows", () => {
  it("is nothing before the agent has said anything", () => {
    expect(highest(null)).toEqual({ percent: 0, of: null });
  });

  it("is zero, and of nothing, when nothing is in use", () => {
    expect(highest(usage({ requests: 0, tokens: 0, stt: 0 }))).toEqual({ percent: 0, of: null });
  });

  it("is the fullest of the limits", () => {
    expect(highest(usage({ requests: 50, tokens: 75, stt: 50, tts: 50 }))).toEqual({ percent: 75, of: "TOKENS" });
  });

  it("is full when the project's credits are used up, whatever the rest shows", () => {
    expect(highest(usage({ requests: 0, stt: 20 }, { out: true, used: null }))).toEqual({ percent: 100, of: "Monthly credits" });
  });

  it("keeps a figure from the agent inside 0 to 100", () => {
    expect(highest(usage({ requests: 140 })).percent).toBe(100);
    expect(highest(usage({ requests: -3, tokens: Number.NaN })).percent).toBe(0);
  });
});

describe("the limits the panel has room for", () => {
  const all = usage({ requests: 100, tokens: 87, stt: 20, slow: 23, tts: 0 });

  it("are the fullest, fullest first", () => {
    expect(fullest(all, 3).map((g) => g.id)).toEqual(["requests", "tokens", "slow"]);
  });

  it("keep the agent's order among equals, which puts first what stops Talkman soonest", () => {
    expect(fullest(usage({ requests: 0, tokens: 0, stt: 0, slow: 0 }), 3).map((g) => g.id)).toEqual(["requests", "tokens", "stt"]);
    expect(fullest(usage({ requests: 10, tokens: 40, stt: 40 }), 2).map((g) => g.id)).toEqual(["tokens", "stt"]);
  });

  it("are all of them when there are fewer than there is room for", () => {
    expect(fullest(usage({ stt: 20 }), 3)).toHaveLength(1);
    expect(fullest(null, 3)).toEqual([]);
  });
});

describe("how near the limit a figure is", () => {
  it("is fine, then a warning, then danger", () => {
    expect([0, 59].map(tone)).toEqual(["ok", "ok"]);
    expect([60, 84].map(tone)).toEqual(["warn", "warn"]);
    expect([85, 100].map(tone)).toEqual(["danger", "danger"]);
  });
});

describe("the arc of a ring", () => {
  it("covers as much of the circle as the figure says", () => {
    const round = 2 * Math.PI * 7;
    expect(arc(0, 7)).toEqual({ dash: 0, gap: round });
    expect(arc(100, 7).dash).toBeCloseTo(round);
    expect(arc(25, 7).dash).toBeCloseTo(round / 4);
    expect(arc(25, 7).dash + arc(25, 7).gap).toBeCloseTo(round);
  });

  it("shows a sliver for any use at all, so a little is told apart from none", () => {
    expect(arc(1, 7).dash).toBeGreaterThan(1.5);
  });
});

describe("a pointer on its way to an open submenu", () => {
  // The submenu's near edge is at x = 200, from y = 0 down to y = 300.
  const edge = { x: 200, top: 0, bottom: 300 };

  it("is heading for it when it moves towards that edge", () => {
    expect(aiming({ x: 100, y: 20 }, { x: 120, y: 60 }, edge)).toBe(true);
  });

  it("is not when it moves straight down the rows", () => {
    expect(aiming({ x: 100, y: 20 }, { x: 100, y: 60 }, edge)).toBe(false);
  });

  it("is not when it moves away", () => {
    expect(aiming({ x: 100, y: 20 }, { x: 80, y: 30 }, edge)).toBe(false);
  });

  it("is not when it is heading past the submenu's end", () => {
    expect(aiming({ x: 100, y: 290 }, { x: 105, y: 340 }, edge)).toBe(false);
  });

  it("works the same for a submenu on the left", () => {
    const left = { x: 0, top: 0, bottom: 300 };
    expect(aiming({ x: 100, y: 20 }, { x: 80, y: 60 }, left)).toBe(true);
    expect(aiming({ x: 100, y: 20 }, { x: 120, y: 60 }, left)).toBe(false);
  });
});

describe("where the submenu goes", () => {
  it("opens to the right when there is room", () => {
    expect(placeSubmenu({ left: 400, right: 720 }, 256, 1200)).toBe("right");
  });

  it("opens to the left when the right has no room", () => {
    expect(placeSubmenu({ left: 600, right: 920 }, 256, 1000)).toBe("left");
  });

  it("opens above when neither side has room", () => {
    expect(placeSubmenu({ left: 40, right: 360 }, 256, 400)).toBe("above");
  });
});

describe("the number inside a ring", () => {
  it("is the figure by itself, with no percent sign", () => {
    expect(inside(0).text).toBe("0");
    expect(inside(42).text).toBe("42");
    expect(inside(100).text).toBe("100");
    expect([0, 7, 42, 100].some((percent) => inside(percent).text.includes("%"))).toBe(false);
  });

  it("stays a whole number from 0 to 100 whatever the agent sends", () => {
    expect(inside(41.6).text).toBe("42");
    expect(inside(140).text).toBe("100");
    expect(inside(Number.NaN).text).toBe("0");
  });

  it("is set smaller when it has three digits, so 100 still fits inside the ring", () => {
    expect(inside(100).size).toBeLessThan(inside(99).size);
    expect(inside(9).size).toBe(inside(99).size);
  });

  it("fits inside the ring's hole at every length", () => {
    // Digits are about 0.6 of the type size wide. The hole is the ring's width less its stroke on both sides.
    const hole = 28 - 2 * 3;
    for (const percent of [0, 42, 100]) {
      const { text, size } = inside(percent);
      expect(text.length * size * 0.6).toBeLessThan(hole - 2);
    }
  });
});
