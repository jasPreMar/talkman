# Talkman

Talkman is Jason's live design tool. He says what he wants and sees a good, simple result very quickly. It must never leave something half done, and never say a change happened when the files do not show it.

## Where things are

- `pi-mode/` is the new Talkman: a pi package that adds a `/talkman` mode to the normal pi. This is what is being built now. Start with `pi-mode/README.md`. `./talkman` starts it: pi in the mode, with voice.
- `docs/superpowers/specs/2026-12-07-talkman-as-pi-mode-design.md` is the design Jason approved, and the plan beside it in `docs/superpowers/plans/` says how it was built and what was learned about pi.
- `voice/` is Talkman's hearing: the microphone is heard from the terminal, a model on the machine turns it into words, and they reach pi as if typed. The mode's package brings it along. Start with `voice/README.md`. It needs `sh voice/setup.sh` run once.
- `spikes/voice-in/` is the record of the first voice trial, which listened through a page in Chrome: `runs/` holds its saved test runs, `runs/all-runs.html` ranks them, and `measure/` measures a session.
- `docs/superpowers/specs/2026-12-13-terminal-voice-design.md`, `2026-12-11-current-file-after-edit-design.md` and `2026-12-11-voice-take-back-design.md` are the newest designs.
- `docs/superpowers/specs/2026-12-16-dialkit-mode-design.md` is the design of the dials: after each change, a panel of DialKit dials for it, baked into plain code at the next request. The code is in `pi-mode/dials/`, and "Dials" in `pi-mode/README.md` says what it does.
- `pi-mode/memory/` is the design memory: each decision the designer makes is written down, a pattern agent keeps a book of patterns from them, judged by `what-is-a-pattern/SKILL.md` there, what is settled goes to the model, and each correction puts the book right. "Patterns" in `pi-mode/README.md` says what it does.
- `spikes/blank-app/` is an empty Next.js app on port 3400 for trying the mode on.

## Older directions: kept, not continued

`main` and the folders above are the direction now. These older directions stay as a record. Do not build on them, merge them or delete them unless Jason asks:

- `web/`, `agent/` and `host/`: the earlier Talkman (its own page, a Python agent, a LiveKit room).
- The Storybook work, and `docs/NEXT.md`, which was written for it.
- The `tangent` branch: Talkman inside Tangent.

## The order of the work

1. Typing in pi with Talkman's rules, one instruction as one undo step, an outcome line worked out from the files, and a speed measurement. Built, and tried with real models by voice.
2. Voice: the microphone is off until it is switched on (the page's microphone, or `/voice`), and from then what is said reaches pi close to word for word each time the speaker goes quiet. Built in `voice/` with a model on the machine (`docs/superpowers/specs/2026-12-13-terminal-voice-design.md`). Replies are text.
3. Pointing: a thin layer over the designer's own page, with nothing showing unless asked for. The first part is built (`docs/superpowers/specs/2026-12-13-pointing-design.md`, and "Pointing" in `pi-mode/README.md`): a key held on the page, a box and label on what is under the pointer, a click to lock one thing or several, `/point` to set the keys, and what is pointed at told to the model with what is asked. Measuring, and the check that a change drew on screen, are not designed yet.

Each stage gets a short design that Jason approves before it is built.

## Rules

- **General, not fitted.** Nothing in `pi-mode/` may name a project, a design, a demo or a test case. It has to work for any app.
- **The harness, not the model.** A change counts only if it helps a weaker and a stronger model both. Do not fix a problem by choosing a different model.
- **Say only what the files show.** The line Talkman shows when a run ends is worked out by comparing files, never from what the model said.
- **Code location stays invisible.** The designer is never asked to pick, open or name a file.
- **Tests first.** Write the test, see it fail, then write the code. A test that passes at once proves nothing; change it until it can fail.
- **No real model without Jason's say.** Tests use the scripted stand-in in `pi-mode/test/standin.mjs`. Asking a real model costs money.
- **No `node_modules` inside `pi-mode/`.** pi supplies its own packages, and a second copy can get in the way. `voice/` has its own, for the two packages that hear, and nothing of pi's.
- **Commit or push only when Jason asks.** Use the repository's own git identity and never set an author by hand.
- Write to Jason in short, plain sentences. Put what you did first.

## Working on the mode

```bash
cd pi-mode && node --test
```

This needs Node 24 and pi installed (the tests drive pi in its RPC mode against the stand-in; `PI_BIN` names a different pi to use). All tests should pass before and after a change. The hearing has its own: `cd voice && node --test`. Where the page says each element is written has a test on a real development server, to run after any change to how `overlay.js` finds lines: `cd spikes/lines && node --test`. What draws a change while it is typed (`pi-mode/stream`) has a second test, the recorded edits of real models typed again, to run after any change to that folder: `cd spikes/stream && node --test`. The dials have a test on the real DialKit and a real development server, on a copy of the blank app on port 3417, to run after any change to the dials code in `overlay.js`, to `pi-mode/dials/setup.ts` or `rules.ts`, or to the DialKit version: `cd spikes/dials && node --test`.

The types are checked too, from `typecheck/`, which has the packages the check needs so that `pi-mode/` has none: `cd typecheck && npm install && npm run check`. It covers the TypeScript of `pi-mode/` and `voice/`, the hearing's `.mjs` files, and `overlay.js` and the extension's page scripts through their JSDoc comments. It must pass with no errors before and after a change, and it runs on every pull request. What a page says to pi is one list of kinds in `pi-mode/said.ts`: a new kind goes there first.

After changing the mode's code, `/reload` in pi loads the new version. `/talkman` switches the mode on and off. While the mode is on pi has no shell, so switch it off, or use a pi started without `--talkman`, to run the tests.

pi's own documentation covers extensions, packages, RPC mode and the terminal UI. Read it before guessing how pi behaves, and check a behaviour with a small throwaway extension when the documentation is unclear.
