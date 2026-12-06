# Throwaway test: a short agent loop against today's Pablo

Not product code. It answers one question before any rebuild: on small asks, is a
coding agent kept short (pi) as fast as today's Pablo, and does it land more of them?

## What it does

- Runs a one-page app (`app/`, one file: `App.start.tsx`) with hot reload, in a hidden browser.
- Sends the same 20 spoken-style asks (`asks.mjs`) to each version, with the same model.
- Watches the file and the page itself, so both versions are timed the same way.
- After each ask, checks the page: is the heading really blue, is the card really gone.

## The versions

- **pi**: the pi coding agent with read, search and edit tools. After each edit the
  page is looked at. Changed: stop, one model call. Nothing changed or broken: that
  goes back to the agent and it keeps going (up to 6 calls).
- **pi-full**: the same, without stopping early. Shows what the extra call costs.
- **today**: Pablo's real prompt, parser and edit format, first try plus its one
  re-issue. It leaves out the judge and second look, which need Pablo's own page.

## Run it

    pnpm install --ignore-workspace
    node run.mjs --mock        # no credits: stand-in model, two asks
    node selftest.mjs          # no credits: every check fails before and passes after a correct change
    node run.mjs               # real: 20 asks x 2 versions, about 50 model calls, spends LiveKit credits

Options: `--model openai/gpt-6-luna`, `--only 1,2,3`, `--variants pi,pi-full,today`.
The real run uses the keys in `agent/.env.local`, the way the agent does. Results
are printed and saved under `results/`.

## The harder round

    node run.mjs --mock --hard     # no credits
    node selftest.mjs --hard       # no credits
    node run.mjs --hard            # real: about 90 model calls

The same page split over component files, a stylesheet and a content file
(`starts/hard`), with asks of the kinds that went wrong in real sessions
(`asks-hard.mjs`): the change lives in another file, "this" with a pointed
element, and vague asks, where the check is that the named part changed and
nothing else did. Here "today" also follows a change to the component's file
and re-asks once after an edit it could not apply, as the director does.

## Reading the result

- **right N of 20**: the change is on screen and correct.
- **first change on screen**: from sending the ask to the page changing. Speech is not
  in this number; in real sessions it adds about half a second.
- **no change at all / broke the page**: the failures you have been seeing.
