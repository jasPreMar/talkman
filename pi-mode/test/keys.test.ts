// The keys that are held to point: which ones, as kept in a settings file.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DEFAULT_KEYS, checked, load, save } from "../keys.ts";

const folder = () => mkdtempSync(join(tmpdir(), "talkman-keys-"));

test("with no settings file, pointing is held with the left Option key", () => {
  const dir = folder();
  assert.deepEqual(load(join(dir, "settings.json")), [["AltLeft"]]);
  assert.deepEqual(DEFAULT_KEYS, [["AltLeft"]]);
  rmSync(dir, { recursive: true });
});

test("keys saved are the keys loaded, and the folder is made when it is not there", () => {
  const dir = folder();
  const file = join(dir, "deeper", "settings.json");
  save(file, [["AltLeft"], ["ControlLeft", "KeyD"]]);
  assert.deepEqual(load(file), [["AltLeft"], ["ControlLeft", "KeyD"]]);
  rmSync(dir, { recursive: true });
});

test("saving keeps whatever else the settings file holds", () => {
  const dir = folder();
  const file = join(dir, "settings.json");
  writeFileSync(file, JSON.stringify({ other: 1, pointKeys: [["KeyQ"]] }));
  save(file, [["F8"]]);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { other: 1, pointKeys: [["F8"]] });
  rmSync(dir, { recursive: true });
});

test("a settings file that cannot be read, or holds no keys, gives the usual key", () => {
  const dir = folder();
  const file = join(dir, "settings.json");
  writeFileSync(file, "{ not json");
  assert.deepEqual(load(file), DEFAULT_KEYS);
  writeFileSync(file, JSON.stringify({ pointKeys: [] }));
  assert.deepEqual(load(file), DEFAULT_KEYS);
  rmSync(dir, { recursive: true });
});

test("what is given as keys is taken only where it is keys", () => {
  // Each is one key or several held together, by their places on the keyboard.
  assert.deepEqual(checked([["AltLeft"], ["ControlLeft", "KeyD"]]), [["AltLeft"], ["ControlLeft", "KeyD"]]);
  // The same keys twice, in any order, are one; the same key twice in one is one.
  assert.deepEqual(checked([["KeyD", "ControlLeft"], ["ControlLeft", "KeyD"], ["F8", "F8"]]), [["KeyD", "ControlLeft"], ["F8"]]);
  // What is not keys is left out.
  assert.deepEqual(checked([["AltLeft"], "AltRight", [], [7], ["<script>"], ["a b"]]), [["AltLeft"]]);
  assert.deepEqual(checked("AltLeft"), []);
  assert.deepEqual(checked(null), []);
  // The keys that save and close the recorder cannot be recorded by themselves.
  assert.deepEqual(checked([["Enter"], ["Escape"], ["ShiftLeft", "Enter"]]), [["ShiftLeft", "Enter"]]);
  // Not at any length.
  assert.equal(checked(Array.from({ length: 30 }, (_, i) => [`F${i + 1}`])).length, 8);
  assert.equal(checked([["KeyA", "KeyB", "KeyC", "KeyD", "KeyE", "KeyF"]])[0].length, 4);
});
