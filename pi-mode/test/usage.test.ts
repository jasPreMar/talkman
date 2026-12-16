import assert from "node:assert/strict";
import { test } from "node:test";
import { usedOf } from "../usage.ts";

test("how much of a limit is used is read from what a reply's headers say of it, whatever the service", () => {
  // A share used, said outright.
  assert.equal(usedOf({ "some-service-utilization": "0.42" }), 0.42);
  // What is left of a limit, with the limit named before or after.
  assert.equal(usedOf({ "x-ratelimit-limit-tokens": "1000", "x-ratelimit-remaining-tokens": "250" }), 0.75);
  assert.equal(usedOf({ "a-ratelimit-tokens-limit": "200", "a-ratelimit-tokens-remaining": "150" }), 0.25);
  // Names are read whatever their case.
  assert.equal(usedOf({ "X-RateLimit-Limit-Requests": "10", "X-RateLimit-Remaining-Requests": "9" }), 0.1);
});

test("of several limits, the one nearest to being used up is the one told", () => {
  assert.equal(usedOf({ "p-short-utilization": "0.2", "p-long-utilization": "0.9", "x-ratelimit-limit-tokens": "100", "x-ratelimit-remaining-tokens": "50" }), 0.9);
});

test("a share is never under nothing or over the whole, and a share said in hundredths is read as one", () => {
  assert.equal(usedOf({ "p-utilization": "1.3" }), 0.013);
  assert.equal(usedOf({ "p-utilization": "64" }), 0.64);
  assert.equal(usedOf({ "p-utilization": "250" }), 1);
  assert.equal(usedOf({ "p-utilization": "-1" }), 0);
  assert.equal(usedOf({ "x-limit": "100", "x-remaining": "140" }), 0);
});

test("headers that say nothing of a limit, or say it in a way that cannot be read, tell nothing", () => {
  assert.equal(usedOf({}), null);
  assert.equal(usedOf({ "content-type": "text/event-stream", "retry-after": "3" }), null);
  assert.equal(usedOf({ "p-utilization": "soon" }), null);
  assert.equal(usedOf({ "x-ratelimit-remaining-tokens": "5" }), null);
  assert.equal(usedOf({ "x-ratelimit-limit-tokens": "0", "x-ratelimit-remaining-tokens": "0" }), null);
});
