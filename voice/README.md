# Voice: Pablo's hearing

Speak, and what you say reaches pi as if you had typed it. The microphone is heard from pi's own process, in the terminal. There is no browser page, and nothing leaves the machine.

## Once, before it can hear

```bash
sh voice/setup.sh
```

It fetches two packages into `voice/node_modules`, and the model that turns sound into words into `~/.pablo/models` (a 465 MB download, 660 MB kept). Until it has been run, pi says so when listening starts, and works by typing as before.

The first time pi listens, macOS asks whether the terminal may use the microphone.

## How it works

- Listening starts and stops with Pablo mode: `/pablo`, or starting pi with `--pablo` (which `./pablo` does). `/voice` stops and starts it by itself, with the mode as it is. So does the microphone on the page's toolbar: the mode tells the hearing when a page asks, and the hearing says on pi's shared events (`pablo:voice`) when it starts and stops, which the page is then told.
- `listener.mjs` runs in a thread of its own, so pi's screen never waits on it. It opens the microphone (`decibri`) and gives the sound, in pieces of 80 ms, to a model on this machine (NVIDIA's Nemotron streaming model, through `sherpa-onnx-node`).
- pi's footer shows the words as they are heard.
- `stretch.mjs` decides when a stretch of speech is over: when the sound has been quiet for 0.4 seconds, judged from loudness. A model's words trail the voice, so at that moment the model is given a second of silence at once, writes its last words straight away, and starts afresh. On Jason's Mac the words were in hand about half a second after the voice stopped.
- The words are given to pi in that same instant. When pi is free, a run starts at once. Heard in the first two seconds of the model writing the first reply of a run, the words stop that reply, which has changed nothing, and start the next run: the earlier words are already in the conversation, so a thought said in pieces is answered whole, as one change. Heard later than that, once the reply is written or a tool has started, the words wait, and everything that waited joins that run together, as one message, before the model is next asked. Nothing is ever stopped after a tool has started: that can leave an edit made and recorded as not made. With Pablo mode on each message is an undo step of its own.

A 0.4 second rule sends short pieces: a pause for thought ends a stretch. That is meant. Pieces are not joined here; pi and the model read them together.

## Settings

| Name | Is | Start |
| --- | --- | --- |
| `PABLO_VOICE_QUIET_MS` | The quiet that ends a stretch, in milliseconds. | 400 |
| `PABLO_VOICE_LEVEL` | How loud a moment must be to count as voice, 0 to 1. | 0.015 |
| `PABLO_VOICE_TAKE_BACK_MS` | How long a reply may have been in the writing and still be stopped for words that follow. 0 never stops one. | 2000 |
| `PABLO_VOICE_MODEL` | The folder of another model to use. | `~/.pablo/models/nemotron-560` |

## Tests

```bash
cd voice && node --test
```

- `test/stretch.test.mjs`: when a stretch ends and what is handed on, with a pretend model. Needs nothing.
- `test/words.test.mjs`: what pi does with words once heard (take-back, the queue), through pi with the scripted stand-in. The words are posted at a door kept for that, so each arrives exactly when the test says.
- `test/hearing.test.mjs`: a recording played in place of the microphone, through the real model, into pi. It needs `sh setup.sh` to have been run, and is skipped with a line saying so when it has not. `sh setup.sh small` also fetches a small, poor model that loads faster, which these tests use when it is there.

The real microphone is not tested.

## For scripts: words that are not spoken

With `PABLO_VOICE_PORT` naming a port (0 is any free one), pi opens a door on this machine and says its address. Words posted there are taken as heard:

```bash
curl -X POST 'http://127.0.0.1:PORT/heard?t=KEY' -d '{"text":"make the title bigger"}'
```

The tests and the test rig (`spikes/rig/`) use it. It is shut otherwise. Run by a script, with no one at a terminal, pi never opens the microphone.

## What is kept

Each stretch is kept in pi's record of the session (`voice-heard`), never shown to the model: its words, when the first of them was written, when they last changed, when the voice was last heard, when the stretch was handed on, and when it reached pi. `spikes/voice-in/measure/` reads them.

## Not done, on purpose

- Telling voice from other noise by anything better than loudness. A noisy room may need it.
- Hold-to-talk. The microphone is open while the mode is on.
- Only macOS on Apple Silicon has been tried.
