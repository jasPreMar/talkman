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

1. **The canvas reports what it drew.** Built on 2026-12-02, see "What Pablo sees" in the README. The designer is shown the measured change, or that nothing in view changed. The stage was also fixed so a share of the width means what it would on a page. Seen working in a browser on a design made from nothing, and later that day on a small Next.js project.
2. **A real turn record.** Built on 2026-12-02, see "What Pablo remembers" in the README. Each turn keeps what was said, what Pablo did, the measured effect, and what Pablo said back, and every question to a model includes the recent turns and what is on screen now. Seen working in a browser with a scripted stand-in for the model, because the credits were used up: what reaches the model is right. Whether real models now follow the conversation is not tested, and is the first thing to find out when there are credits. Each question is longer by the turns and the screen (up to about 4,800 characters, roughly 1,200 tokens), which counts against the per-minute limit.
3. **Check after showing, and escalate.** Mostly built on 2026-12-02, see "Looking again" in the README. The fast edit goes on screen as before. A turn that failed, did nothing, or that the designer says went wrong gets a second look by the slower model, which tries edits out of sight, is shown what each would measurably change, and only then puts one on screen or says why not. Seen working in a browser with a scripted stand-in for the model. Still to do:
   - **Real models.** First run on 2026-12-02, a dozen typed turns on a design made from nothing, once there were credits again. What held: a follow-up that only makes sense with the conversation ("a bit more") did the right thing, "go back to before it got wider" showed the right state, and a tooltip the fast brain twice failed to write was put right by the second look in 2.6 seconds. What it showed wrong, and was fixed that day: the second look's instructions said a try that changed nothing in view had failed, so for a tooltip it tried the same right edit three times and gave up (the instructions now say what "Changed without showing" proves, and a repeated edit is not tried again); and a step named "Price grey, features restored" did only the first half, three of its four changes replacing text with itself, with nothing noticing because something did change (part of a step that leaves the file as it was now counts as trouble). Still untested with real models: a change that shows nothing because of its surroundings, the fast brain's `<rethink>`, a project's page, and anything spoken. The slower model is whatever the slow brain is set to; nothing yet says it is strong enough.
   - **Names that claim more than was done.** Seen in that run: asked again for the same correction, the fast brain showed the earlier state by its name, "Price grey, features restored", which was not true of it. Since step 4 the list of states says so where a name is known not to be what happened.
   - **Projects.** Built the same day: on a project's own page each try is a visible step, measured from the state before the first, and taken back when it is not right. Seen working on a small Next.js project made for the purpose, with the scripted stand-in. Not tried on a large app, on one that reloads the whole page on a change (then nothing is measured, and nothing is gone over), or on a change made in another component's file.
   - **Measuring a chosen element.** The model cannot yet ask for everything about one element. It has the screen reading and what its tries measured.
   - **A wrong change that shows something.** Trouble is only what can be told without judging what was meant. A change that visibly did the wrong thing waits for the designer to say so.
4. **Contained changes.** Built on 2026-12-02, see "Contained changes" in the README. Going back can now take back one change and keep what came after it (`<undo>`), a judge compares what each turn measurably did with what was asked and sends what it finds wrong to a second look, and the list of states says where a name is not what happened. Seen with real models: the undo worked and kept later changes, and the judge passed three good turns without a wrong alarm. Not yet seen: the judge catching a turn that was wrong, which needs the fast model to get one wrong while being watched. That is what the measuring of step 5 is for. The judge is one more call to the slower model for every turn that changes something.
5. **Models chosen by measurement.** The tool is built (2026-12-02): `uv run python -m pablo.measure`, described under "Tests and measurements" in the README. It drives real sessions in a headless browser with requests a model makes up as it goes, and marks each turn with a referee that is neither model under test. No model has been chosen by it yet. What it has done so far is find faults, which is what it is for:
   - Two short runs on the current models (DeepSeek Flash and Gemma), 4 and then 10 generated requests. The second: 8 right first time, 1 answered in words, 1 not done; Pablo's own judge agreed with the referee on 7 of 8.
   - Four faults they showed were in what Pablo measures, and are fixed. Something new was reported as its wrapper alone, so the judge thought its parts were missing. An element the framework reused for another was reported as one thing turning into another. A change in behaviour draws nothing and was taken for a failure, so a correct edit was dropped. A judge that was mistaken led to a notice that a good change "could not be made".
   - One was in the second look's instructions: the file it is shown never holds its try, so having made the right edit it made it again and never said it was done. Its question now ends by saying where its last try stands. Not yet seen to work with a real model.
   - Its first runs measured nothing at all, because its page was on port 3210, which a running Pablo's host listens on. It now uses 3310 to 3312, refuses a port in use, and checks that the canvas draws.
   - **The first comparison** (2026-12-02, seed 33): the same fast model (DeepSeek Flash) with two slow ones, three designs and five requests each, so 15 turns a pair.

     | Slow model | Right first time | Put right | Answered | Wrong | First change | Judge agreed with referee |
     | --- | --- | --- | --- | --- | --- | --- |
     | Gemma 4 31B (the default) | 13 | 1 | 1 | 0 | 1.1 s | 13 of 13 |
     | Gemini 4 Hydrogen | 14 | 1 | 0 | 0 | 0.7 s | 14 of 14 |

     Nothing in it separates the two: one turn is one in fifteen, and the requests were not the same words. No default was changed. What it does show is that the checking works: each pair had one turn that was wrong at first (the judge and the referee both said so) and right after the second look, at its first try. No turn was left wrong, and the judge raised no false alarm.
   - One needless second look in that run, fixed after it: a reply whose first edit changed nothing and whose second did the job was taken for trouble, and the designer was told the change "could not be made" when it had been. Only a turn that leaves nothing on screen is now trouble for certain; anything else goes to the judge.
   - **The second comparison** (2026-12-02, seed 77): three fast models with the same slow one (Gemma), four designs and six requests each, so 24 turns a model. The requests were made harder for it: two changes in a sentence, one thing in relation to another, one of several similar things, a change in behaviour, a rearrangement, everything of one kind, asking again, changing one's mind.

     | Fast model | Right first time | Put right | Wrong | Not done | Answered | First change, edits only |
     | --- | --- | --- | --- | --- | --- | --- |
     | DeepSeek V4.1 Flash (the default) | 21 | 1 | 2 | 0 | 0 | 1.9 s |
     | Gemini 3.8 Flash | 19 | 1 | 3 | 0 | 1 | 3.1 s |
     | GPT-6 Luna | 22 | 0 | 1 | 1 | 0 | 1.4 s |

     No default was changed. DeepSeek and Luna are level on getting it right (22 of 24 in the end, each) and Luna was the quicker by half a second; Gemini 3.8 Flash was behind on both. With 24 turns a model, two turns apart is not a finding, and the wording of the requests differed between models. What it is enough for: Gemini 3.8 Flash is not worth switching to, and Luna is worth a longer run against DeepSeek.
   - **What the wrong turns were.** Of the six left wrong across the three, four did what was asked and something beside it (a gap widened while others were tightened, a title's margin changed when its icon was removed, a border's opacity changed with the padding, the wrong changes taken back). One moved the wrong thing. One was "make the card the same width as the button", which neither the fast model nor three tries of the second look managed: sizing one thing by another is a weak spot.
   - **The judge** (Gemma) agreed with the referee on 61 of 69 turns, missed 5 and raised 3 false alarms. The misses are mostly the "something beside it" turns, which it passed. A stronger model as judge is the obvious thing to measure next. The three false alarms were again faults in what was measured, fixed after the run and not measured again: a progress bar that was "missing" because parts without words were not listed (they are now counted); icons "added" when a block was written out again with a smaller icon (an element with the same tag and words is now the same element); and a page's content "removed" when its outer element was made a `<main>` (a changed tag is now said as that).
   - **What the second look did** in those 72 turns: put two wrong turns right (times moved away from a bar they were asked to move towards; a "draggable" bar that had its pointer events switched off), made one change the fast model had failed to make at all, and gave up on the card and the button. The three false alarms set it off needlessly: once it said the design was fine, once it gave up, and once it changed a design that was already right into another the referee also passed. A false alarm is not free.
   - **The third comparison** (2026-12-02, seeds 101 and 102): Luna against DeepSeek on two more sets of four designs, so with the second comparison 72 turns a model on the same designs and kinds of request.

     | Fast model | Right first time | Put right | Wrong | Not done | Answered | First change, edits only |
     | --- | --- | --- | --- | --- | --- | --- |
     | DeepSeek V4.1 Flash (the default) | 58 | 3 | 7 | 3 | 1 | 1.2 s |
     | GPT-6 Luna | 64 | 0 | 2 | 6 | 0 | 1.8 s |

     No default was changed. Right in the end: 61 of 72 against 64 of 72, which at this size is not a difference. What differs is how each fails. DeepSeek acts and is sometimes wrong: seven turns left wrong against two. Luna is more careful and sometimes does nothing: four plain requests were answered with `<wait/>` and nothing happened, against none for DeepSeek ("show the chosen file name below the button" was one). And Luna was slower by about half a second on two sets of three.
   - **Doing nothing is the failure with no net under it.** A wrong change is measured, judged and gone over. A request the fast model lets pass as nothing to do is none of those: the record says "nothing to do" and that is the end of it. This is the first numbers on it (4 of 72 for Luna), and it is the gap Jason named second. The next thing to build: when a finished phrase is let pass, have the judge say whether something was asked, and send it on if so. It costs a call to the slower model for every phrase let pass, which with speech is many.
   - **One more fault in what is reported, fixed.** A change that only resizes or moves its target was not named: "make the dot a little bigger" read as a neighbour getting narrower, with the dot among "7 other elements moved or resized". The agent knows which lines an edit changed and the page knows which line each element is written on, so the element the edit was made to is now described first. Most of the judge's false alarms in this comparison came from this. The runs were marked again from their records with the better report (`--remark`), and the referee's marks did not change.
   - Next: the check on doing nothing, above; a stronger judge (Gemma agreed with the referee on 117 of 131 turns over these runs, missing 6 and raising 8 false alarms, most of them from reports since fixed); and the same with speech, which nothing here measures. It spends the same per-minute limits as a Pablo in use: not while Jason is designing.

Still unverified from the audit of 2026-12-01, because the test was typed and none of it was spoken: words judged once mid-speech and never asked about again; words dropped when more than 90 are waiting; a correction from speech-to-text undoing a change; run-on speech treated as the tail of one sentence. The first two were confirmed with a scripted model, not in a live session.

## Small things in what Pablo reports

Seen in the first run with real models, none of them wrong, all of them harder to read than they should be:

- A change of colour is reported as `border-color`, `caret-color`, `color` and five more, in that order, because the others follow `color` and come first in the alphabet. What follows another property with the same change should be said once, by the property it follows.
- Elements that moved (a button put above a list) are reported as added, because the framework made them again in a new place.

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

**Credits run out fast.** The first LiveKit project ran out of both model and speech-to-text credits on 2026-11-30 after one afternoon, and again on 2026-12-01. Pablo was moved that day to a second project, `pablo`, under Jason's personal account; the old keys are kept in `~/.pablo/env-backup/`. It has the same free allowance, and by the morning of 2026-12-02 that was used up too. Later that morning Pablo was moved to a third project, also called `pablo`, under another account with far more credits (the CLI now calls the second one `pablo-old`; its keys are in `~/.pablo/env-backup/pablo-old/`). Asking the model on every spoken word is what spends them: any work on models and routing should treat cost as part of the problem.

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
