import assert from "node:assert/strict";
import { test } from "node:test";

import { LOCAL_PI, piBin } from "./rpc.mjs";

test("the pi named in PI_BIN is the one that is run", () => {
  assert.equal(piBin({ PI_BIN: "/somewhere/pi" }, () => true), "/somewhere/pi");
});

test("with none named, the copy kept in this repository is run when it is there", () => {
  assert.equal(piBin({}, (path) => path === LOCAL_PI), LOCAL_PI);
});

test("with none named and no copy in this repository, the installed pi is run", () => {
  assert.equal(piBin({}, () => false), "pi");
});
