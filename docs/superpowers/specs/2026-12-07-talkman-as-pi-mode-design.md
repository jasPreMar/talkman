# Talkman as a mode of pi: stage one

Written on 2026-12-07 after Jason said the pi coding agent works well, that Talkman's own page gets in the way, and that the Tangent integration has friction he wants to sidestep for now. Approved by Jason on 2026-12-07.

## Why

In Jason's words: "strip it down to its essence and run pi ... this is sort of a mode that pi goes into", used "in terminal or something", with the preview in his own browser. "No pointing or voice yet. We start with speed." Voice comes after that, with a full-duplex model, and pointing only after voice.

The goal behind it has not changed: say what you want, see a good, simple result very quickly, and never be left with something half done or be told a change happened when it did not.

## What stage one is

Talkman becomes a pi package: a folder in this repo that pi loads. You run the normal pi in a project's folder, with the project's own dev server and your own browser showing it. Typing `/talkman` switches the mode on, and again switches it off. Nothing else of Talkman runs: no page, no Python agent, no LiveKit room.

While the mode is on:

1. **It works the way Talkman works.** The rules that made this week's sessions good are added to pi's prompt: change only what was asked; make every edit a request needs in the same reply, across files when needed; stop when the request is done; do not explain or plan; a question gets one short sentence and no change; praise gets nothing.
2. **It only reads and edits.** Its tools are read, search, edit and write. No shell. That is what Talkman's pi has today, and fewer tools is also faster.
3. **One instruction is one step.** Before pi's first write to a file in a run, the mode keeps what the file held. When the run ends, those files together are one step. `/undo` and `/redo` put a step back or forward without asking the model, and the model is told at its next turn, so it is at the same point as you. A file made by the step is removed by undoing it. If a file was changed by something else since, undo leaves that file alone and says so.
4. **It says what happened, from the files.** When a run ends the mode shows one line it worked out by comparing files, not from what the model said: which files changed, or that nothing changed, or that an edit could not be made. In this stage that is as far as it can see. Whether the change drew on screen comes back with the page hook in stage three.
5. **The session stays warm.** Today every instruction is a fresh question with the screen and the file packed in. In pi the conversation carries on, so after the first change the file is already known and the next edit is one model call with a cached prompt. The first instruction in a project is the slow one, because pi has to find the file.

The model is whichever one pi is set to use. LiveKit Cloud and `uv` are not needed for this stage.

## Speed

One number: the time from pressing Return to the file being written, with how many model calls it took. A small script drives pi over its RPC mode on a sample app with a fixed list of requests, and records both. It is run three ways: plain pi, pi with the mode, and today's Talkman. That shows what the rules buy and where the time goes before anything is tuned.

What is tried after that, each kept only if it helps a weaker and a stronger model both: the tool list, thinking set low or off, wording that gets the edit into the first reply, and what is put in front of the model at the start of a session.

The wiring is tested with a scripted stand-in model, as now. The speed number needs a real model and is not run without Jason's go-ahead.

## Not in this stage

Voice, pointing, any page or toolbar of Talkman's own, Tangent, a transcript, a file picker. Today's Talkman and the Tangent branch stay as they are; nothing is deleted. The Tangent pull request is a draft.

## What would make it a failure

- It tells you a change was made that the files do not show.
- A request that needs several edits is left half done.
- Undo takes back half an instruction.
- It only works for some models, or anything in it names a project, a design or a test case.
- It turns into a general coding agent with plans and task lists.

## Approaches

1. **A mode inside the normal pi (picked).** pi's extensions can add to the prompt for a run, choose the tools, see and block every tool call, add commands and keys, and send a message into a running turn. Its own "plan mode" example is built the same way. It installs with one command, it is the thing Jason described, and pi can work on it.
2. **Our own `talkman` command on pi's library.** Today's runner grown into a terminal program. Full control, but we would rebuild the terminal and session handling pi already has, and it is a separate program, not a mode.
3. **Today's agent with a terminal in front.** Keeps the on-screen checks, and keeps everything that was to be stripped: the room, the Python agent, `uv`.

## Left to the builder

Where the package folder sits and what it is called; how steps are kept across a resumed session; the key for undo; the wording of the status line; the sample app and requests for the speed script.

## Needed from Jason

- pi is not installed for everyday use on this machine. It needs installing and signing in to a model provider, which is his to do.
- A go-ahead before the speed number is measured with a real model.

## After this, in outline

Each gets its own design when it is reached.

- **Voice.** A full-duplex model listens with the microphone open. Its one job is to pass what was said to pi, close to word for word, and to stop or redirect a run when Jason corrects himself. It never edits. It answers in text unless voice is chosen. To be checked before building: that the model can be held to text, and what an hour costs that way.
- **Pointing.** A thin layer over Jason's own page, not a page around it, with nothing showing unless asked for. It also brings back the check that a change drew on screen.
