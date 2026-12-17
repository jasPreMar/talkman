# Hearing the computer's audio: design

Talkman hears what the computer plays, as well as the microphone. A group of designers on a call can then all say what they want changed. A button on the page switches it on and off.

## Why

Today only the person at the keyboard can speak to Talkman. On a call, the others must ask that person to repeat what they said. Their voices are already playing on the machine, so Talkman can hear them there.

## Goals

- Words spoken by anyone on a call reach pi the same way the microphone's words do.
- It works with any call app, and with nothing extra to install.
- One button on the toolbar, and one word in the terminal, switch it.
- The microphone works exactly as now, whether computer audio is on or off.

## Not in this part

- Saying who spoke. Words from the call are treated as the designer's own.
- Stopping the same words arriving twice when speakers leak into the microphone. Headphones avoid it. The README says so.
- Telling a voice on a call from a video or a notification. Anything the computer plays is heard while it is on.
- Any machine but macOS.

## What would make it a failure

- Computer audio on without the designer having asked for it.
- The microphone hearing worse, or later, because of it.
- A page or the footer saying it is hearing the computer when it is not.

## Approaches

1. **macOS's own audio tap. Picked.** A small helper taps what the Mac plays. Nothing to install; macOS asks once for permission. Works with any call app.
2. **A loopback driver.** Almost no new code, but every person installs a driver and reroutes their sound. Too high a barrier.
3. **Talkman joins the call.** Ties it to one call service, and is the older direction.

Jason picked the first on 2026-12-15.

## How it works

1. **The tap.** A small Swift program, `voice/tap/`, asks Core Audio for a tap on everything the Mac plays (a process tap, in macOS since 14.4). It writes the sound to its output as 16 kHz, one channel, 16-bit, the form the listener already uses. It does nothing else. `setup.sh` builds it with `swiftc` into `~/.talkman/bin`, outside the repository.
2. **A second listener.** `listener.mjs` gains a third source beside the microphone and a recording: a program's output. The hearing starts a second thread of it for the computer, with its own copy of the model and its own stretches. Two people talking at once, one in the room and one on the call, are not blurred into one sentence.
3. **Hand-off.** A stretch from the computer goes through the same `give()` as one from the microphone. Take-back, the queue and the undo steps stay exactly as they are. The session's record of each stretch says which source it came from.
4. **Permission.** macOS asks once whether the terminal may record system audio. If only silence arrives, pi says where to allow it, as it does for the microphone.

## What Jason sees

- Computer audio is **off each time Talkman starts**. With it on, anything played becomes an instruction, so it is asked for.
- The toolbar gains a button beside the microphone. It is lit while the computer is heard. It is not shown when this pi cannot hear the computer at all.
- `/voice computer` switches it in the terminal. `/voice` alone switches all listening, as now, and computer audio goes off with it.
- The footer says `voice · listening · computer` while it is on.
- If the helper has not been built, pi says so with the one command that builds it.

## What pages are told

One more thing in the state: `computer?: "on" | "off"`. Not there when this pi has no way to hear the computer, which is also so until the tap has been built. A page asks for a switch with `POST /say` and `{ type: "computer" }`, as it does for the microphone. The hearing says on `talkman:voice` whether the computer is heard, and the mode tells the pages.

## Tests, first

- `stretch` and the listener: a program's output is heard as the microphone is. The test's "program" plays a recording to its output.
- Words: a stretch from the computer and one from the microphone, close together, both reach pi, in order, each whole.
- The switch: `/voice computer`, and a page's ask, start and stop the second listener; `/voice off` stops both; it is off at the start.
- The page layer: the button shows, lights, and hides, by what the page is told.
- The helper missing, and silence from it, each say what to do.

The real tap, like the real microphone, is not tested by a machine. It is tried by hand.

## First, a short trial

Before the rest is built, the tap is tried on its own: does it build with `swiftc` on this Mac, does macOS ask the terminal for permission, and are the words from a call as good as from the microphone? If the tap cannot be made to work from a terminal, this design comes back to Jason before anything else is built.

## My calls, not Jason's

- Two listeners with a model each, rather than one mixed sound. It costs about 660 MB more memory while on.
- Off at each start.
- The helper is built on the designer's machine by `setup.sh`, not shipped built.
- The same level and quiet settings for both sources.
