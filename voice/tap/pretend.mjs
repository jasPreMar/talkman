#!/usr/bin/env node
// A pretend tap for the tests: writes a recording to its output at the speed it was spoken, then quiet for as
// long as it runs, as the real one writes what the computer plays. PLAYS names the recording, a 16 kHz wave file
// of one channel. STARTED, when it names a file, has that file made, holding which program this is, so a test can see that this ran.
import { readFileSync, writeFileSync } from "node:fs";

if (process.env.STARTED) writeFileSync(process.env.STARTED, String(process.pid));
const wave = process.env.PLAYS ? readFileSync(process.env.PLAYS) : Buffer.alloc(0);
const data = wave.indexOf("data");
const sound = data < 0 ? Buffer.alloc(0) : wave.subarray(data + 8);
const PIECE = 2560; // 80 ms
let at = 0;
setInterval(() => {
  const piece = Buffer.alloc(PIECE);
  if (at < sound.length) sound.copy(piece, 0, at, Math.min(sound.length, at + PIECE));
  at += PIECE;
  process.stdout.write(piece);
}, 80);
