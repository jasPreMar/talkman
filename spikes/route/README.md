# How big were the changes?

A count, for [sending each ask to the right size of model](../../pi-mode/README.md): how many of the changes in pi's saved sessions were small, and where the rule in `pi-mode/route/rule.ts` would have sent each, reading only the words. Nothing is asked of a model.

```bash
node spikes/route/sort.mjs ~/.pi/agent/sessions/FOLDER        # the count
node spikes/route/sort.mjs ~/.pi/agent/sessions/FOLDER --list # and each change on a line
node --test spikes/route                                       # its own tests
```

A change is one step of Pablo's history. It is sized by what the files and pi's record show:

- **small**: one file, at most 12 lines changed, at most 400 tokens written, no looking through files first, no file written out whole
- **large**: over 80 lines changed, or 3 files or more, or over 2,000 tokens written
- **middle**: the rest

Size is how much work a change was, not how hard it was. A small model may well make a middle change well; only trying it with models can say.

## What it found (2026-12-13, Jason's 33 sessions in the empty app, 1,237 changes)

| | Changes | Of model time | Typical |
| --- | --- | --- | --- |
| small | 596 (48%) | 25% | 2 lines, 216 tokens, 2.6 s |
| middle | 573 (46%) | 57% | 9 lines, 652 tokens, 6.3 s |
| large | 68 (5%) | 18% | 78 lines, 2,408 tokens, 16.1 s |

Where the rule would send each (rows: what the change turned out to be):

| | fast | standard | deep |
| --- | --- | --- | --- |
| small | 501 | 93 | 2 |
| middle | 362 | 206 | 5 |
| large | 32 | 29 | 7 |

- Half of all changes were small, so there is a real share for a fast tier to take.
- The rule finds 84% of the small ones. But of what it sends to the fast tier, only 56% were small, 40% were middle and 4% large. The words alone say little: many asks are a few words ("14?", "No, inside.") that lean on what was just on screen.
- The model thought before 75% of changes and looked through files before 11%.

So a judge needs more than the words: what was just asked and changed, at the least.

## A model as the judge (2026-12-13, one trial)

`judge.mjs` puts a sample of the changes to a model twice, once with the words alone and once with the words and the change before them, and sets its answer against what the change turned out to be. **It asks a real model, which costs money: run it only on Jason's say.**

```bash
ANTHROPIC_API_KEY=… node spikes/route/judge.mjs ~/.pi/agent/sessions/FOLDER --n 200
```

One run, with Haiku 5.5 (no thinking) standing in for a decision model, on 200 changes: 80 small, 80 middle, 40 large. Jason has since chosen Jev as the judge, and Jev has not been tried.

| | The rule | Haiku, words alone | Haiku, words and the change before |
| --- | --- | --- | --- |
| Right size | 56% | 49% | 62% |
| Small ones found | 89% | 76% | 88% |
| Of what it called small, was small | 53% | 52% | 67% |
| Large ones it called small | 50% | 33% | 15% |
| Large ones found | 10% | 33% | 48% |

- Being shown the change before is what helps. With the words alone a model does no better than the rule.
- Even so, 29 of the 80 middle changes were called small. What is on the page is still not seen.
- Haiku answered in 0.36 s typically and 0.44 s at the slow end, as slow as the wait it is meant to shorten.
- About 350,000 tokens were read across two runs: the first was wasted, since the model thinks by default and spent its few tokens on that.
