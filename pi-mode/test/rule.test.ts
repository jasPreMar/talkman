import assert from "node:assert/strict";
import { test } from "node:test";
import { decide } from "../route/rule.ts";

test("a short ask for one small change goes to the fast tier", () => {
  for (const asked of ["make the button blue", "bigger title", "a bit more space under the heading", "Change the label to Sign in."]) {
    assert.equal(decide(asked).tier, "fast", asked);
  }
});

test("an ask for something new goes to the standard tier", () => {
  for (const asked of ["add a pricing section under the hero", "create a footer with three columns", "build a settings page"]) {
    assert.equal(decide(asked).tier, "standard", asked);
  }
});

test("an ask for several things at once goes to the standard tier", () => {
  assert.equal(decide("make the title bigger and move the button to the right and then soften the shadow").tier, "standard");
});

test("a long ask goes to the standard tier, whatever its words", () => {
  const asked = Array.from({ length: 30 }, () => "blue").join(" ");
  assert.equal(decide(asked).tier, "standard");
});

test("an ask to think the whole thing over goes to the deep tier", () => {
  for (const asked of ["redesign this page", "rethink the layout from scratch", "this is not working, start over", "restructure the whole dashboard"]) {
    assert.equal(decide(asked).tier, "deep", asked);
  }
});

test("a very long ask goes to the deep tier", () => {
  const asked = Array.from({ length: 90 }, () => "blue").join(" ");
  assert.equal(decide(asked).tier, "deep");
});

test("a word inside another word does not count", () => {
  // "address" holds "add", "brand" holds "and".
  assert.equal(decide("make the address smaller").tier, "fast");
  assert.equal(decide("brand colour on the header").tier, "fast");
});

test("nothing asked goes to the standard tier: there is nothing to judge it small by", () => {
  assert.equal(decide("").tier, "standard");
  assert.equal(decide("   ").tier, "standard");
});

test("every answer says why, in plain words", () => {
  for (const asked of ["make the button blue", "add a footer", "redesign this page", ""]) assert.ok(decide(asked).why.length > 3, asked);
});
