# How big were the changes?

A count, for [sending each ask to the right size of model](../../pi-mode/README.md): how many of the changes in pi's saved sessions were small, and where the rule in `pi-mode/route/rule.ts` would have sent each, reading only the words. Nothing is asked of a model.

```bash
node spikes/route/sort.mjs ~/.pi/agent/sessions/FOLDER        # the count
node spikes/route/sort.mjs ~/.pi/agent/sessions/FOLDER --list # and each change on a line
node --test spikes/route                                       # its own tests
```

A change is one step of Talkman's history. It is sized by what the files and pi's record show:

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

## Jev as the judge (2026-12-13, one run)

`jev.ts` puts the same sample to the decision model the mode's settings name, through pi, with the very question the mode asks (`pi-mode/route/judge.ts`). **It asks a real model too.** The whole run, 400 questions, cost one cent.

```bash
node spikes/route/judge.mjs ~/.pi/agent/sessions/FOLDER --n 200 --dump /tmp/sample.json
JUDGE_SAMPLE=/tmp/sample.json JUDGE_OUT=/tmp/jev.json pi --mode rpc --no-session -e spikes/route/jev.ts < /dev/null
```

Jev 1.14 through OpenRouter, the same 200 changes, sent to the fast tier when held 60% likely small or more:

| | The rule | Jev, words alone | Jev, words and the change before | Haiku, words and the change before |
| --- | --- | --- | --- | --- |
| Right size | 56% | 54% | 56% | 62% |
| Small ones found | 89% | 85% | 85% | 88% |
| Of what it called small, was small | 53% | 56% | 58% | 67% |
| Large ones it called small | 50% | 32% | 32% | 15% |
| Time to answer, typical and slow end | none | 105 ms, 147 ms | 109 ms, 146 ms | 364 ms, 435 ms |

- **Jev is quick enough**: a tenth of a second typically, and 199 of 200 answers inside the 400 ms it is given.
- **It judges little better than the rule**, and worse than Haiku did. The change before barely helps it.
- **How sure it is does carry something.** Of the asks it held 90% likely small or more (55 of the 200), 40 were small, 14 middle and 1 large; at 95% or more, 29 of 37 were small and none large. So the mode now sends an ask to the fast tier only at 90% or more. That is safer, and finds only half of the small ones.

What "right" is measured against is rough too: a change's size is how much code changed, and the same few words can lead to a little or a lot.

## Two tries at a better judge (2026-12-13)

Two things were tried on Jev, each on the 200 changes above and then on 150 others it had not been tuned on (`JUDGE_ARMS` in `jev.ts`; about 10 cents for all of it). The measure: of the asks Jev was 90% sure were small, how many were, and how many of the small ones that finds.

| | First 200: was small / finds | Other 150: was small / finds |
| --- | --- | --- |
| The first question (how big is the change) | 72% / 48% | 76% / 59% |
| The same, shown the code being worked on | 74% / 52% | 76% / 56% |
| Asked how many lines of code it will take | 77% / 50% | 81% / 49% |

- **Showing it the code changed nothing worth having**, and doubled what it reads. Not adopted.
- **Asking in lines of code is a little surer**, by about five points, and finds no more. Adopted: it is the question in `pi-mode/route/judge.ts` now.
- Time to answer stayed at 0.11 s typically and 0.15 s at the slow end, whatever was asked or shown.

**The measuring stick is the limit now, more than the judge.** Of 24 changes Jev was sure were small but that counted as middle, 11 changed a handful of lines and counted as middle only because the model wrote over 400 tokens doing it (it thought first). So about four in five of the asks Jev is sure of are small, and some of the rest are small too. What cannot be told from size is the ask that is short and hard ("I cannot even see it"): finding those needs a different question, or a real model's failure to learn from.
