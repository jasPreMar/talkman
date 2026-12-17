# Edit by line: the model points at lines and types no old code

A short design for Jason to approve. Nothing here is built yet.

## Why

The wait for a change is mostly the model writing. Measured on 14 voice sessions (about 600 changes), the model's time for an edit is close to a straight line: about 1 second fixed, then 5.7 ms for every token it writes on Sonnet (7.3 on Opus, 3.8 on Haiku). So the way to shorten it, without changing the model or its reasoning, is to have it write less.

Two things it writes today are not the change itself.

**Old code, typed back.** pi's edit tool finds its place by exact text, so for every edit the model first types the code that is already there.

| | Share of what an edit types | Time, typical edit | Time, slow end | Share of all model time |
|---|---|---|---|---|
| Card test runs (2026-12-11) | 24% | 0.3 s | 0.9 s | 10% |
| Real work (evening of 2026-12-12) | 35% | 0.5 s | 2.4 s | 19% |

**A whole file, written again.** The write tool is allowed on a file the model already knows, and it uses it: 16 times in the real-work sessions, 95 seconds, 14% of all model time there.

The earlier design (`2026-12-11-current-file-after-edit-design.md`) set this aside as approach B, on a measured 0.2 to 0.3 s per edit on Sonnet. That number holds for the card test. It is about twice that on real work, where the pieces being changed are larger, and it is a fifth of everything the model does there. That design also said this needs the model to have a current picture of the file first. It now does.

## The change

In Talkman's mode only. With the mode off, pi's tools are exactly pi's own.

1. **Lines are numbered where the model sees a file.** What the read tool gives, and what is shown after each edit, has each line's number in front of it, set apart by a mark that does not occur in code (`12│`).
2. **An edit names lines.** The edit tool keeps its name and takes, for one file, a list of `{ from, to, text }`: put `text` in place of lines `from` to `to`. With `to` one less than `from`, `text` goes in before line `from` and nothing is taken out. Empty `text` takes the lines out. Every edit in one reply counts lines as the model was last shown them, the same way pi's edits all match the original file. They may not overlap.
3. **A stale number never lands.** The mode keeps, for each file, the text the model was last shown. If the file on disk is not that text (Jason saved it, another tool changed it, an undo moved it), the edit is not made, and the model is shown the file as it is, to try again. The same when it has not seen the file at all.
4. **Write makes new files only.** Write to a file that exists is not made; the model is told to change it with edit, and is shown the file. Replacing every line of a file is still possible, as one edit from line 1 to the last.
5. **The rules say so**, in the two lines of `rules.ts` that speak of editing. Nothing else in the role changes.

After an edit, the model is shown the file as it now is, with its new numbers, as today. The run still ends at its edits. Undo, the outcome line and the page's channel are untouched: they work from the files.

## What the designer should notice

- A typical change arrives a little sooner; a large one noticeably sooner.
- Nothing else. No new words on screen.

## The risk, and how it is met

With old text, a wrong place fails loudly: the text does not match and the model is asked again. With numbers, a wrong number changes the wrong lines and nothing complains. Three things stand against that:

- The model never counts. The number is printed on every line it is shown, and it is shown the file fresh after every edit.
- The stale check above.
- The test below counts edits that landed in the wrong place. If there are any that the old tool would have caught, each edit also gives the first few characters of its first line, checked before anything is changed. That costs a few tokens an edit, so it is added only if the test shows the need.

The other known worry, from the earlier design: a model copies the line numbers into the code it writes. If every line of an edit's text begins with the number mark, the marks are taken off. This is tested with the stand-in, and looked for in the real runs.

## How it is judged

On the cloud rig (`spikes/rig/`), the 35-line card test at step pace, on Sonnet and on Haiku, so that it is shown to help a weaker and a stronger model both. Against the rig's run of the same test with pi's own edit tool:

- Tokens written per change, and the time from the edit starting to arrive to the file written: both should fall by about a fifth.
- Changes made out of 35: must not fall.
- Failed edits, edits in the wrong place, page errors: must not rise. Wrong-place edits are counted by reading each change against what was said.
- Whole-file writes of a known file: none.
- The finished card, by eye, beside the baseline's.

The card test understates the gain, because its edits are small. If it passes, Jason uses it for real work and the session is measured the same way as the table above.

If changes made falls, or wrong-place edits appear and the check in the section above does not end them, it comes out.

## What it costs

- A tool the model has not met before, described in its prompt. Models are trained on text-matching edits; this is the main unknown, and the reason for testing Haiku.
- A little more to read: about two tokens a line for the numbers, on a file shown after every edit. That is more to pay for, not more to wait for.
- When the model tries write on a known file, one refused call and a second request. The rules tell it not to, so this should be rare; the rig counts it.

## With streaming render

The streaming-render spike draws an edit while the model is still typing it, by working out the finished file from the part of the edit that has arrived. Today it must wait for the old text to be typed before it knows where the change goes. With lines, the place is known from the first few tokens, so drawing can start sooner by the same 0.3 to 2.4 seconds. Both wrap the same edit tool, so whichever is built second is built on the first. That is to be agreed with the thread doing that work before either is merged.

## Approaches considered

- **A. Lines by number.** This design.
- **B. Keep text matching, but ask for less of it** (only as much old text as makes the place unique). pi's tool already says this, and the model still types 24 to 35%. Asking again in the rules is the kind of fix that did not stop rereading.
- **C. Lines by number with a check code on every line** (a short code printed beside each number, given back with the edit). Safest against wrong places, but more to read on every line and more for the model to copy exactly. Kept as the fallback described under the risk.
- **D. Less reasoning before an edit.** Jason said no on 2026-12-12.

## Not included

- No change to reasoning, to the model, or to voice.
- No change to what a run is, to undo, or to the outcome line.
- Nothing about the fixed second before the model's first output: half of it is the model starting, and the size of the conversation makes no difference to it.

## Tests, written first

With the stand-in model, in the mode's own tests:

- A read in the mode shows numbered lines; with the mode off it is pi's own.
- An edit of lines 3 to 5 replaces exactly those lines; an insert before a line takes nothing out; empty text removes lines.
- Two edits in one reply both count lines as last shown, and land right whichever order they are given in.
- Overlapping edits are refused, and nothing is changed.
- A file changed on disk since it was shown: the edit is refused, nothing is changed, the file is shown, and the run carries on for the model to try again.
- An edit to a file never shown is refused in the same way.
- Text whose every line begins with the number mark has the marks taken off.
- Write to a new file works; write to a file that exists is refused and the file is shown.
- One thing asked is still one undo step, and the outcome line still comes from the files.
- With the mode off, edit and write are pi's own.

## My calls, for Jason to check

- The tool keeps the name `edit`, so the rules and the page's "file being edited" keep working.
- Numbers only at first; the check on the first characters of a line is added only if the rig shows wrong-place edits.
- Refusing write on a known file, and not quietly turning it into an edit: the model should learn from the refusal, and a quiet change would hide what it did from the measurements.

## As built (2026-12-12)

Built as above, with the stand-in tests listed, in `pi-mode/lines.ts` (the lines), `pi-mode/linetools.ts` (the three tools) and a few lines of wiring in `pi-mode/extension.ts`. Three things differ from the design or add to it:

- **It is a trial behind a switch.** Editing by line is on only when pi is started with `TALKMAN_EDIT=lines`. Without it the mode is exactly as before, and every earlier test runs unchanged. This is so the two ways can be run side by side on the rig, and so nothing changes for Jason until it has been judged. Making it the default is a one-word change, and then the earlier tests that edit by text in the mode are moved over.
- **The page is told where an edit is from its numbers**, as soon as both have arrived, which is before any of the new text. With text matching it has to wait for the old text to be typed.
- **After an undo or redo, the next edit to that file is refused once and the file shown**, because the file is no longer what the model was last shown. That is one extra request after an undo. It could be saved by showing the model the file in the note it already gets about the undo; not done here.

In the terminal, the result of an edit by line shows as plain text and not as pi's coloured diff. The designer is looking at the page, so this is left.

## What the rig showed (2026-12-12)

The 35-line card test at step pace, one run of each. Two runs of one set-up differ by about half a second on the typical wait, so a smaller gap means nothing.

| | Changes | Tokens written | Characters in edits | Of those, old text | Time typing the edit | Typical wait to file written | Failed edits | Whole-file writes |
|---|---|---|---|---|---|---|---|---|
| Sonnet, by text | 32 | 15,076 | 17,679 | 4,565 | 1.06 s | 3.2 s | 0 | 4 |
| Sonnet, by line | 30 | 13,603 | 14,955 | 0 | 0.50 s | 3.8 s | 1 | 0 |
| Sonnet, by line, earlier run | 31 | 15,060 | 16,566 | 0 | 0.66 s | 3.0 s | 0 | 0 |
| Haiku, by text | 28 | 21,502 | 17,222 | 4,611 | 0.46 s | 3.7 s | 1 | 0 |
| Haiku, by line | 27 | 20,769 | 13,609 | 0 | 0.12 s | 3.5 s | 1 | 0 |

- **It works.** Both models edited by line from the first try. All four cards came out whole and alike in quality, with no page errors and no sign of an edit in the wrong place. No line numbers were copied into the code. The one failed edit by line in each full run is the first edit of the session, made before the file had been read; it was refused, the file was shown, and the second try was made.
- **It is not faster on this test.** The time spent typing the edit about halves. But the model reasons a little longer before it starts (Sonnet 3,900 reasoning tokens by text, 4,400 to 5,400 by line; Haiku 11,300 and 12,500), and an edit by line types whole lines again where one by text typed a few words of one. The wait to the file written is the same within the spread.
- **Whole-file rewrites stopped**: 4 by text on Sonnet, none by line.
- **One thing the first run found and the second has fixed.** Left free, the model gave the path after the edits, so the page could not show where the edit was until it was over (outline while typing in 2 of 31 changes). The tool now holds the model to the order of its fields, as pi's own edit does: 27 of 30.

So the card test neither proves nor disproves the gain. That is what the earlier design expected of it: its edits are small.

## What a replay of real work showed (2026-12-12)

The first 70 things Jason said in his session of the evening of 2026-12-12 (a message box built up from the blank app, with options weighed side by side), replayed on the rig on Sonnet at step pace, once each way. The words are in `spikes/latency/real-work-test.json`. The two runs do not show the same things on screen, since each model offers its own options, so some things said have something to act on in one run and nothing in the other. The fair comparison is the 42 things said that ended in a change both ways.

| | By text | By line |
|---|---|---|
| Typical wait, words reaching pi to file written (the 42) | 3.0 s | 2.0 s |
| Average wait (the 42) | 3.8 s | 3.0 s |
| Tokens written, whole run | 26,664 | 20,356 |
| Whole-file writes of a known file | 16 | 0 |
| Failed edits | 1 | 0 |
| Page errors | 0 | 0 |
| Outline on the page while typing | 34 of 52 changes | 39 of 43 |
| Cost | $0.69 | $0.56 |

- **On real work it is faster: about a second off a typical change, a fifth to a third of the wait.** Most of it is the whole-file rewrites that no longer happen, and the rest the old text no longer typed.
- By line made 43 changes and by text 52. Of the ten things only by text acted on, the ones checked ("not the microphone", "not avenir" and the like) named options that the by-line run had never shown, so there was nothing to take away. One ("not times") did name something on screen and was not acted on.
- Both runs ended in the same place: the message box with five shadows to choose between.

This was one run each way, and each built its own message box from the blank app, so the later edits landed on two different pages. Jason noticed the two looked different, and asked for a fairer test. The recommendation first written here, to make editing by line the default, did not survive it.

## The fairer test: the same finished page, the same later edits (2026-12-12)

Both runs start from one file: the message box as it stood before the 37th thing said in the by-text run above. Then the next 34 things said (`spikes/latency/real-work-later-test.json`), on Sonnet, once each way.

| | By text | By line |
|---|---|---|
| Typical wait (the 20 that changed a file both ways) | 3.6 s | 3.5 s |
| Average wait (the 20) | 4.2 s | 4.5 s |
| By line was the quicker of the two | | 7 of 20 |
| Tokens written, whole run | 12,883 | 12,178 |
| Whole-file writes of a known file | 1 | 0 |
| Failed edits | 0 | 1 (after an undo, as designed) |
| Page errors | 0 | 0 |

- **From the same start there is no difference in speed.** The second saved in the first replay came from the from-scratch part of that run, where by text rewrote the whole file 16 times, and from the two runs drifting apart.
- **There is no difference in looks either.** The two final pages are close to identical: the same box, with four shadows to choose between.
- So, on small files (1 to 3 KB), editing by line is as good as editing by text and no faster. What it does do is stop whole-file rewrites, which matter when a page is being built up quickly.

What is still untested is the case the live measurements pointed at: a large page (Jason's was 18 KB that evening), where the old text typed back was a third of each edit. That needs a live session, or a replay starting from a large page. Until one shows a gain, this stays off by default.

## The large-page test (2026-12-13)

The untested case, run on the rig. Both runs start from one 12 KB page (240 lines): Jason's message box as it stood at the start of his later session that evening. Then the first 30 things heard in that session, on Sonnet, once each way. The page, its stylesheet and the words are in `spikes/latency/large-page/`.

| | By text | By line |
|---|---|---|
| Typical wait (the 13 that changed a file both ways) | 3.8 s | 3.9 s |
| Average wait (the 13) | 4.3 s | 5.8 s |
| Quickest change | 1.1 s | 1.4 s |
| By line was the quicker of the two | | 3 of 13 |
| Tokens written, whole run | 8,825 | 10,212 |
| Of them reasoning | 2,036 | 2,670 |
| Whole-file writes of a known file | 0 | 0 |
| Failed edits | 0 | 0 |
| Page errors | 0 | 0 |
| Cost | $0.63 | $0.67 |

- **On a large page it is not faster either.** The old text is no longer typed (3,100 characters saved), but the model retypes whole lines to change part of one (7,900 characters of new text against 4,600), and reasons a little more. One by-line edit retyped 33 lines and took 12.9 s.
- By text made no whole-file rewrites on a page this size, so the one thing by line does prevent did not come up.
- The two final pages look the same.
- No change either way came near one second. The quickest were 1.1 s and 1.4 s, for a one-line change.

**Conclusion: editing by line is not a speed cut.** Three tests from a shared or comparable start (cards, a small page, a large page) show no gain. It stays behind `TALKMAN_EDIT=lines`, off, as a record, and should not become the default. Jason's goal of a typical edit under one second cannot be met by changing what the model types: about 0.7 s passes before its first output and 2.4 s before the edit begins. It needs the change to show while the model is still typing, or a quicker path to the model's first words.

## Correction: by line did break the page in two runs (2026-12-13)

The tables above say "Page errors 0" for every run. That count is of errors thrown in the page, and it misses a file that does not compile: Next keeps the last good screen and shows a build error. Parsing the file the mode recorded after every change (found by the streaming-render thread, checked again here) shows:

- **Same-start test, by line:** the file did not parse after 7 of its 27 changes. One edit made a wrap as two separate ranges and left a stray `))}`. The page stayed broken for the next six changes until a later edit mended it. Pictures taken in those runs show the page from before the break.
- **Card test, Haiku, by line:** the file did not parse after 1 of 26 changes (a `section` left open), mended by the next one.
- Every by-text run, and the by-line runs on Sonnet for the cards, the real-work replay and the large page, parsed after every change. All final files parse.

So by line is not only no faster. A wrap or unwrap has to be given as one range, and a model that gives it as two breaks the file, where an edit by text would more often fail to match and be refused. This adds to the case for leaving it off. The rig should also parse the file after each write, or look for Next's build error, so that this is caught when it happens.
