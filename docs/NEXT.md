# What to work on next

Written on 2026-11-30 from what Jason said at the end of that day's session, for whoever picks Pablo up next. Read this before starting. `README.md` says how Pablo works today; this says what matters.

Where this file quotes Jason it says so. The rest is a summary of what he said, and the section "Where the code stands" is the previous session's own report.

## The `storybook` branch, 2026-12-03

Jason could not get to the pages he wanted to work on: the app sits behind nginx and a sign-in. A story has none of that, and is one component at a time, which is what Pablo works on. So this branch opens a project through its Storybook. The design he approved is `docs/superpowers/specs/2026-12-03-storybook-design.md`, the plan is beside it in `plans/`, and `README.md` ("Stories") says how it works.

His rule for content, in his words: changes "to the actual code" are "what I'm actually changing"; a change to something fed by mock data must still work ("I don't want to run into walls or hit errors") and is "just for the sake of this session". The mark on such a step "has to be quiet. I don't want to be distracted." A story edit made with a code change, to keep the story working, is committed ("Commit those").

Seen working on 2026-12-03, on a copy of the `cloud` app of his `web` monorepo (2,087 stories), with a scripted stand-in for the models: the picker listing its stories; a story shown bare; a title changed by pointing at it, which went to the story's file; a change to the component; a new prop with the story passing it; going back and forward across all three; and a commit that held the component and the new prop in the story, and not the title. Not seen with a real model.

What is left, most useful first:

1. **Try it with real models.** Everything about `<data>` rests on the model choosing it when the text comes from the story. The harness tells it where the text is written; whether a weaker model takes the hint is not known.
2. **Installing in a session's copy.** A session is a fresh worktree with no `node_modules`. The host installs before starting Storybook, which on a large monorepo takes minutes and can rewrite the lockfile. For the check the copy was given links to an existing install. Worth doing properly: link or reuse the checkout's install where the lockfile is the same.
3. **What the review of the branch left.** A fresh reviewer went over the whole branch on 2026-12-03 and six of its findings were fixed (the agent's copy of the story going stale, a retried or early message losing the story, the second look not seeing the story, a story with no component, the version to commit being taken on the model's word, and the model not being told which story is open). Left, all small: a message sent while another is being answered can take the wrong number; changes to a story are told apart by their text, so the very same change made, undone and made again around a commit can be miscounted; a file with Windows line endings may be committed with them mixed; and for about two seconds after a reload a message goes without the story.
4. **Centring, seen with a stand-in only.** Since 2026-12-03 a story is moved to the middle at 100% and in the device views (`web/frame/centre.ts`). What counts as drawn is any element with text, an image, a fill, a border or a shadow; a story whose only drawing is an empty wrapper with none of those is not moved.
5. **Mock data kept somewhere unusual** is taken for code, and would be committed. A setting, if it happens.
6. **A project with no Storybook is shown as its app**, as on `main`: the file picker, "Create new component", the 100% view of one component. Decided after Jason found such a session a dead end on 2026-12-03. Whether a project that has a Storybook should also be able to open a component with no story is not decided.

## The direction since 2026-12-02: the harness, not the model

After a day spent partly on comparing models, Jason corrected course: "You're solving this by testing model combinations. We have a model selector, and some models will always do better than others. What we need to design is the harness, so that it works with whatever model is chosen."

What is fixed, in his words: "a fast, human-in-the-loop way to direct UI changes, where I see each change quickly and I'm the judge of the result." Two things he does not want: something that only works for certain models, and something that only works for certain code or kinds of problems. How it should feel: very minimal, not a terminal; voice, typing, pointing; results appear in front of him; a tiny sign when it needs longer; no errors shown, the system fixes those; "it never tells me a change happened when it didn't"; undo and redo with the model at the same point as him. Everything else he described he called his best understanding, not a spec.

What was agreed, in the order it is being built:

1. **Every message is sent on purpose and always gets an outcome.** Built on 2026-12-02. Command held by itself is the talk key (Space got in the way of the design's own keys); what is said is sent as one message on letting go; a typed message is the same thing. A message the fast brain does nothing about is gone over by the slower model, and when nothing comes of it the designer is told, with "Try again" on Return and "Think harder". Pointing is a mode that starts on, switched in the toolbar or with S, not a key to hold. Seen in a browser with a scripted stand-in: the card, Return, and the talk key's messages reaching the agent. Not tried with a real voice: holding Command and speaking has only been checked by its parts. Listening with the microphone left open still works as it did, and there the model still decides what is a request.
2. **The harness knows the target.** Built on 2026-12-02, as far as measuring goes. What is pointed at or selected is the target. The page says where in itself it is and how large, the model is told its size with everything else about it, and every change is measured against it: what changed in itself somewhere else is said apart, in the caption, in the record of the turn and to the judge and the second look. It is evidence, not a gate, because some requests are meant to change something outside what was pointed at. Seen in a browser with a scripted stand-in: the button selected, an edit made to the heading, and "What was pointed at did not change in itself ... Outside what was pointed at: the heading". Not seen with a real model. Not done: nothing is held back on this evidence yet (that is 3), and the measuring tool does not point (that is 6).
3. **Check before showing.** Built on 2026-12-02 for a design made from nothing. Every edit is drawn on the hidden canvas first. One that does not draw is repaired there, unseen; one that would draw the same as what is on screen is held back; both then go to the second look, which starts from the held edit and what it measured. What reaches outside the target is not held back: as agreed under 2, that is evidence and not a gate. An edit that only changes what a click does or how something looks when hovered would also draw the same, so the page now reads those too (handlers, and style rules for states it is not in) and lets such an edit straight through. And when the second look finds nothing better than a held edit that drew, the edit is shown after all with "Nothing in view changed": drawing the same is not proof of being wrong, and withholding a right edit and saying it could not be done is the worse mistake. Seen in a Chrome showing the page, with a scripted stand-in: an edit that drew nothing was held and replaced by one that did, an edit that threw was repaired without ever being shown, and a tooltip went straight through. The cost, measured: the designer waits 0.15 to 0.36 seconds longer for each change, of which the page spends 0.10 to 0.14. Not seen with a real model. A project's page cannot do this and is still checked after showing. `PABLO_CHECK_FIRST=0` switches it off. Two things left: the wait could be about halved by doing the check on the page as part of showing a state; and in the first runs about one check in ten stalled for over half a second, once past the limit, which did not happen again in the 18 edits timed afterwards and was not explained.
4. **Undo and redo take the model along.** Built on 2026-12-02. Every question is asked from where the designer is: a change they went back from is told as undone, with what it did then, and a last line says where they are. Redo puts it back. A change they went back from is not gone over again by the judge or a second look. Seen in a browser with a scripted stand-in: Command+Z, a question, Shift+Command+Z, another question, and what the model was given each time. Not seen with a real model.
5. **A narrow slower brain.** Built on 2026-12-02: a key that sends a message there on purpose (Shift+Return, or Shift held with Command), which skips the fast brain and runs the second look's loop of tries drawn out of sight; what was pointed at now goes to every second look; when it cannot do what was asked it can offer up to two things to do instead, which go on the card and are carried out by it when taken; and it stops after three tries or 60 seconds, telling the designer. It may look up three things as it goes: what the page drew for the element on a line (size, place, and the styles a bare element of its kind does not have), and on a project another file by path or name. Seen in a browser with a scripted stand-in, the measurement included; reading a file has only been tested in its parts. Not built: searching inside files for text. Not tried with a real model or with the key held while speaking. Found on the way: taking an offer on the card was sent twice when the page runs in development, which is how it is always run, because it was sent from inside a state update. Fixed.
6. **The measuring tool tests the harness.** Built on 2026-12-02. It points: about half the later requests are made with the pointer on something the stand-in designer picked from what is in view, and the referee is told. It counts what the harness did apart from whether the result was right (drawn out of sight and shown, repaired unseen, held back, shown unchecked, told it could not, left with no outcome, pointer lost, changed outside what was pointed at). And `--against` compares a run with an earlier one pair by pair, which is how a change to the harness is shown to help a weaker and a stronger model both. Seen end to end with a scripted stand-in playing every model. Not yet run with real models: that spends credits and is the next thing to do, with a weaker and a stronger fast model, before and after any further change to the harness. Found on the way: the tool looked for the typing box by its placeholder, which changes when the pointer is on something, so every pointed request lost its pointer. It looks for it by name now.

Building the check turned up why the hidden canvas was slow, which had gone unnoticed while only the second look used it: before putting an edit on screen the canvas waited for two animation frames, and a browser draws hardly any frames for a canvas nobody can see. A check took 1.3 seconds. The wait now ends after a moment where no frame comes (`frame` in `web/frame/look.ts`), which also made every try on a second look about a second faster.

Trying the target for real turned up three faults in what the page reports, all fixed the same day and all of the kind Jason named ("it never tells me a change happened when it didn't"): a reading taken in a window of one size was compared with one taken at another, so the first change after any resize was reported as everything having moved; Pablo's own pointer cursor was reported as a style change in the design; and an edit made to an element that only changed its size was not counted as made to that element. `README.md`, "What Pablo sees", has how each is handled.

### The first run of the harness as built, 2026-12-02

Kept in `~/.pablo/measure/harness-20261202` (seed 2612) as what later changes are compared against with `--against`. Two fast models, each with Gemma as the slower one, 18 turns each, 9 of them pointing.

| | DeepSeek Flash | GPT-6 Luna |
| --- | --- | --- |
| Right (first time, or put right) | 8 of 18 (7 + 1) | 14 of 18 (13 + 1) |
| Wrong | 7 | 3 |
| Answered in words | 1 | 0 |
| Told it could not | 2 | 1 |
| Left with no outcome at all | 0 | 0 |
| Pointer placed, and the page had it | 9 of 9 | 9 of 9 |
| A change outside what was pointed at | 2 | 3 |
| Edits drawn out of sight and shown | 13 | 16 |
| Wait for that check, median | 0.27 s | 0.28 s |
| Shown unchecked (no answer in a second) | 2 | 0 |
| Repaired unseen, held back | 0, 1 | 1, 0 |
| First change after, median | 1.9 s | 5.1 s |

Both are worse than the long runs earlier the same day (DeepSeek 39 of 48 right first time, Luna 42 of 47), and slower to a first change (1.1 to 1.2 s and 1.9 to 2.3 s then). That is not a like-for-like comparison and says nothing certain about the harness: the requests were different ones, half of them pointed, there are only 18 turns for each model, and one design went badly for DeepSeek (four of six). Of the time to a first change, the check is a quarter of a second; the rest is the model answering (1.4 s for DeepSeek, 4.0 s for Luna, median).

What it did show about the harness, each seen in the record:

- **A question was answered with a change, for both models.** "Should we keep the totals right aligned?" The fast brain did nothing. Because every message sent on purpose gets an outcome, it went to the slower model, which is told to "make the change, or answer the question", and it made a change. Before step 1 this was "nothing done". The slower model has to be told that a question gets an answer and no change.
- **A marker of the edit format ended up in the design.** One DeepSeek edit left a line of `=======` in the file, where it showed as text and stayed for three states. Such a line can be refused outright, whatever the model.
- **Stray text from broken markup** ("/>" inside four switches) was shown by a second look. The canvas accepts markup that a stricter reader would not.
- **A change to something that was not asked about** (a button's colour, four times across both models) is what the referee objected to most. Where something was pointed at, the harness had already measured it as outside, and it was shown anyway, as agreed. This is the evidence for deciding whether that should stay evidence only.
- **Nothing was left without an outcome**, and the pointer was never lost.

The first two were fixed the same day. A line that is a marker of the edit format, brought into the file by an edit, makes the edit a failed one: it is asked for again, or told to the slower model as a try that could not be applied (`leftover` in `agent/pablo/patching.py`). And the fast brain is now told when its words were sent on purpose and are the whole message (`<sent/>`), so that it does not wait for more; both brains are told that a question about the design gets an answer in a sentence and no change, while a request worded as a question is still a request. The second is wording, so whether it holds for a given model is what the next run shows.

The run after those fixes (`~/.pablo/measure/harness-20261202-b`, same seed, same models, compared with `--against`):

| | DeepSeek Flash | GPT-6 Luna |
| --- | --- | --- |
| Right, before and after | 8, then 9 of 18 | 14, then 13 of 18 |
| Wrong, before and after | 7, then 6 | 3, then 3 |
| The question | answered in words, nothing changed | answered in words, nothing changed |
| Shown unchecked | 2, then 0 | 0, then 0 |
| First change after, median | 1.9, then 2.0 s | 5.1, then 2.6 s |

One turn either way is not a difference: the wording of the requests is new each run, and there are 18 turns. What the run does show is the fault that was fixed: both fast brains answered the question in under a second and changed nothing. No edit left a marker in the file in this run, so that fix was not put to the test by it, only by its own tests. Luna's time to a first change halved with nothing in the harness to explain it, so that number is the model's and moves from run to run.

**What is wrong now is mostly one thing.** Of the nine turns the referee marked wrong, eight did what was asked and changed something else as well: a button's background, a row's padding, a height along with a width, an image covered by a new layer. Pablo's own judge let most of these pass (it missed four of DeepSeek's). The page had measured every one of them, and where something was pointed at it had marked the change as outside it. So the next thing for the harness is what to do with a change that is more than was asked: today it is measured, told, and shown. That is a decision about how much the harness should hold back, and it is Jason's.

**Most of those were not the models. They were the pointer.** Looked at one by one the same day: in five of the nine, the edit never touched what was reported as changed. The element had a hover style, the pointer was resting on it (the tool points, as a designer does), and the page read the hover colour as a change the edit had made. A button's background, a table row's, the play button's darker orange. The same in four of the ten turns marked wrong in the first run. So Pablo was telling the designer, its own judge and the referee about changes that had not happened. Reproduced with the stand-in (the report read "background-color #101828 → #4a5565" for an edit that only changed a heading), and fixed: while pointing is on a clear sheet lies over the design and takes the pointer, so the design is never hovered, and what is under the pointer is looked up. After the fix the same case reads "What was pointed at did not change in itself", which is the truth. Pointing, outlining, selecting and measuring were seen to work as before. The cost: hover styles do not show under the pointer while pointing is on.

What is left of "more than was asked" after that is three or four turns in eighteen for the weaker model (a height changed along with a width, padding along with a text size, an image covered) and none clearly for the stronger one. That is the real size of it, and the two runs should be made again before anything is decided about holding changes back: their marks for "wrong" and for "outside what was pointed at" both counted hovers.

**The run after that fix** (`~/.pablo/measure/harness-20261202-c`, same seed, models, designer and referee; the wording of the requests is new each run):

| | DeepSeek Flash | GPT-6 Luna |
| --- | --- | --- |
| Right of 18: first run, second, third | 8, 9, 13 | 14, 13, 16 |
| Wrong: first run, second, third | 7, 6, 1 | 3, 3, 1 |
| Left with no outcome at all | 0 | 0 |
| The question | answered, nothing changed | answered, nothing changed |
| Pointer placed, and the page had it | 9 of 9 | 9 of 9 |
| Shown unchecked | 0 | 0 |
| Repaired unseen, held back | 1, 1 | 3, 0 |
| First change after, median | 1.1 s | 2.7 s |
| Pablo's judge against the referee | agreed on 12 of 13 | agreed on 16 of 17 |

Better for both, which is what a change to the harness has to be. It is one run of 18 turns for each model, so the size of it is not to be leaned on; the direction is what the fix predicted, since the turns that went away are the ones where a hover had been counted. What is still marked wrong is one turn each, and both are real: "make all the text darker" also darkened an icon, and "make this a little narrower" narrowed the whole panel, which the harness had marked as outside what was pointed at. So "more than was asked" is about one turn in eighteen for either model on this evidence, and holding changes back for it does not look worth what it would cost. The judge raised one false alarm and missed one.

**The judge was narrowed on 2026-12-03**, which was the last thing agreed and not done. It is asked only where something measured speaks against a change: part of the edit left the file as it was, the page measured a change outside what was pointed at, or the change drew nothing at all. In the run above it had been asked 30 times in 36 turns; on the 25 with nothing measured against the change it caught nothing and raised a false alarm, and on the 5 with a reason it caught one and raised none. The run made with it (`~/.pablo/measure/harness-20261203-d`, same seed and models, against the third run):

| | DeepSeek Flash | GPT-6 Luna |
| --- | --- | --- |
| Right of 18, third run then this one | 13, then 12 | 16, then 15 |
| Wrong | 1, then 2 | 1, then 2 |
| Questions to the judge for each turn | 0.7, then 0.1 | 0.9, then 0.1 |
| The judge: asked, caught, missed, false alarms | 2, 0, 1, 0 | 1, 1, 0, 0 |
| Left with no outcome at all | 0, then 1 | 0, then 0 |

One turn fewer right for each, which the tool calls worse for both and which one run of 18 turns cannot tell from chance: the requests are worded anew each time. What the run does show is that the judge is asked a seventh as often and raised no false alarm. It does not show that narrowing costs nothing. One of DeepSeek's wrong turns (a switch that was asked to be bigger and only had its knob shifted) had nothing measured against it and so was not put to the judge; whether the judge would have caught it is not known.

DeepSeek's turn with no outcome was the tool's doing and showed a gap in the harness. The stand-in designer said the same sentence twice; the tool, looking in the record for those words, found the earlier request, took this one for dealt with, and typed the next request 0.8 seconds later, while a second look at this one had just begun. The tool is fixed: it counts requests and no longer goes by their words. The gap is real all the same: **a message sent on purpose that is still being looked at again when the next one arrives is dropped without a word.** The second look is stopped as overtaken and nothing is said. A designer who types quickly can meet this. Jason chose to be told. Since 2026-12-03 the earlier message gets a card, 'I stopped on "..." when you went on', with Return to try it again and what was pointed at kept. The card stays when the next message's own change arrives. It is said for messages sent on purpose only; words heard with the microphone left open are let go quietly, as before. Seen in a browser with a scripted stand-in made to be slow.

One of Luna's wrong turns was an edit that drew the same, was held back, and was shown after all when the second look found nothing better. The referee marked it wrong because nothing changed in view. That is the cost of showing a held edit and not saying it could not be done, seen once.

What was stopped: choosing default models by comparison, and the judge as a gate on every turn (done on 2026-12-03, see below). What the measurements say of the judge (wrong on 14 of 131 turns, and one false alarm changed a design that was right) is why: whether a change is what was meant is Jason's to judge, and the system's part is errors that can be measured.

Ideas of his that were taken up or set down, so they are not argued again:

- **Offers with buttons when something cannot be done**: taken up. The offers come from the slower model when it has any (see 5), and are "Try again" and "Think harder" when it has none.
- **A decision model in front as a router** (he named JEV): not now. It would be one more judgment that depends on a model, in front of every change, and the routing that matters is already decided by what can be measured (did the edit apply, draw, stay within the target) and by a key to ask for the slower brain. Worth measuring later, run beside the fast brain and not in front of it.
- **Controls to change things by hand** (the DialKit idea under "Later, not now"): still later, but cheaper than it was. A control that changes a value is one more way of sending a message with an exact target, so it follows from 2 and 3 above.
- **A task list, screenshots as the model's sight, running commands**: not wanted. See the reasons given to him on 2026-12-02 in the session's record; in short, a turn is one action with the designer watching, not every model can see pictures, and the running page is the test.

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

- **Only the design** (asked for and built on 2026-12-02): Pablo's own controls fade away when the mouse rests, and come back when it moves. Command+Period switches them by hand. Holding Command to talk does not bring them back. Seen working in a browser.
- **The caption under a change's name is written for a model, not for him.** With something pointed at it can now read "What was pointed at did not change in itself; 3 other elements moved or resized. Outside what was pointed at: ...". True, and long. What the designer is shown and what the models are given should probably part ways: a few words for him, the full reading for them.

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
