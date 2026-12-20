# Voice: Talkman's hearing

Speak, and what you say reaches pi as if you had typed it. The microphone is heard from pi's own process, in the terminal. There is no browser page, and nothing leaves the machine.

## Once, before it can hear

```bash
sh voice/setup.sh
```

It fetches two packages into `voice/node_modules`, and the model that turns sound into words into `~/.talkman/models` (a 465 MB download, 660 MB kept). Until it has been run, pi says so when listening starts, and works by typing as before.

The first time pi listens, macOS asks whether the terminal may use the microphone.

On a Mac, `setup.sh` also builds a small program that hears what the computer plays, into `~/.talkman/bin`. It needs Apple's command line tools (`xcode-select --install`). `sh voice/tap/build.sh` builds it alone.

## Hearing the computer too

`/voice computer` has Talkman hear what the computer plays as well as the microphone, so that people on a call can say what they want changed. `/voice computer` again stops it. So does the speaker on the page's toolbar, which is there only when the program for it has been built.

- It is off each time listening starts. While it is on, anything the computer plays is taken as said: a call, but also a video or a notification that speaks.
- The first time, macOS asks whether the terminal may record the computer's audio. Refused, only quiet arrives, and nothing says so: allow it in System Settings, Privacy & Security.
- Use headphones. Through speakers the microphone hears the call as well, and the same words can arrive twice.
- pi's footer says `voice · listening · computer` while it is on.
- `tap/tap.swift` asks macOS for a tap on everything the machine plays, and writes it to its output as the sound the listener is given. A second `listener.mjs`, with a model of its own, hears that output, so a voice in the room and a voice on the call are each heard whole. That second model is in memory only while the computer is heard.
- Words from the computer are given to pi exactly as the microphone's are. Talkman does not say who spoke.

## How it works

- Listening starts and stops with Talkman mode: `/talkman`, or starting pi with `--talkman` (which `./talkman` does). `/voice` stops and starts it by itself, with the mode as it is. So does the microphone on the page's toolbar: the mode tells the hearing when a page asks, and the hearing says on pi's shared events (`talkman:voice`) when it starts and stops, and whether the computer is heard, which the page is then told.
- `listener.mjs` runs in a thread of its own, so pi's screen never waits on it. It opens the microphone (`decibri`) and gives the sound, in pieces of 80 ms, to a model on this machine (NVIDIA's Nemotron streaming model, through `sherpa-onnx-node`).
- pi's footer shows the words as they are heard.
- `stretch.mjs` decides when a stretch of speech is over: when the sound has been quiet for 0.4 seconds, judged from loudness. A model's words trail the voice, so at that moment the model is given a second of silence at once, writes its last words straight away, and starts afresh. On Jason's Mac the words were in hand about half a second after the voice stopped.
- The words are given to pi in that same instant. When pi is free, a run starts at once. Heard in the first two seconds of the model writing the first reply of a run, the words stop that reply, which has changed nothing, and start the next run: the earlier words are already in the conversation, so a thought said in pieces is answered whole, as one change. Heard later than that, once the reply is written or a tool has started, the words wait, and everything that waited joins that run together, as one message, before the model is next asked. Nothing is ever stopped after a tool has started: that can leave an edit made and recorded as not made. With Talkman mode on each message is an undo step of its own.

A 0.4 second rule sends short pieces: a pause for thought ends a stretch. That is meant. Pieces are not joined here; pi and the model read them together.

## More than one Talkman

Talkman may be running in several apps at once. Every one of them opens the same microphone, so words said once are heard by all of them. One takes them, and the others let what they hear go.

- **The Talkman last turned to hears.** A Talkman takes the hearing when its page is brought to the front or clicked, when something is typed in its terminal, when it is unmuted, and when it starts.
- **The others show as muted.** Their footer says `voice · listening elsewhere`, and the microphone on their page's toolbar is struck through, because they are not hearing. Turning to one, or pressing that microphone, makes it the one that hears.
- **Mute is one Talkman's own.** `/voice`, or the microphone on its page, mutes that Talkman and changes no other. A muted Talkman keeps its turn: no other starts to hear because of it, and it stays muted when its page is turned to, until it is unmuted.
- **When the Talkman that hears ends**, or leaves the mode, the one that began listening last of those left hears.
- What the computer plays is shared out with the microphone: only the Talkman that hears takes it.

A pi with no terminal (RPC mode) does not open the microphone, unless it is started with `TALKMAN_VOICE_HEAR=1`, as Talkman for websites starts each tab's pi: there the person is at the browser.

How (`turn.mjs`): each pi that is listening keeps a small file in `~/.talkman/running/` (`TALKMAN_RUNNING` names another folder), and one more file there names the pi that hears. Each pi looks four times a second. One that is not named tells its listener to pause: the microphone stays open, so hearing again is at once, but no sound is turned into words, and what was half heard is dropped. Words are also checked against the turn at the moment they would be given to pi.

## Settings

| Name | Is | Start |
| --- | --- | --- |
| `TALKMAN_VOICE_QUIET_MS` | The quiet that ends a stretch, in milliseconds. | 400 |
| `TALKMAN_VOICE_LEVEL` | How loud a moment must be to count as voice, 0 to 1. | 0.015 |
| `TALKMAN_VOICE_TAKE_BACK_MS` | How long a reply may have been in the writing and still be stopped for words that follow. 0 never stops one. | 2000 |
| `TALKMAN_VOICE_MODEL` | The folder of another model to use. | `~/.talkman/models/nemotron-560` |
| `TALKMAN_VOICE_TAP` | Another program whose output is heard as what the computer plays. Empty, there is none. | `~/.talkman/bin/tap` |

## Tests

```bash
cd voice && node --test
```

- `test/stretch.test.mjs`: when a stretch ends and what is handed on, with a pretend model. Needs nothing.
- `test/words.test.mjs`: what pi does with words once heard (take-back, the queue), through pi with the scripted stand-in. The words are posted at a door kept for that, so each arrives exactly when the test says.
- `test/hearing.test.mjs`: a recording played in place of the microphone, through the real model, into pi. It needs `sh setup.sh` to have been run, and is skipped with a line saying so when it has not. `sh setup.sh small` also fetches a small, poor model that loads faster, which these tests use when it is there.

- `test/turn.test.mjs`: which pi hears, of several. Needs nothing.
- `test/shared.test.mjs`: two pis listening at once, through pi with the scripted stand-in: words said to both are taken by one, and what moves the hearing. The words are posted at each pi's door, marked as the microphone's.
- `test/pieces.test.mjs`: a program's output cut into the even pieces the model is given. Needs nothing.
- `test/computer.test.mjs`: the computer heard, switched on and off, with a pretend tap (`tap/pretend.mjs`) that plays the recording. The tests that hear need what `hearing.test.mjs` needs.

The real microphone and the real tap are not tested. Nor is one voice into two real pis: the listener's pause was tried by hand with a spoken recording, and has no test that runs without the model.

## For scripts: words that are not spoken

With `TALKMAN_VOICE_PORT` naming a port (0 is any free one), pi opens a door on this machine and says its address. Words posted there are taken as heard:

```bash
curl -X POST 'http://127.0.0.1:PORT/heard?t=KEY' -d '{"text":"make the title bigger"}'
```

Words posted there are for that pi alone, whichever Talkman hears. With `"shared": true` beside the text they are taken as the microphone's, which every pi hears: a pi that is not the one hearing lets them go, and answers `{"given":"elsewhere"}`.

The tests and the test rig (`spikes/rig/`) use it. It is shut otherwise. Run by a script, with no one at a terminal, pi never opens the microphone.

## What is kept

Each stretch is kept in pi's record of the session (`voice-heard`), never shown to the model: its words, `source: "computer"` when the computer played them, when the first of them was written, when they last changed, when the voice was last heard, when the stretch was handed on, and when it reached pi. `spikes/voice-in/measure/` reads them.

## Not done, on purpose

- Telling voice from other noise by anything better than loudness. A noisy room may need it.
- Hold-to-talk. The microphone is open while the mode is on.
- Only macOS on Apple Silicon has been tried. Hearing the computer is macOS only (14.4 or later).
- Saying who spoke, and stopping words heard twice when speakers reach the microphone.
- Telling a refused permission from a computer that is playing nothing: both are quiet.
