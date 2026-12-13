# Pablo

Pablo is Jason's live design tool. He says what he wants and sees a good, simple result very quickly. It must never leave something half done, and never say a change happened when the files do not show it.

## Where things are

- `pi-mode/` is the new Pablo: a pi package that adds a `/pablo` mode to the normal pi. This is what is being built now. Start with `pi-mode/README.md`. `./pablo` starts it: pi in the mode, with voice.
- `docs/superpowers/specs/2026-12-07-pablo-as-pi-mode-design.md` is the design Jason approved, and the plan beside it in `docs/superpowers/plans/` says how it was built and what was learned about pi.
- `spikes/voice-in/` is a throwaway trial of voice: speech reaches pi as if typed. `spikes/voice-in/runs/` holds the saved test runs, and `runs/all-runs.html` ranks them.
- `docs/superpowers/specs/2026-12-11-current-file-after-edit-design.md` and `2026-12-11-voice-take-back-design.md` are the newest designs.
- `spikes/blank-app/` is an empty Next.js app on port 3400 for trying the mode on.

## Older directions: kept, not continued

`main` and the folders above are the direction now. These older directions stay as a record. Do not build on them, merge them or delete them unless Jason asks:

- `web/`, `agent/` and `host/`: the earlier Pablo (its own page, a Python agent, a LiveKit room).
- The Storybook work, and `docs/NEXT.md`, which was written for it.
- The `tangent` branch: Pablo inside Tangent.

## The order of the work

1. Typing in pi with Pablo's rules, one instruction as one undo step, an outcome line worked out from the files, and a speed measurement. Built, and tried with real models by voice.
2. Voice: a full-duplex model listens with the microphone open, passes what was said to pi close to word for word, and never edits. Text replies unless voice is chosen. Not designed yet; `spikes/voice-in/` is a throwaway trial that uses Chrome's speech-to-text in its place.
3. Pointing: a thin layer over the designer's own page, with nothing showing unless asked for. It also brings back the check that a change drew on screen. Not designed yet.

Each stage gets a short design that Jason approves before it is built.

## Rules

- **General, not fitted.** Nothing in `pi-mode/` may name a project, a design, a demo or a test case. It has to work for any app.
- **The harness, not the model.** A change counts only if it helps a weaker and a stronger model both. Do not fix a problem by choosing a different model.
- **Say only what the files show.** The line Pablo shows when a run ends is worked out by comparing files, never from what the model said.
- **Code location stays invisible.** The designer is never asked to pick, open or name a file.
- **Tests first.** Write the test, see it fail, then write the code. A test that passes at once proves nothing; change it until it can fail.
- **No real model without Jason's say.** Tests use the scripted stand-in in `pi-mode/test/standin.mjs`. Asking a real model costs money.
- **No `node_modules` inside `pi-mode/`.** pi supplies its own packages, and a second copy can get in the way.
- **Commit or push only when Jason asks.** Use the repository's own git identity and never set an author by hand.
- Write to Jason in short, plain sentences. Put what you did first.

## Working on the mode

```bash
cd pi-mode && node --test
```

This needs Node 24 and pi installed (the tests drive pi in its RPC mode against the stand-in; `PI_BIN` names a different pi to use). All tests should pass before and after a change.

After changing the mode's code, `/reload` in pi loads the new version. `/pablo` switches the mode on and off. While the mode is on pi has no shell, so switch it off, or use a pi started without `--pablo`, to run the tests.

pi's own documentation covers extensions, packages, RPC mode and the terminal UI. Read it before guessing how pi behaves, and check a behaviour with a small throwaway extension when the documentation is unclear.
