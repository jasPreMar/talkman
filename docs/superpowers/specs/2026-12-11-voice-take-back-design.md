# Voice: send early, and take it back if the designer keeps talking

A short design for Jason to approve. Nothing here is built yet.

## Why

Speaking is not typing. A thought comes out in pieces with pauses inside it, and today each piece is acted on as soon as the browser decides the speaker has paused. Two things follow.

- **A half-thought is acted on alone.** "Give me a tall gray rectangle with", then "rounded corners", then "and", then "make it very light gray" reached the model as four separate instructions. The model edits on the first, is asked again for each of the others, and sometimes answers a stray "and" in words or undoes something by mistake.
- **A pause costs time.** The browser waits about 0.7 seconds after the last word before it passes anything on.

The aim: the designer pauses whenever they like, Talkman starts at once on what it has, and if more of the same thought arrives before the change is made, Talkman acts on the whole thought as one change.

## What was measured

From the four five-minute runs of 2026-12-11 (154 pieces of speech):

- **49 pieces arrived while the reply to the words before them was still being written.** That is about one in three. By my reading about 35 of the 49 finished or trailed off the thought before them ("of the card", "and pinkish red", "it says…", "and"). The rest were a new instruction said quickly.
- **Stopping a reply part-way is safe.** Tried with the stand-in model: the file was untouched, and the whole thought then went through as one reply and one change.
- **Stopping once a reply's edits have started is not safe.** Tried with the stand-in: both edits were made, but the record said one had failed, and the model then tried to make it again and could not. So this is never done.

## The rule

Words arrive at pi while a run is under way. Then:

1. **The model is still writing its first reply, and none of its tools has started.** Stop the reply. Give the new words at once. The earlier words are already in the conversation, so the model reads both, in the order they were said, and answers them together.
2. **Anything else** (a tool has started, or it is a later reply of the run). Hold the words and give them when the reply ends, as today.

When pi is free, words start a run at once, as today.

Nothing is ever stopped after a tool has started, so a change is never left half made and the record never disagrees with the files.

## What the designer will notice

- A thought said in two or three quick pieces becomes one change and one undo step, where it is two or three today.
- The first piece of such a thought shows up a little later than today, because its reply was stopped: by about the time already spent on it, typically one to two seconds. The whole thought shows up sooner, by about a second (my estimate from the timings, not measured).
- When the second piece was really a new instruction, the first one is delayed for nothing. That is the cost. The rule cannot tell the two cases apart, and it should not try: what the words mean is the model's business.
- The status line reads "Stopped. Nothing changed." for a moment each time a reply is taken back. It is true, and it is replaced when the whole thought is done. Left as it is for the trial.

## Two steps, each judged by the standard test

**Step one: take back.** Only the rule above. It lives in the voice trial (`spikes/voice-in/extension.ts`); the listening page keeps passing words on exactly as now. The page also starts recording the short silences inside each stretch of speech, so that step two's number comes from real speech and not a guess.

**Step two: send early.** The listening page passes words on when they have been still for a short time, without waiting for the browser's own 0.7 seconds. If the browser then adds words to the same stretch, the page sends the added words and pi applies the same rule. This saves up to about 0.4 seconds when the designer really has stopped. How short "a short time" is gets set from step one's recordings.

Jason reruns the five-minute card test on Sonnet after each step. Compared with the baseline (30 changes, 4.8 seconds typical, 10.3 at the slow end, 1 to 5 replies in words): the replies in words and mistaken undos should fall, and the typical time should not rise.

## Approaches considered

- **A. Choose steer or follow-up by the length of the pause.** In Talkman's mode a run is one reply, so the two are delivered at the same moment. Nothing visible would change.
- **B. Send early and take back.** Chosen by Jason on 2026-12-11.
- **C. Leave the pause alone and shorten the model's own three seconds** (a leaner way of making edits). Still worth doing, separately.
- **Stop the reply as soon as the designer starts speaking again.** Rejected: in four runs out of five he was already speaking again while a reply was being written, mostly on a new instruction, so nearly every change would be delayed.

## Not included

- No judgement of what the words mean, and no list of filler words.
- No change to Talkman's mode (`pi-mode/`), to the rules given to the model, or to the model.
- No change to how words are handled once an edit has been made.

## Tests, written first

With the stand-in model, in the voice trial's own tests:

- Words that arrive while the first reply is being written stop it; the files are untouched; the model is asked once more and sees both pieces in order; one change is made.
- Words that arrive after a tool has started do not stop anything, and are given when the reply ends.
- Words that arrive during a later reply of the same run do not stop anything.
- Three pieces arriving one after another during replies end as one change.
- With Talkman's mode on, a taken-back thought is one undo step.

## My calls, for Jason to check

- After a stop, only the new words are sent, not the earlier ones again. Sending both would show the model the first piece twice.
- "Stopped. Nothing changed." is left on the status line during the trial.
- The model is stopped however long it has been writing. A reply stopped late wastes more; if the test shows that hurting, a limit can be added.

## What the first test showed (2026-12-11, Sonnet, five minutes)

Step one was built as above, with no limit on how late a reply could be stopped.

- **It worked as designed.** Four replies were taken back. Each time the thought was answered whole, as one change. Nothing was left half made and no record disagreed with the files.
- **It cost too much.** The four stopped replies had been in the writing for 8.6, 6.4, 5.2 and 2.9 seconds: 23 seconds of work thrown away in five minutes. Two of the merged changes then took 15 and 19 seconds from the last word. One of the four was a new instruction, not the rest of a thought.
- **It was not faster.** 23 changes against 30 in the baseline (Jason also said about a fifth fewer words). Typical wait 4.3 seconds against 4.8, which is inside the spread between two runs.
- Counted afterwards over the four earlier runs: with no limit, 43 replies would have been stopped and 190 seconds thrown away. Stopping only replies less than two seconds in: 18 stopped, 26 seconds thrown away.

**Change made:** a reply is stopped only in its first two seconds. Later than that the words wait, as before. `TALKMAN_VOICE_TAKE_BACK_MS` sets the limit, and 0 never stops a reply.

## Step two is not worth building

The listening page recorded the silences inside each stretch of speech during that run: 316 of them of 0.2 seconds or more in 33 stretches. Half were longer than 0.36 seconds, a quarter longer than 0.57, a tenth longer than 0.79.

So any wait shorter than the browser's own 0.7 seconds would cut into the middle of a sentence several times for each thing said. Each cut would start a reply and then take it back. The most it could save is about 0.3 seconds, and only when the speaker had really stopped. My recommendation is to leave step two unbuilt.
