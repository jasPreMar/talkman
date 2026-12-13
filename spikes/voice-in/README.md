# Voice in: the record of the first trial

The first trial of voice listened through a small page in Chrome, with Chrome's own speech-to-text, and posted each stretch of speech to pi. It showed that speaking to pi works, and what to do with words heard while pi is at work (take-back, and the queue). Those live on in `voice/`, which hears from the terminal with no page.

The page and its code are gone from here; git keeps them. What stays is what was learned with it:

- `runs/` holds the saved runs of the standard test, and `runs/all-runs.html` ranks them.
- `measure/` measures a session: `measure/README.md` says how. It reads the same record `voice/` keeps, so it measures sessions heard from the terminal too.

Chrome took about 1.3 seconds from the voice going quiet to settling the words. That is the wait `voice/` was built to beat.
