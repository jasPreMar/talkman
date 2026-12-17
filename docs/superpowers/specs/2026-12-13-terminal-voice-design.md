# Voice in the terminal: design (SYM-11)

Replace the Chrome listening page with a listener that lives inside pi. Start `talkman`, speak, and the words reach pi. No browser page, no cloud service.

## What was tried (SYM-10)

A throwaway trial in Rex, on Jason's voice, 2026-12-13:

- The microphone opens from the terminal process. Rex was asked for permission once.
- An on-device model (NVIDIA Nemotron streaming, 2026) got real design talk right, with punctuation.
- Words were in hand 0.52 s after the voice stopped (0.45 to 0.60 s over 33 stretches). Chrome takes 1.3 s.

## How it works

1. **Hearing.** The `decibri` package opens the microphone, 16 kHz, in pieces of 80 ms.
2. **Words.** Each piece goes to the Nemotron model through `sherpa-onnx-node`. Words appear as they are spoken.
3. **End of a stretch.** Decided here, from loudness: 0.4 s of quiet ends it. The model is then given a second of silence at once, so it writes its last words straight away (0.12 s on Jason's Mac), and starts afresh.
4. **Hand-off.** The words go to pi in the same instant, through the same `give()` the Chrome page's posts reach today. Take-back (2 s) and the queue stay exactly as they are.

Steps 1 to 3 run in a worker thread, so that pi's screen never stalls while the model works.

## What Jason sees

- `talkman` starts listening, as now. `/voice` stops and starts it. It still follows Talkman mode.
- pi's footer shows `voice · listening`, and the words being heard, dimmed, until they are sent.
- If the model is not on the machine, pi says so with the one command that fetches it (465 MB, once).
- If no sound arrives, pi says the terminal needs the microphone allowed.

## Where the code goes

- A new folder `voice/` beside `pi-mode/`, with its own packages. (`pi-mode/` may not have `node_modules`.) `pi-mode/package.json` names its extension, as it names the trial's today.
- The model is kept outside the repository, in `~/.talkman/models/`.
- `spikes/voice-in/` loses its page. Its take-back and queue move to `voice/` unchanged, with their tests. `spikes/voice-term/` (never committed) is deleted once this works.

## As built: one difference

The page's local server is not gone altogether. The tests of take-back and the queue, and the test rig, say their words by posting them, each at an exact moment, which a recording cannot do. So a door for posted words stays, shut unless `TALKMAN_VOICE_PORT` names a port. In ordinary use nothing is opened. The microphone is opened only for a person at the terminal, so pi run by a script never listens.

## Settings

- `TALKMAN_VOICE_QUIET_MS` (400): the quiet that ends a stretch.
- `TALKMAN_VOICE_LEVEL` (0.015): how loud counts as voice.
- `TALKMAN_VOICE_TAKE_BACK_MS`: as now.

## Tests

Tests first, with the scripted stand-in model. A recording stands in for the microphone and is played through the whole path into pi: words shown, stretch ended after the quiet asked for, given to pi, take-back and queue as before. The real microphone is not tested.

Each stretch keeps its times in the session, as now, so the wait can be measured from real use.

## Not doing

- Joining pieces of one thought. A 0.4 s rule sends short pieces; pi and the model read them together. (Jason, 2026-12-13.)
- Any cloud speech service.
- Telling voice from noise by anything better than loudness. A noisy room may need it later.
- Hold-to-talk. The microphone is open while Talkman mode is on.

## First step

Check that the two packages load inside pi on the Mac in a worker thread. Everything else rests on that.
