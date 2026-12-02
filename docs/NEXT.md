# What to work on next

Written on 2026-11-30 from what Jason said at the end of that day's session, for whoever picks Pablo up next. Read this before starting. `README.md` says how Pablo works today; this says what matters.

Where this file quotes Jason it says so. The rest is a summary of what he said, and the section "Where the code stands" is the previous session's own report.

## The one priority: make the core experience rock solid

Before almost anything else, talking to Pablo has to work every time. In Jason's words: "I can talk and it designs, and it's just like an extension of my brain. That is the heart of the experience. It needs to be rock solid."

Today it starts well and then, after a while, struggles or breaks. The goal is to keep performing as it is pushed into edge cases, well enough "to where it would blow anyone away".

Latency is good and is not the problem. Following direction is.

### The test of it

Play a video of the original Pablo demo out loud while Pablo listens. That voice alone should build something close to what the demo builds. The speaker talks fast and in shorthand.

This must not be achieved by cheating. Jason: "I don't want you to cheat and build this into the system in a deterministic way or in a hard-coded way, or I don't want any Goodhart's law going on." No rule in a prompt or in code may mention that demo, its design, or any other test case. Fix the general cause.

### What goes wrong

Jason gave these as examples of kinds of failure, and said he was not asking for these specific cases to be chased down.

- **It believes something is on screen that is not.** He asked for a card that flips over in 3D. The image moved to the back and was gone from the front. Asked to put it back on the front, Pablo answered that it was already there. Pablo reads the source and never sees what is drawn, so the two can disagree.
- **It does nothing.** Often when it seems stuck it simply makes no change. It is not known whether that is rendering, or the model playing safe. It should lean towards acting.
- **It takes words too literally.** In the demo the speaker asks whether a button should say send, submit or enter, then says "all three". Pablo should show three buttons side by side. Instead it kept swapping one label, tried to fit all three in one button, or stopped.
- **Changes do not hold.** Adjusting position or padding, something moves out of place and then jumps back, and he ends up "chasing around" the same thing.

### Where the answer probably lies

These are Jason's guesses at the direction, not decisions. The work is to find out.

- **The right models.** The current pair may not be the right pair.
- **More than two brains.** Possibly fast, medium, and a truly slow one that is a real agent harness in the style of Claude Code, sent off as a task that reports back.
- **Routing.** Something that decides which brain a request needs, so that work needing a smarter model is not attempted by a weaker one first.
- **Showing work in progress.** A marker on the element being worked on while a slower brain is busy with it.
- **The agent needs real tools.** Opening a project often needs an install step before it will run. The agent should be able to get an app started itself, which means something like a terminal. Today the host runs one fixed install and dev command.
- **Seeing the result.** Not something Jason said, but it follows from the first failure above: nothing in Pablo checked what is actually drawn. The first part of this is now built: see the next section.

## What the first recorded test showed, and what is being built

On 2026-12-01 Jason ran his test (84 typed instructions over three sessions) with the session record on, and described five gaps. Each was traced to a cause in the code. He does not say what the test is, and the fixes must not be fitted to it: see the standing rules.

| The gap, in his words | The cause |
| --- | --- |
| What it says and what's on screen aren't connected | Pablo never saw what was drawn. The page answered only "drew" or "error", and the prompt told the model the file "is exactly what is on screen". Everything it reported was written before the change existed. The canvas also changed what the code meant: a lone component sat in a container shrunk to fit it, so a width of 100% was the width of its own content. |
| Doing nothing looks the same as succeeding | Success meant "an edit was produced and the file compiled". 9 of the 84 instructions produced nothing, and others changed only things that are not drawn. With no label from the model, the caption was the designer's own last six words. |
| It doesn't follow the conversation | Each request is a fresh one-shot question. The model gets the designer's last 600 characters run together, none of its own replies, and no record of whether anything worked. Its only memory of its own actions is its own labels, which claim success. |
| Hard cases get no extra thought | The only route to more thought is the fast model volunteering before it tries, judged by size and not difficulty: once in 169 calls. Nothing watches for trouble. The slow model is also one shot, with no way to look at the screen. |
| Changes aren't contained | An edit is free text, and in 12 of 70 edits the model retyped a whole element, regenerating properties nobody mentioned. History is whole-file snapshots, so going back restores a whole old file: 5 of the 6 go-backs Pablo chose undid 2 to 12 later changes. |

The design that answers them together, agreed on 2026-12-02. The first change stays as fast as it is; checking happens after it is on screen.

1. **The canvas reports what it drew.** Built on 2026-12-02, see "What Pablo sees" in the README. The designer is shown the measured change, or that nothing in view changed. The stage was also fixed so a share of the width means what it would on a page. Seen working in a browser on a design made from nothing; not yet run on a real project's page.
2. **A real turn record.** Built on 2026-12-02, see "What Pablo remembers" in the README. Each turn keeps what was said, what Pablo did, the measured effect, and what Pablo said back, and every question to a model includes the recent turns and what is on screen now. Seen working in a browser with a scripted stand-in for the model, because the credits were used up: what reaches the model is right. Whether real models now follow the conversation is not tested, and is the first thing to find out when there are credits. Each question is longer by the turns and the screen (up to about 4,800 characters, roughly 1,200 tokens), which counts against the per-minute limit.
3. **Check after showing, and escalate.** Not built. The fast edit goes on screen as now. Then a check runs against the measurements. If the change failed, did nothing, or the designer signals trouble, a stronger model takes over with tools: measure anything on the page, try an edit out of sight, repeat until the measured result matches, then commit or say why not.
4. **Contained changes.** Not built. Every edit's measured effect is compared with what was asked. Going back reverts only the thing in question; a whole earlier state comes back only when that is what was asked for.
5. **Models chosen by measurement.** Not built. Once the check exists it can score any model on varied, generated requests.

Still unverified from the audit of 2026-12-01, because the test was typed and none of it was spoken: words judged once mid-speech and never asked about again; words dropped when more than 90 are waiting; a correction from speech-to-text undoing a change; run-on speech treated as the tail of one sentence. The first two were confirmed with a scripted model, not in a live session.

## Small things for the interface

- **The history scrubber** does not need to be in the bottom toolbar. Put it somewhere out of the way.
- **No play button** in it. "It's not literally a video. I just need to scrub through it."
- **The slider itself** could later be something better than a line with a circle, along the lines of what DialKit has.
- Other interaction details will take trial and error.

## Later, not now

Jason was explicit that these must not creep into the work above.

- **Controls made on the fly.** Clicking an element produces a set of DialKit-style controls for it (colour, spacing and so on, whatever a properties panel would hold), floating beside where he clicked and gone when he clicks elsewhere. They could be worked out by rule or by a model in the background.
- **A cleaner screen.** Instead of a permanent toolbar, the screen stays empty; when the pointer rests, the toolbar appears there with its keyboard shortcuts, stays if he moves towards it and leaves if he moves away. The toolbar at the bottom is fine for demos for now.
- **Collected preferences.** Per project, a set of aesthetics, `design.md`-style files or skills that can be browsed and switched on or off, to keep a consistent style and to remix.
- **Pattern memory.** Pablo learning patterns as he designs. "Very advanced", and after everything else.
- **Multiplayer.** Several people's pointers on one canvas, each talking to the design.

## Where the code stands

Everything is committed and pushed: `main` on GitHub (`jasPreMar/pablo`).

**Credits run out fast.** The first LiveKit project ran out of both model and speech-to-text credits on 2026-11-30 after one afternoon, and again on 2026-12-01. Pablo was moved that day to a second project, `pablo`, under Jason's personal account; the old keys are kept in `~/.pablo/env-backup/`. It has the same free allowance, and by the morning of 2026-12-02 that was used up too: both the models and speech-to-text refuse with "credit quota exceeded". Until there are credits, or a model on this machine (`local:` in the model settings), Pablo answers nothing. Asking the model on every spoken word is what spends them: any work on models and routing should treat cost as part of the problem.

Built that day, with tests passing but never seen working, mostly because of the credits:

- Building into a newly created blank component.
- Spoken words appearing in the bubble at the pointer, the drawn pointer while the microphone is open, and the message when speech is not being heard.
- The token budget's slow-down levels under real speaking load.
- Changing a component by voice while its preview is showing.

Known gaps:

- Every open Pablo page holds a speech-to-text connection even with the microphone off, which reaches the project's connection limit with a few pages open.
- Component previews work only in Next.js projects.
- An app that needs signing in (the `cloud` app of the `web` monorepo, for one) shows its sign-in page in the canvas. Signing in inside the canvas is untested and unlikely to work with a provider that refuses to load in a frame. The canvas loads the project from `127.0.0.1` while Pablo's page is on `localhost`, so a sign-in the designer already has in their own local dev server does not carry over either.
- A picked component counts as missing 0.8 seconds after its page loads, and a preview is then asked for. A large app takes longer than that to draw its first page, so the agent can be asked for a preview the app was about to make unnecessary.
- Starting a session's app runs the package manager's install, which can rewrite the lockfile in the session's copy. It then shows as a change to commit.
- An edit reaches one file. A new blank component cannot see the project's styling.
- The agent's development reload stopped answering once after a save and had to be restarted.

## Standing rules

- **General, never fitted.** Pablo must work with any design and any kind of project. Keep anything specific to a framework in a small named recipe, and build cases one at a time.
- **This is Jason's personal project.** Commits use the repository's own git identity and are pushed with the personal GitHub account, never the work one. Commit or push only when asked.
- **Jason tests in the browser pane too.** Check your own work in a separate background tab and leave his alone.
- **Do not run the benchmark or eval tools while he is using Pablo.** They spend the same limits.
