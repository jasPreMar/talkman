#!/usr/bin/env node
// The microphone, for a listener on another machine than the person's: a program whose output is the sound their
// browser sends (TALKMAN_VOICE_PROGRAM names it; see voice/listener.mjs). It goes to the sound door of the one
// address (sound.mjs), at the socket TALKMAN_HOSTED_SOUND names, and writes what comes there to its output. A door
// that is not there yet, or goes, is waited for.
//
// When the page says that it cannot hear, this says why as its last words and ends, as a microphone that fails does:
// pi then says so, and shows its microphone off.
import { connect } from "node:net";
import { messages, TROUBLE } from "./sound.mjs";

const PIECE_MS = 80;
/** How long until the door is tried again, in ms. */
const AGAIN_MS = 250;
/** Sound that stops coming, as when the page is closed, is followed by quiet after this long, in ms, and for that long. */
const STOPPED_MS = 500;
const QUIET_MS = 1000;
const QUIET = Buffer.alloc((16000 * 2 * PIECE_MS) / 1000);

const path = process.env.TALKMAN_HOSTED_SOUND;
if (!path) {
  console.error("TALKMAN_HOSTED_SOUND does not say where the sound comes from");
  process.exit(1);
}
// Whoever ran this has gone.
process.stdout.on("error", () => process.exit(0));

/** When sound last came, and how much quiet has been written since. None yet: there is nothing to end. */
let last = 0;
let quiet = QUIET_MS;

function join() {
  const line = connect(path);
  line.on(
    "data",
    messages((kind, bytes) => {
      if (kind === TROUBLE) {
        console.error(String(bytes));
        process.exit(1);
      }
      last = Date.now();
      quiet = 0;
      process.stdout.write(bytes);
    }),
  );
  line.on("error", () => {});
  line.on("close", () => setTimeout(join, AGAIN_MS));
}
join();

// A stretch of speech is over when quiet is heard after it. With no sound at all nothing would be, and what was said
// last would wait for the next words.
setInterval(() => {
  if (quiet >= QUIET_MS || Date.now() - last < STOPPED_MS) return;
  quiet += PIECE_MS;
  process.stdout.write(QUIET);
}, PIECE_MS);
