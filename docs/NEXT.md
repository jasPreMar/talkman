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
- **Seeing the result.** Not something Jason said, but it follows from the first failure above: nothing in Pablo checks what is actually drawn.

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

**The LiveKit project is out of credits.** Both the model credits and the speech-to-text credits ran out on 2026-11-30, after one afternoon of testing. Until they reset or the plan changes, Pablo cannot hear, edit, or write previews. Asking the model on every spoken word is what spends them: any work on models and routing should treat cost as part of the problem.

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
