# Voice: Talkman's hearing

Speak, and what you say reaches pi as if you had typed it. The microphone is heard on this machine, by one small program that every Talkman shares (the ear). There is no browser page, and nothing leaves the machine.

## Once, before it can hear

```bash
sh voice/setup.sh
```

It fetches two packages into `voice/node_modules`, and the model that turns sound into words into `~/.talkman/models` (a 465 MB download, 660 MB kept). Until it has been run, pi says so when listening starts, and works by typing as before.

The first time pi listens, macOS asks whether the terminal may use the microphone. The ear is started from pi, so it is the terminal pi runs in that is asked.

On a Mac, `setup.sh` also builds a small program that hears what the computer plays, into `~/.talkman/bin`. It needs Apple's command line tools (`xcode-select --install`). `sh voice/tap/build.sh` builds it alone.

## Hearing the computer too

`/voice computer` has Talkman hear what the computer plays as well as the microphone, so that people on a call can say what they want changed. `/voice computer` again stops it. So does the speaker on the page's toolbar, which is there only when the program for it has been built.

- It is off each time listening starts. While it is on, anything the computer plays is taken as said: a call, but also a video or a notification that speaks.
- The first time, macOS asks whether the terminal may record the computer's audio. Refused, only quiet arrives, and nothing says so: allow it in System Settings, Privacy & Security.
- Use headphones. Through speakers the microphone hears the call as well, and the same words can arrive twice.
- pi's footer says `voice · listening · computer` while it is on.
- `tap/tap.swift` asks macOS for a tap on everything the machine plays, and writes it to its output as the sound the listener is given. A second `listener.mjs` in the ear, with a model of its own, hears that output, so a voice in the room and a voice on the call are each heard whole. That second model is in memory only while the computer is heard.
- Words from the computer are given to pi exactly as the microphone's are. Talkman does not say who spoke.
- Only the Talkman that hears can hear the computer: switching it on turns to that Talkman. When another Talkman is turned to, the computer is no longer heard, and is off until it is switched on again.

## How it works

- The microphone is off each time Talkman mode starts: with `/talkman`, with pi started with `--talkman` (which `./talkman` does), with the page's start button, and in each tab's pi for websites. Nothing is opened and no ear is joined until you turn it on: `/voice`, or the microphone on the page's toolbar. From then on it is as it was: `/voice` and the microphone stop and start it, and it stops when the mode is switched off or put away. It is not remembered: the next start is off again. `TALKMAN_VOICE_START=on` brings back listening that starts with the mode. pi's footer says `voice · off` while the mode is on and the microphone is off. The microphone on the page's toolbar works so: the mode tells the hearing when a page asks, and the hearing says on pi's shared events (`talkman:voice`) when it starts and stops, and whether the computer is heard, which the page is then told.
- The listening is done by the ear (`ear.mjs`), a small program of its own, one for the whole machine. The first pi that listens starts it, and every pi that listens after joins it: there is one microphone open and one model in memory however many Talkmans there are. It ends five seconds after the last pi leaves it.
- In the ear, `listener.mjs` runs in a thread of its own. It opens the microphone (`decibri`) and gives the sound, in pieces of 80 ms, to a model on this machine (NVIDIA's Nemotron streaming model, through `sherpa-onnx-node`).
- With `TALKMAN_VOICE_PROGRAM` naming a program, the microphone is what that program writes to its output (16 kHz, one channel, 16-bit samples, the low byte first), and `decibri` is not used. That is for a person whose microphone is on another machine (`spikes/hosted/`). Resting stops the program and waking starts it again. Quiet from it is no trouble. When it ends, that is a microphone that cannot be heard, and the last it said on its error output is why. There are no microphones to choose from.
- What it hears goes to pi over a connection on this machine, as each piece of words is written: the footer shows the words as they are heard.
- `stretch.mjs` decides when a stretch of speech is over: when the sound has been quiet for 0.4 seconds, judged from loudness. A model's words trail the voice, so at that moment the model is given a second of silence at once, writes its last words straight away, and starts afresh. On Jason's Mac the words were in hand about half a second after the voice stopped.
- The words are given to pi in that same instant. When pi is free, a run starts at once. Heard in the first two seconds of the model writing the first reply of a run, the words stop that reply, which has changed nothing, and start the next run: the earlier words are already in the conversation, so a thought said in pieces is answered whole, as one change. Heard later than that, once the reply is written or a tool has started, the words wait, and everything that waited joins that run together, as one message, before the model is next asked. Nothing is ever stopped after a tool has started: that can leave an edit made and recorded as not made. With Talkman mode on each message is an undo step of its own.

A 0.4 second rule sends short pieces: a pause for thought ends a stretch. That is meant. Pieces are not joined here; pi and the model read them together.

## More than one Talkman

Talkman may be running in several apps at once, and for websites there is one for each tab. There is one microphone and one person, speaking about one thing at a time, so there is one ear for all of them, and what is said goes to one Talkman only.

- **The Talkman last turned to hears.** A Talkman takes the hearing when its microphone is turned on, and, while it is on, when its page is brought to the front or clicked or a key is pressed in its terminal. A Talkman that starts, with its microphone off, takes nothing: the one that hears goes on hearing. For websites, a tab is turned to when it is picked, as well as clicked.
- **The others show plainly that they are paused.** Their footer says `voice · paused · another Talkman hears`, the microphone on their page's toolbar is a plain outline, and their light shows no voice. Nothing said reaches them. Turning to one, or pressing that microphone, makes it the one that hears.
- **Mute is one Talkman's own.** `/voice`, or the microphone on its page, mutes that Talkman and changes no other. A muted Talkman keeps its turn: no other starts to hear because of it, so while it is muted nobody hears, and it stays muted when its page is turned to, until it is unmuted.
- **When the Talkman that hears ends**, or leaves the mode, the one that began listening last of those left hears.
- What the computer plays is heard only by the Talkman that hears (above).

When the hearing cannot go on, pi says why in the terminal, and the page's status panel says it too.

A pi with no terminal (RPC mode) does not listen to the microphone, unless it is started with `TALKMAN_VOICE_HEAR=1`, as Talkman for websites starts each tab's pi: there the person is at the browser.

How:

- **The turn** (`turn.mjs`): each pi that is listening keeps a small file in `~/.talkman/running/` (`TALKMAN_RUNNING` names another folder), and one more file there names the pi that hears. Each pi takes the turn, gives it up and leaves through those files.
- **The ear** (`ear.mjs`) reads them whenever they change, four times a second besides, and again at the moment it hands a stretch on. It gives what it hears only to the pi named, and tells each pi at once when it starts or stops being the one that hears. When the turn moves, what was half heard is dropped.
- **Paused means paused.** While nobody hears (the one with the turn is muted, or none has it), no sound is turned into words. After 30 seconds of that the ear closes the microphone, so the machine no longer shows it in use, and it opens it again when someone hears. When the last Talkman leaves, it closes it at once. The model stays loaded while the ear runs, so hearing again is quick.
- **The microphone chosen** with `/voice mic` is the one of the Talkman that hears: the ear opens that one when it is turned to.
- The ear answers on this machine only, on any free port, and keeps where in `ear.json` in the same folder, with a key a pi must give. A second ear that starts while one is there ends at once; a record left by an ear that is gone is replaced. If the ear stops, a pi that is listening starts another and says so once.
- **Memory:** with the ear, a pi holds no microphone and no model. Measured on Linux with two pis listening, before and after: 2,028 MB and 1,190 MB with Talkman's model (each pi had held about 1 GB; now the ear holds it once); with four pis, 4,023 MB and 1,393 MB.
- Nothing in the ear knows of pi, of tabs or of pages: anything that says a pid and gives the key can be a client of it.

## Settings

| Name | Is | Start |
| --- | --- | --- |
| `TALKMAN_VOICE_QUIET_MS` | The quiet that ends a stretch, in milliseconds. | 400 |
| `TALKMAN_VOICE_LEVEL` | How loud a moment must be to count as voice, 0 to 1. | 0.015 |
| `TALKMAN_VOICE_TAKE_BACK_MS` | How long a reply may have been in the writing and still be stopped for words that follow. 0 never stops one. | 2000 |
| `TALKMAN_VOICE_MODEL` | The folder of another model to use. | `~/.talkman/models/nemotron-560` |
| `TALKMAN_VOICE_PROGRAM` | A program whose output is the microphone, in place of one of this machine's. | |
| `TALKMAN_VOICE_TAP` | Another program whose output is heard as what the computer plays. Empty, there is none. | `~/.talkman/bin/tap` |
| `TALKMAN_EAR_REST_MS` | How long nobody must have been hearing before the ear closes the microphone, in milliseconds. | 30000 |
| `TALKMAN_EAR_LINGER_MS` | How long the ear waits after its last Talkman has left before it ends, in milliseconds. | 5000 |
| `TALKMAN_VOICE_START` | `on`: listening starts with the mode, as it once did. The tests' helpers set it; the hub for websites passes it on and never sets it. | off |
| `TALKMAN_VOICE_LISTENER` | Another module to listen with, in place of `listener.mjs`, saying the same things. For the tests. | |

The settings of the hearing (all but `TALKMAN_VOICE_TAP`) are the ear's: an ear takes them from the pi that starts it, and keeps them while it runs.

## Tests

```bash
cd voice && node --test
```

- `test/stretch.test.mjs`: when a stretch ends and what is handed on, with a pretend model. Needs nothing.
- `test/words.test.mjs`: what pi does with words once heard (take-back, the queue), through pi with the scripted stand-in. The words are posted at a door kept for that, so each arrives exactly when the test says.
- `test/hearing.test.mjs`: a recording played in place of the microphone, through the real model, into pi. It needs `sh setup.sh` to have been run, and is skipped with a line saying so when it has not. `sh setup.sh small` also fetches a small, poor model that loads faster, which these tests use when it is there.

- `test/turn.test.mjs`: which pi hears, of several. Needs nothing.
- `test/ear.test.mjs`: the ear alone, with pretend Talkmans and a stand-in listener (`test/listener-standin.mjs`, named by `TALKMAN_VOICE_LISTENER`): who is given words, the turn moving, a muted Talkman, the microphone resting and opening again, the ear ending, two ears starting at once, a stale record, an ear that dies, the computer and the microphone chosen. Needs nothing, except one test that uses the real listener without a model.
- `test/ear-pis.test.mjs`: real pis, with the scripted stand-in, hearing through one ear with the stand-in listener: words said once reach one pi, and what moves the hearing. Also the microphone off at each start: no ear until `/voice` or the page's microphone, off again when the mode starts again, and a Talkman that starts takes no hearing from one that hears.
- `test/shared.test.mjs`: two pis listening at their doors alone, with no microphone: words said to both are taken by one, and what moves the hearing. The words are posted at each pi's door, marked as the microphone's.
- `browser/test/voice.test.mjs`: two tabs of a site in a real Chromium, through the hub for websites: the tab turned to hears, and each toolbar says which.
- `test/program.test.mjs`: the microphone taken from a program, with the real listener where there is no package that opens a microphone. It needs what `hearing.test.mjs` needs.
- `test/pieces.test.mjs`: a program's output cut into the even pieces the model is given. Needs nothing.
- `test/computer.test.mjs`: the computer heard, switched on and off, with a pretend tap (`tap/pretend.mjs`) that plays the recording. The tests that hear need what `hearing.test.mjs` needs.

The real microphone and the real tap are not tested: closing the microphone for a rest and opening it again is tested with the stand-in only.

## For scripts: words that are not spoken

With `TALKMAN_VOICE_PORT` naming a port (0 is any free one), pi opens a door on this machine and says its address. Words posted there are taken as heard:

```bash
curl -X POST 'http://127.0.0.1:PORT/heard?t=KEY' -d '{"text":"make the title bigger"}'
```

Words posted there are for that pi alone, whichever Talkman hears. With `"shared": true` beside the text they are taken as the microphone's, which every pi hears: a pi that is not the one hearing lets them go, and answers `{"given":"elsewhere"}`.

The tests and the test rig (`spikes/rig/`) use it. It is shut otherwise. The door goes with the listening, as the microphone does: muted, it is shut. A pi with no microphone, run by a script with the door alone, has nothing to keep off, so it opens its door when the mode starts, as before. Run by a script, with no one at a terminal, pi never listens to the microphone.

## What is kept

Each stretch is kept in pi's record of the session (`voice-heard`), never shown to the model: its words, `source: "computer"` when the computer played them, when the first of them was written, when they last changed, when the voice was last heard, when the stretch was handed on, and when it reached pi. `spikes/voice-in/measure/` reads them.

## Not done, on purpose

- Telling voice from other noise by anything better than loudness. A noisy room may need it.
- Hold-to-talk. The microphone is open while a Talkman hears, and for 30 seconds after.
- Only macOS on Apple Silicon has been tried. Hearing the computer is macOS only (14.4 or later).
- Saying who spoke, and stopping words heard twice when speakers reach the microphone.
- Telling a refused permission from a computer that is playing nothing: both are quiet.
