# Pablo

A design tool that keeps you in the flow. You speak or type, and one live design changes in front of you. Every state is recorded, so you can scrub back through the session like a video.

The design is real code: a single React file styled with Tailwind, compiled and updated in place in the browser.

Picking this up? Read [docs/NEXT.md](docs/NEXT.md) first: it says what matters next and where the code stands.

## Run it

You need Node, pnpm, uv, and the LiveKit CLI linked to a LiveKit Cloud project (`lk cloud auth`).

```bash
./dev.sh
```

That starts the agent and the web app. Open http://localhost:3000 in Chrome and allow the microphone.

To run the two halves separately:

```bash
cd agent && uv run agent.py dev
```

```bash
cd web && pnpm dev
```

Credentials live in `agent/.env.local` and `web/.env.local` (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`). To write them from your linked project, run this in each folder:

```bash
lk app env -w -d .env.local
```

## Using it

Pablo's own interface is a small floating toolbar over the design. It follows your system's light or dark setting; the design keeps its own colours.

- **View.** The switcher in the top left chooses how the design is looked at: at its own size, centred on a plain surface (100%); filling the window; or in a tablet or phone viewport. The size beside it opens a panel for any other size. Until you choose, a page fills the window and anything smaller is shown at 100%. A component is written as just the component, with no page around it, so a button is a button.
- **Speak.** Hold Space and think out loud, or tap Space twice to keep listening. The button in the middle of the toolbar reads "Spacebar" and does the same when held or clicked. It says "Connecting…" for the few seconds after a page load before the agent has joined, and shows your voice as a waveform while it listens.
- **Type.** Press T, or the T button, to swap the talk button for a text box. Escape goes back to speaking. Typing and speaking do the same thing.
- List options ("should it say send, submit, create?") and each one appears in turn. Choosing one that was already shown ("send, I guess") goes back to it instantly.
- **Point while you talk.** With the pointer on something in the design, "this", "that" and "here" mean that thing: "make this bigger", "can you change this icon?", "remove this". Your words show in a bubble beside the pointer as you say them.
- **Select.** To point for a typed change, or to keep pointing at one thing, select it: press S (or the select button) and click the element, or hold Option and click it. It stays selected, shown beside the talk button, until you press Escape or click it again. Typed changes use the selection only.
- **Measure.** Selecting also measures. While you hold Option or are in select mode, the element under the pointer shows its size, its padding in green, its margin in orange and the gaps between its children in purple, each labelled in pixels. With an element selected, red lines give the distance from it to whatever you hover.
- What you say appears in a bubble beside your pointer. The name of the change it became shows above the toolbar (or "Building" while longer work is under way). The pointer is Pablo's own: an arrow, a fine cross while selecting or holding Option, and a coloured arrow with a glow while the microphone is open (`web/frame/cursors.ts`).
- **History.** The history button opens the scrubber in a popover. Drag it to move through history, or press play to replay the whole session in a few seconds. A dot on the button means you are looking at an earlier state. Saying "how it started", "where it got" or "play it back" does the same by voice. "Start new", in the same popover, clears the session after asking once more.
- Speaking while you are looking at an earlier state continues from that state. Nothing is deleted.
- The speaker button turns spoken replies on. They are off by default.
- The sidebar button in the top left corner of the canvas opens the session log: what you said and every change it caused.
- The design can be anything: a button, a component, a landing page, a dashboard, a small app.

| Key | Does |
| --- | --- |
| Hold Space | Talk. The microphone listens only while the key is held. |
| Space twice, or M | Continuous listening on or off. |
| T | Type instead of speaking. Escape goes back. |
| S | Select an element: the next click on the design selects instead of clicking. |
| Option (held) | Select and measure whatever is under the pointer; click to select it. |
| Escape | Stop selecting, leave text mode, or clear the selection. |
| Cmd/Ctrl+Z, Shift+Cmd/Ctrl+Z | Undo and redo: one step back or forward in history. |
| Left, Right, Home, End | Step through history, or jump to the start or the latest state. |

These keys work wherever the keyboard focus is, including after a click on the design. They stay with the design only when it is using them: in one of its text fields, on one of its buttons or links, or when its own code handles the key.

## Projects and sessions

Pablo can also open code that is already on your machine.

- **Workspace.** A project folder you open with "Open folder" in the side panel. It is named after the folder.
- **Session.** A piece of work inside a workspace. Each new session gets a city for a name, its own branch (`pablo/<name>`) and its own git worktree: a second copy of the code in `~/.pablo/worktrees`. Nothing a session does touches your own checkout until you merge, and sessions do not disturb each other, so several can be open in different tabs.
- **Running it.** Opening a session runs the project's own dev command in that worktree and shows the page in the canvas. Pablo does not build your code itself, so this works for whatever the project is: a `dev` script in its `package.json` (Next.js, Vite, Vue, anything), or a folder of plain HTML files, which is served as it is and reloads when a file changes.
- **The side panel.** The back arrow goes up to the list of workspaces and their sessions. A session's name is a button showing its details: project, branch, the branch it merges into, when it was made, its folder. The menu beside it renames or archives it. Archiving stops it running and hides it; its branch and files are kept.
- **Commit and merge.** One button, top right, is the next step: Commit while there are uncommitted changes, then Merge into the branch the session started from, then "Up to date". The dot beside a session's name shows the same thing: amber for uncommitted changes, blue for commits not yet merged, green for nothing to do.
- A folder that is not a git repository still opens. Its session works in the folder itself, with no branch and no commit button.
- A session starts from your last commit. Changes you have not committed in your own checkout are not in it, and its details say how many were left behind.

- **Starting a session.** A session opens on its components in the middle of the stage, in a list that scrolls, with "Create new component" under it. The toolbar and the component menu at the top right appear once one is picked.
- **A new component.** "Create new component", on the start screen and at the foot of the component menu, asks for a name and makes a blank file where the project keeps most of its components, as the same kind of file (`host/components.mjs`). It is then built by speaking or typing, like a design made from nothing; an empty project file has its own instructions (`systems` in `agent/pablo/prompts.py`).
- **Diving into a component.** Picking a component is diving in: the toolbar, the history and the record are then about that file. The component is pulled out on its own: everything else on the page is hidden and it sits in the middle on a plain surface, at the size the app gives it. It is still the real, live component with the app's own props and styles. When the app is not drawing it at that moment, a preview of it shows instead (see below). What you say or type changes its file in the session's worktree, and the project's own dev server rebuilds it in place. The view switcher's Fill, tablet and phone show it where the app uses it instead. Undo, redo and the scrubber rewrite the file. The cross beside the name leaves the component.
- **Pointing in a project.** Pointing, selecting and measuring work on a project's page too. Pablo did not build that page, so it knows an element by its tag, text and class names and finds it in the file by those, with no line number. An element written in another file cannot be changed from the one you dived into.
- **When an edit breaks the project.** After each change Pablo asks the page whether it is showing an error, such as the dev server's build error. If it is, the previous content of the file goes back and the change is tried again. The broken state can be visible for a moment, unlike in a scratch design, which is checked out of sight first.

- **A component the app is not drawing gets a preview.** Pablo finds what a file draws from the framework's development build: by component name in React, by file in Vue and Svelte. When the component is not on the screen the app is showing (a closed popover, another route, something no screen uses yet), Pablo shows a page that draws just that component with example content. The agent writes that page the first time, from the component's source and the places the app uses it, which takes a few seconds. After that it is kept and opens at once. A preview that breaks, on the first attempt or later when the component's inputs change, is written again with what went wrong, up to three times. Fill, tablet and phone still show the app itself.
- **Where previews live.** In folders named `pablo-preview` inside the session's copy of the project, served by the project's own dev server, so the component has the project's real styles and fonts. Pablo writes the page around the preview and the agent writes only what is drawn. Git is told to ignore those folders through the repository's own `.git/info/exclude`, which no project file tracks, so previews are never committed or merged.
- **Which projects get previews.** Adding a page is the one step that depends on the framework, so each kind of project has a small recipe in `host/preview.mjs`. Next.js is built, with either of its routers. In any other project the whole app shows with a note saying so, and the component is pulled out when the app comes to draw it. A plain HTML file is its own page, so it shows whole.

Not built yet: previews in projects that are not Next.js, changing a preview's example content by voice, and pull requests.

`host/server.mjs` does all of this. It is a small server on this machine only, started by `./dev.sh`. It keeps its list in `~/.pablo/state.json`, answers only requests from Pablo's own page that carry a secret kept in `~/.pablo/token`, and stops every dev server it started when it stops. `host/proxy.mjs` sits in front of each project's dev server so the page can be shown in the canvas and given Pablo's layer; hot reload passes straight through. That layer is `web/frame/layer.ts`, built by `pnpm frame` along with the canvas. On the agent's side a project file gets its own instructions (`_PROJECT_RULES` in `agent/pablo/prompts.py`): keep the file's imports, exports and conventions, and never replace it whole. Previews are written by the slower model from `agent/pablo/preview.py`, and `web/src/lib/preview.ts` is the order they are opened, written and checked in.

## How it works

```
browser                                   agent (Python, LiveKit Agents)
  microphone  ── audio ───────────────▶   speech-to-text (streaming, interim words)
                                           │
                                           ▼
                                          Director: decides when a clause has settled
                                           │
                                           ├─ fast brain: small edits, going back, replay
                                           └─ slow brain: larger structural changes, in steps
                                           │
  canvas frame ◀── states (text stream) ──┘
    renders each new state off-screen first;
    shows it only if it works, in place
  timeline: every state, saved in the browser
```

- `agent/pablo/director.py` is the edit loop. It reads the transcript as it streams and does not wait for the end of a turn. Calls to the fast brain race: each question is asked twice, a newer question never waits for an older one, and the first answer wins.
- The fast brain edits by line number (`<sub line="12">Send ==> Submit</sub>`), which keeps its replies to a few tokens. The slow brain uses search-and-replace blocks and whole-file rewrites.
- A garbled edit, or one that names a line one off, is not dropped: the edit lands on the neighbouring line when that is unambiguous, and otherwise the fast brain is asked to issue it again.
- Designs need no import lines: React and every lucide-react icon are already in scope in the canvas.
- Pointing works through source lines. The canvas compiles each design so that every rendered element carries the line it was written on (`web/frame/compile.ts`), and `web/frame/pointer.ts` reports the element under the pointer and draws the outline. `agent/pablo/pointing.py` remembers where the pointer rested and hands the brains what was pointed at while the words were being said, with the line to edit. When a loop draws the element several times, it says so, and which copy was meant.
- `agent/pablo/brains.py` calls the models through LiveKit Inference. `agent/pablo/prompts.py` holds the prompts.
- `agent/pablo/budget.py` counts what was sent to the model service in the last minute, so the edit loop slows down before the service's per-minute limit instead of being refused. See [Cost and credits](#cost-and-credits).
- `web/frame/` runs inside the canvas frame. It compiles the design with Sucrase, checks each new state off-screen, and swaps it in with react-refresh so the DOM and component state survive.
- `web/src/lib/usePablo.ts` connects the room, the frame and the timeline.

The fast and slow brains are a stand-in for LiveKit's own fast-brain and slow-brain support, which is not released yet.

## Settings

Set these in `agent/.env.local` to change models:

| Variable | Default | Role |
| --- | --- | --- |
| `PABLO_FAST_MODEL` | `deepseek-ai/deepseek-v4.1-flash` | Small edits. Chosen for the lowest and steadiest time to first edit. |
| `PABLO_SLOW_MODEL` | `google/gemma-4-31b-it` | Structural changes and repairs. Chosen because it reliably finishes multi-step builds. `google/gemini-4-hydrogen` builds richer results and takes two to three times as long. |
| `PABLO_FANOUT` | `2` | Identical fast calls raced per set of words. A single call is slow about one time in eight; the best of two almost never is. Set to `1` to halve the fast brain's cost. |
| `PABLO_TPM_LIMIT` | `200000` | The project's limit on LLM tokens per minute. Pablo slows down as it nears this. Set it to your project's own figure (LiveKit Cloud, Settings, Project). |
| `PABLO_RPM_LIMIT` | `100` | The project's limit on LLM requests per minute. |
| `PABLO_STT_MODEL` | `deepgram/nova-3` | Speech-to-text. |
| `PABLO_TTS_MODEL` | `cartesia/sonic-3` | Spoken replies. |

### Running the brains on your own machine

Either brain can run locally instead of through LiveKit Inference, which costs no credits. Start any server that speaks the OpenAI chat API (LM Studio, llama.cpp's `llama-server`, Ollama, an MLX server) and name the model with a `local:` prefix:

```
PABLO_LOCAL_URL=http://localhost:1234/v1
PABLO_FAST_MODEL=local:inkling-2-mini
PABLO_SLOW_MODEL=local:inkling-2-mini
```

`PABLO_LOCAL_URL` defaults to `http://localhost:1234/v1`, which is LM Studio's. The two brains are set separately, so one can be local and the other not. Speech-to-text, spoken replies and the room itself still go through LiveKit. Measure a local fast brain with `tools/voice_probe.py --standard` before relying on it: the default answers in about 0.3s.

## Latency

Measured with `tools/voice_probe.py --standard` on 2026-11-29, from the end of a spoken phrase to the change on screen:

| | First build | After the latency work |
| --- | --- | --- |
| Typical (median) | 1.06s | 0.71s |
| 90th percentile | 1.79s | 0.97s |
| Worst of 30 phrases | 3.6s | 2.0s |

About 0.5s of the typical delay is audio transit and speech-to-text, and about 0.3s is the fast brain. Going back to a state already shown usually lands before the phrase has finished.

Measured again on 2026-11-30 with pointing in place: every phrase of the standard script still changed the design, and the fast brain's share was 0.36s (median). That run's speech-to-text was slower than usual, so its totals (median 0.93s) are not comparable with the table.

Acting this early means acting on words speech-to-text may still change. When it corrects words that already caused a change, Pablo undoes that change and puts the corrected words to the fast brain again.

## Cost and credits

Every model call is billed to the LiveKit Cloud project as LiveKit Inference usage. The free Build plan includes $2.50 of Inference credits, which is roughly an hour of designing. When the credits run out, every model call is refused and Pablo says so on screen. The benchmark tools below call many models and can use the credits up quickly, especially `bench lab` with the larger models.

### The per-minute limit

Separately from credits, LiveKit Inference refuses requests once a project has sent a set number of LLM tokens, or made a set number of LLM requests, in any 60 seconds. Asking on every word reaches that quickly: each request carries the instructions and the whole file, and the service counts it in full even when Pablo cancels it a moment later. On a 260-line project file one request is about 5,500 tokens, so a limit of 200,000 allows roughly 36 requests a minute.

Pablo keeps the same count the service keeps and slows down as the minute fills:

| Share of the limit used | What changes |
| --- | --- |
| Under half | Nothing. Every new word is asked about, twice over. |
| Half | Each question is asked once instead of being raced. |
| Three quarters | Only the end of a phrase is acted on, not each word. Typed instructions always count as the end of a phrase. |
| Another request would pass nine tenths | Pablo waits, says how long on screen, and asks about the same words once there is room. |

If the service refuses a request anyway, Pablo takes the limit and the count the refusal reports, waits, and asks again, so the words are not lost. A refused request is not sent again at once: left to itself the SDK would send it up to four times, which only adds to a full minute. Other failures are still tried again, and every try is counted. The level changes are logged by `pablo.director` as `budget eased: …`.

The limit belongs to the project and every room runs in its own agent process, so the count is shared: each process appends to `~/.pablo/tokens.log` (under `PABLO_HOME` if that is set). It only knows about requests made from this machine by the agent; the benchmark tools do not add to it yet. Set `PABLO_TPM_LIMIT` and `PABLO_RPM_LIMIT` to your project's figures.

With a large file, sustained speaking spends most of its time at the "end of a phrase" level. The limit itself is what makes that so; the ways past it are sending less of the file with each request, not asking about fragments that cannot be an instruction yet, or a plan with a higher limit.

## Tests and measurements

```bash
cd agent && uv run pytest
```

```bash
cd web && pnpm test
```

```bash
cd host && node --test
```

Measurement tools, all run from `agent/`:

- `uv run python -m pablo.bench fast` checks the fast brain's behavior and speed across models. `latency` shows the spread over repeated runs. `lab` writes each slow model's result to `web/public/lab/` for comparing by eye.
- `uv run python tools/stt_probe.py` measures how quickly each speech-to-text model surfaces a spoken word.
- `uv run python tools/voice_probe.py --standard --runs 3` speaks a fixed script of synthesized audio into a real room and reports, per phrase, the time from the end of the phrase to the change on screen. This is the latency benchmark. Add `--verbose` for the full timeline, or pass your own script: `--seed "a text box with a send button" "!make it blue |0.5| !now make it red"`. Add `--point Save` to rest the pointer on the element showing "Save" while it speaks; it then prints the lines that changed.
- `uv run python -m pablo.point_eval` checks that the fast brain changes the right element when the designer points: a plain "make this red", a request worded as a question, an element drawn by a loop, two things pointed at in one sentence, and words that name their own target while the pointer rests elsewhere. Each case runs several times and is scored as a pass rate.

## Not built yet

Connecting a repository, multiple files or pages, point-and-speak, viewport sizes, a properties panel, accounts and sharing. See `docs/superpowers/specs/2026-11-29-pablo-mvp-design.md`.
