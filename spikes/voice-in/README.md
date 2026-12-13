# Voice in: a throwaway trial

Speak, and what you say reaches pi as if you had typed it. This is a trial to find out how that feels. It is not part of the mode in `pi-mode/`. The mode's package brings it along (one line in `pi-mode/package.json`), so it can still be deleted whole with that line.

## How it works

- Listening starts and stops with Pablo mode: `/pablo`, or starting pi with `--pablo`.
- pi cannot hear. Switching it on, or `/voice` by itself, opens a small page in Chrome that listens with Chrome's own speech-to-text.
- Each time you pause, the page posts what it heard to pi, on this machine only.
- pi gets it as a message. When pi is free, a run starts at once. Heard in the first two seconds of the model writing the first reply of a run, the words stop that reply, which has changed nothing, and start the next run: the earlier words are already in the conversation, so a thought said in pieces is answered whole, as one change. Heard later than that, once the reply is written or a tool has started, the words wait, and everything that waited joins that run together, as one message, before the model is next asked. Nothing is ever stopped after a tool has started: that can leave an edit made and recorded as not made. Nothing is stopped later than two seconds in either: that throws too much work away (`PABLO_VOICE_TAKE_BACK_MS` sets the limit, and 0 never stops a reply). With Pablo mode on each message is an undo step of its own. (pi by itself would hand what waits to the model one message at a time, a whole reply for each.)

Chrome sends the audio to Google to turn it into text.

## Trying it

In the folder of an app whose dev server is running:

```bash
/path/to/pablo/pablo
```

It starts pi in Pablo mode and listening. Allow the microphone the first time. `/voice` stops listening and starts it again, with the mode as it is. In the listening window, Space or a click pauses.

The page is always at port 3417, so Chrome remembers the microphone was allowed. `PABLO_VOICE_PORT` names another.

## Tests

```bash
cd spikes/voice-in && node --test
```

They cover the path from the page into pi, with the scripted stand-in. The microphone and Chrome's speech-to-text are not tested.

## Test runs

`runs/` holds the saved runs of the standard test, and `runs/all-runs.html` ranks them. `measure/README.md` says how each run was measured.

## Not done, on purpose

- When a stretch of speech ends is Chrome's decision. There is no setting for how long a pause must be.
- Chrome's speech-to-text now and then freezes in the middle of a sentence: it shows words and then neither changes nor settles them. Words left like that for three seconds are sent as they stand, and listening starts afresh.
- Only Chrome's speech-to-text. Another one would post to the same address.
- macOS only for opening the window. Elsewhere, open the address pi prints.
