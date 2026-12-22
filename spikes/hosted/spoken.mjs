// A recording made into what Chromium plays as its microphone (`--use-file-for-fake-audio-capture`): 48 kHz, with
// quiet before and after it. Chromium plays it from its start each time the microphone is opened, over and over.
import { readFileSync, writeFileSync } from "node:fs";

const RATE = 48000;

/** Reads a 16 kHz wave file of one channel, and writes the one to play. Gives its length, and where the recording ends in it, in seconds. */
export function spoken(from, to, { before = 1, after = 3 } = {}) {
  const wave = readFileSync(from);
  if (wave.readUInt32LE(24) !== 16000 || wave.readUInt16LE(22) !== 1 || wave.readUInt16LE(34) !== 16) throw new Error(`${from} is not 16 kHz, one channel, 16 bits`);
  const data = wave.indexOf("data", 12);
  const count = Math.min(wave.readUInt32LE(data + 4), wave.length - data - 8) >> 1;
  const sample = (i) => (i < count ? wave.readInt16LE(data + 8 + i * 2) : 0);
  const total = Math.round((before + after) * RATE) + count * 3;
  const out = Buffer.alloc(44 + total * 2);
  out.write("RIFF", 0);
  out.writeUInt32LE(36 + total * 2, 4);
  out.write("WAVEfmt ", 8);
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24);
  out.writeUInt32LE(RATE * 2, 28);
  out.writeUInt16LE(2, 32);
  out.writeUInt16LE(16, 34);
  out.write("data", 36);
  out.writeUInt32LE(total * 2, 40);
  // A straight line between one sample and the next: what that adds is above what is kept when it is sent on.
  for (let i = 0; i < count * 3; i++) {
    const at = Math.floor(i / 3);
    out.writeInt16LE(Math.round(sample(at) + ((sample(at + 1) - sample(at)) * (i % 3)) / 3), 44 + (Math.round(before * RATE) + i) * 2);
  }
  writeFileSync(to, out);
  return { length: total / RATE, ends: before + count / 16000 };
}
