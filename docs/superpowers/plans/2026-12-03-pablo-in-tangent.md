# Pablo in Tangent Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From a Tangent preview card showing a `localhost` app, open Pablo full screen on that screen. Edit the app's real files by voice or typing, then press Escape to return to the canvas, which already shows the change.

**Architecture:** Pablo stays its own app. It gains a mode for being opened by a host that provides three calls (`open`, `done`, `ready`), and works straight in the project's own folder. Tangent starts Pablo when needed and keeps Pablo's page warm in a hidden webview with its own partition and preload. It adds an "Open in Pablo" button to local preview cards, all behind an experimental setting.

**Tech Stack:**
- Pablo: Node ESM host (`node --test`), Next.js 16 and React 19 page (Vitest), Python LiveKit agent (pytest).
- Tangent: Electron, electron-vite, React 19, tldraw, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-pablo-in-tangent-design.md`

## Global Constraints

- **Stay general.** Pablo must work with any project, framework, design and model. Nothing names a project, design or test case.
- **v1 scope.** v1 handles apps on `localhost:<port>` or `127.0.0.1:<port>` only.
- **Edits.** Edits land straight in the project's folder: no worktree, branch, commit or merge in this mode.
- **Port.** Pablo's page moves to port **3211**. The server stays on **3210**.
- **The seam.** Exactly three messages: `open` `{ address, size? }`, `done`, `ready`. No `warm` in v1.
- **Never lie.** Never say a change happened when it didn't, and never write over a file that changed outside Pablo without a visible step.
- **Tangent stays small.** Everything in Tangent sits behind Settings → Experimental → Pablo, off by default.
- **Pablo commits** use the repository's own identity (personal) and are pushed with the `jasPreMar` account. Never pass `--author`.
- **Tangent commits** use whichever identity the user chooses for that repo: ask before the first Tangent commit. Push only when asked.
- **The user's running Pablo.** Never stop the user's running Pablo (`./dev.sh`, ports 3000 and 3210, in another worktree). Verify on private ports (`PABLO_HOST_PORT`, `PABLO_WEB_PORT`, `PABLO_ORIGINS`, `PABLO_HOME`).
- **The user's work checkout.** Don't touch `~/code/web`.
- **Credits.** No credit-spending real-model runs while the user may be using Pablo. Use the scripted model the earlier checks used, or ask.

## Review Focus

1. **Pablo is switched on in Tangent but fails to start**, or an older Pablo is already holding 3210 without 3211. Pressing the button says why in one line with the log path. It is never a blank screen, and nothing is spawned onto a busy port. *(Test in Task 8.)*
2. **The card's dev server has stopped** by the time "Open in Pablo" is pressed. Pablo says plainly that nothing is answering at that address. *(Test in Task 4.)*
3. **The same port later serves a different project.** The folder of the process listening now wins over a remembered folder. *(Test in Task 4.)*
4. **A file changes outside Pablo while a change is being made.** The write is refused, the "Changed outside Pablo" step appears, and the change is reported as not made. *(Tests in Tasks 5 and 6.)*
5. **Escape pressed in one of the design's own text fields** stays with the design and does not close Pablo. *(Test in Task 7.)*

---

## Where the work happens

- **Pablo:** in this worktree, on a new branch `tangent`, cut from the current `HEAD` (`12f3067`, the Storybook unship, PR #12). Rebase onto `main` once #12 merges.
- **Tangent:** a clone at `~/Tangent`, on branch `pablo`. This is the folder Tangent's own launcher runs from, so it is also what the user runs daily.
- **Spike:** the spike lives on a throwaway branch `pablo-spike` in the same clone and is never merged.

## File map

**Pablo**

| File | Change | Job |
| --- | --- | --- |
| `web/package.json`, `host/server.mjs:40-42`, `README.md` | modify | Port 3211, overridable by `PABLO_WEB_PORT` |
| `host/listener.mjs` (+ `.test.mjs`) | create | The folder of the process listening on a port |
| `host/routes.mjs` (+ test) | modify | Address → page file (reverse of `routeFor`) |
| `host/server.mjs` (+ `server.test.mjs`) | modify | `POST /attach`, in-place sessions, attached previews, write check, previews refused in place |
| `agent/pablo/main.py`, `agent/pablo/director.py`, `agent/tests/test_outside.py` | modify/create | The `outside` message |
| `web/src/lib/protocol.ts`, `web/src/lib/timeline.ts` (+ test), `web/src/lib/host.ts`, `web/src/lib/usePablo.ts` | modify | Outside-edit step, checked writes |
| `web/src/lib/embed.ts` (+ test) | create | The host seam inside the page |
| `web/src/app/page.tsx`, `web/src/components/SidePanel.tsx`, `web/frame/keys.test.ts` | modify/create | Embedded mode UI, Escape, sleep, click-first |

**Tangent** (all new code under `pablo/` folders)

| File | Change | Job |
| --- | --- | --- |
| `src/shared/pablo.ts` | create | Ports, partition, IPC names, URL rules, types |
| `src/main/pablo/settings.ts`, `src/main/pablo/supervisor.ts` | create | Stored setting; start, find and stop Pablo |
| `src/main/index.ts:318-325, 706, 754-758`, `electron.vite.config.ts`, `src/preload/pablo.ts`, `src/preload/index.ts`, `src/preload/api.d.ts` | modify/create | Partition, preload, microphone, Escape exception, IPC |
| `src/renderer/pablo/ui.ts`, `src/renderer/pablo/PabloStage.tsx`, `src/renderer/App.tsx` (menu switch at `:799`) | create/modify | Warm hidden webview, show/hide, menu forwarding |
| `src/renderer/preview/PreviewTools.tsx`, `src/renderer/preview/ui.ts:10-13`, `src/renderer/preview/PreviewCard.tsx` | modify | The button; the card's current URL |
| `src/renderer/ui/Connections.tsx` | modify | Experimental → Pablo section |
| `tests/node/pablo-*.test.ts`, `tests/renderer/pablo-*.test.ts(x)` | create | Tests |

---

### Task 0: Working copies

**Files:** none changed in the product.

- [ ] **Step 1: Pablo branch.** In this worktree:
  - `git switch -c tangent`.
  - Commit the approved spec and this plan:
    ```bash
    git add docs/superpowers/specs/2026-12-03-pablo-in-tangent-design.md docs/superpowers/plans/2026-12-03-pablo-in-tangent.md
    git commit -m "Plan Pablo in Tangent"
    ```
  - Expected: `git log -1 --format=%ae` shows the repo's personal email.
- [ ] **Step 2: Tangent clone.**
  - `gh repo clone ddotolo-live/Tangent ~/Tangent`, using the active `gh` account (the work account has access).
  - `cd ~/Tangent && git switch -c pablo && npm install`.
  - Expected: install exits 0. If it reports "Cannot find native binding", run `npm install --os=darwin --cpu=arm64`.
- [ ] **Step 3: Baselines.**
  - Pablo: `node --test host/`, `cd web && pnpm test`, and `cd agent && uv run pytest -q`.
  - Tangent: `npm run typecheck && npm run lint && npm run test`.
  - Expected: all pass. Write any already-failing test into the ledger by name before starting.

### Task 1: Spike: the four risks (throwaway, needs the user for 1b–1d)

**Files:** Tangent branch `pablo-spike` only. Pablo `scratchpad` only. Nothing here is kept.

- [ ] **Step 1a: Folder from a port** (automated).
  - Start a throwaway `node -e "require('http').createServer(()=>{}).listen(0)"` with its working folder set to a temp folder, and read its port.
  - Run `lsof -nP -iTCP:<port> -sTCP:LISTEN -t` for the pid, then `lsof -a -p <pid> -d cwd -Fn`.
  - Expected: the `n` line is the temp folder's real path, read without `sudo`.
  - Repeat against a Next.js dev server on a private port (the folder of the process listening must be the app folder).
- [ ] **Step 1b–1d: Webview harness.**
  - On `pablo-spike`, add a `persist:pablo` webview over the canvas, loading a local test page served on 3211. The page logs: `keydown`/`keyup` for `Meta` alone; the audio level from `getUserMedia({ audio: true })`; and every `keydown` with `metaKey` (z, shift+z, a).
  - Allow `media` for that partition in its permission handler.
  - Make the menu's `undo`, `redo` and `select-all` call `webview.sendInputEvent` with the matching key and `meta` (and `shift`) while the harness shows.
  - Run `npm run dev`, then ask the user to:
    - allow the microphone prompt
    - hold ⌘ alone for two seconds
    - press ⌘Z, ⇧⌘Z and ⌘A
  - Expected, read back from the page's log:
    1. A non-zero audio level.
    2. One Meta down and one Meta up per hold.
    3. All three shortcuts received by the page, and the canvas did not undo.
- [ ] **Step 2: Record and decide.**
  - Write each result in the ledger.
  - Any failure stops the plan. Report to the user with the evidence, because the design's Risks section depends on it.
  - Delete `pablo-spike` with `git branch -D pablo-spike` after the user has seen the results.

### Task 2: Pablo's page on 3211

**Files:**
- Modify: `web/package.json` (`dev`, `start` scripts)
- Modify: `host/server.mjs:42`
- Modify: `README.md` ("Open http://localhost:3000")
- Test: `host/server.test.mjs`

**Interfaces:**
- Produces: page at `http://localhost:${PABLO_WEB_PORT:-3211}`.
- Produces: the server accepts origins `http://localhost:3211` and `http://127.0.0.1:3211` by default.

- [ ] **Step 1: Failing test** `default origins are the page on 3211`. Start the host as the existing tests do, but without `PABLO_ORIGINS`. Then:
  - `GET /state` with `Origin: http://localhost:3211` and the token → 200.
  - The same with `Origin: http://localhost:3000` → 403.
- [ ] **Step 2: Run it.** `node --test host/server.test.mjs`. Expected: FAIL (3211 is refused).
- [ ] **Step 3: Implement.**
  - `ORIGINS` default becomes `http://localhost:3211,http://127.0.0.1:3211`.
  - Scripts: `"dev": "node scripts/build-frame.mjs && next dev -p ${PABLO_WEB_PORT:-3211}"`, and the same `-p` for `start`.
  - README: the address changes, plus one line saying histories saved at the old address stay there.
- [ ] **Step 4: Run it again.** Expected: PASS, and the whole `node --test host/` passes.
- [ ] **Step 5: Commit** `Move Pablo's page to port 3211`.

### Task 3: The folder of the process listening on a port

**Files:**
- Create: `host/listener.mjs`
- Create: `host/listener.test.mjs`

**Interfaces:**
- Produces: `export async function folderListeningOn(port: number): Promise<string | null>`. Returns the real path of the working folder of the process listening on `127.0.0.1` or `::1` at `port`, or `null` when nothing listens or it can't be read.

- [ ] **Step 1: Failing tests.**
  - `folder of a listening child`: spawn `node -e` listening on port 0 with `cwd` set to a temp folder, then assert `folderListeningOn(port) === fs.realpathSync(tmp)`.
  - `null for a free port`: assert `folderListeningOn(await freePort()) === null`.
- [ ] **Step 2: Run them.** `node --test host/listener.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement.** Two `lsof` calls through the host's existing `run` helper, as proven in Task 1a. Any error returns `null`.
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit** `Find the folder a dev server runs from`.

### Task 4: Attach: in-place sessions on a running dev server

**Files:**
- Modify: `host/routes.mjs` (add an export)
- Modify: `host/server.mjs` (state, `/attach`, preview guard)
- Test: `host/routes.test.mjs`
- Test: `host/server.test.mjs`

**Interfaces:**
- Consumes: `folderListeningOn` (Task 3); `routeFor`, `appsIn`, `createProxy`, `pickFolder`, `addWorkspace` (existing).
- Produces: `export function fileForAddress(app, files: string[], pathname: string): string | null`, where `files` are full paths.
  - It returns the file the framework treats as that address's page: the basename passes the framework's `page` test, or it is an `.html` file. Layouts and templates never count.
  - An exact `route.path` match beats a `pattern` match. A pattern segment `[name]` matches one segment, and `[...name]` or `[[...name]]` match the rest.
- Produces: `POST /attach` with body `{ address: string }`. It returns `{ sessionId: string, file: string | null }`, where `file` is relative to the session folder.
- Produces: session field `inPlace: true`, with `worktree` = the repo root (or the folder when it isn't in git) and `branch: null`.
- Produces: state field `folders: Record<origin, string>`, the remembered folders.

- [ ] **Step 1: Failing route tests** in `routes.test.mjs`, using its `app()` helper:
  - `fileForAddress` gives `app/projects/[id]/logs/page.tsx` for `/projects/abc/logs` in a Next app.
  - It gives `app/page.tsx`, not `app/layout.tsx`, for `/`.
  - It gives `pages/about.tsx` for `/about` (pages router).
  - It gives `src/routes/blog/[slug]/+page.svelte` for `/blog/x` (SvelteKit).
  - It gives `about.html` for `/about.html` (plain HTML).
  - It gives `null` for `/nowhere`, and `null` in a Vite app with no file routes.
- [ ] **Step 2: Failing server tests** in `server.test.mjs`. Start a throwaway HTTP server on a spare port, with its `cwd` set to a temp Next-style folder holding `package.json` with `next` and `app/page.tsx`.
  - `attach makes an in-place session on the running server`:
    - `POST /attach` `{ address: "http://localhost:<port>/" }` → `file === "app/page.tsx"`.
    - The session has `inPlace === true`, its worktree is the temp folder, and its `preview.status === "ready"`.
    - Its `preview.url` serves the page with `/__pablo/layer.js` added.
  - `attach again reuses the session`: the same `sessionId` comes back.
  - `attach refuses a non-local address`: `https://example.com/` → 400 "Pablo opens apps on localhost only for now."
  - `attach says when nothing answers` (Review Focus 2): a free port → 400 "Nothing is answering at http://localhost:<port>/."
  - `the folder listening now wins over a remembered one` (Review Focus 3): put a different folder in `state.folders` for that origin. Attach still uses the folder of the process listening.
  - `previews are refused in place`: `PUT /sessions/<id>/preview` → 400 "Component previews are off when Pablo works in your own folder."
- [ ] **Step 3: Run them.** `node --test host/`. Expected: the new tests FAIL.
- [ ] **Step 4: Implement `fileForAddress`** in `routes.mjs` (reuse `FRAMEWORKS` and its `page` tests).
- [ ] **Step 5: Implement `/attach`** in `server.mjs`:
  1. Parse the address. Refuse anything that isn't `http:` to `localhost` or `127.0.0.1` with a port.
  2. Check that something answers on the port (`answering` in `runner.mjs`).
  3. Take the folder from `folderListeningOn`. If that fails, use `state.folders[origin]`. If there's none, call `pickFolder()` and remember the answer. Cancelling → 400 "No folder chosen for <origin>."
  4. `addWorkspace`, then find or make the workspace's one in-place session.
  5. The app is the entry of `appsIn(root)` whose `dir` is the folder, else `{ dir: folder, kind: "dev" }`.
  6. Attach a preview with no child process: `createProxy({ host: "127.0.0.1", port }, layer)`, `status: "ready"`, `route` set to the address's path plus query, and `file` set to `fileForAddress(...)` made relative.
  7. Reuse the proxy when the session is already attached to the same port. Re-aim it only.
- [ ] **Step 6: Run the tests again.** Expected: PASS, and the whole `node --test host/` passes.
- [ ] **Step 7: Commit** `Attach Pablo to a running dev server, in the project's own folder`.

### Task 5: The write check and the `outside` step (server and agent)

**Files:**
- Modify: `host/server.mjs` (`PUT /sessions/:id/file`)
- Test: `host/server.test.mjs`
- Modify: `agent/pablo/main.py` (the dispatch near `kind == "hello"`)
- Modify: `agent/pablo/director.py`
- Create: `agent/tests/test_outside.py`

**Interfaces:**
- Produces: `PUT /sessions/:id/file` accepts an optional `expected: string`.
  - When given and the file on disk differs, it answers 409 `{ error: "The file changed outside Pablo.", content: <disk text> }` and writes nothing.
  - Without `expected`, the behaviour is unchanged.
- Produces: a client message `{ t: "outside", code: string }` and `Director.on_outside(code: str) -> None`. It is ignored before `hello` or when `code` is empty.
- Produces: otherwise, it appends a state `kind="outside"`, `label=OUTSIDE_LABEL`, `cause=""` on top of the head and sends it as a normal `state` message.
- Produces: `OUTSIDE_LABEL = "Changed outside Pablo"` in `director.py`.

- [ ] **Step 1: Failing tests.**
  - Host, `a write expecting old text is refused with the disk text`: write `a`, change the file to `b` on disk, then `PUT` with `expected: "a"` → 409, and `content === "b"`. The file is still `b`.
  - Host, `a write expecting the disk text goes through`.
  - Agent, `test_outside_appends_state`: after `on_hello` with one start state, `on_outside("new")` → the head has `kind == "outside"`, `label == "Changed outside Pablo"`, `code == "new"`, its parent is the start, and one `state` message is sent.
  - Agent, `test_outside_before_hello_is_ignored`.
- [ ] **Step 2: Run them.** `node --test host/server.test.mjs` and `cd agent && uv run pytest tests/test_outside.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The 409 needs a body beyond the message. Add an optional third argument to `Problem` for extra fields, and send them in the error response.
  - Agent: `materialize()` the doc, then `doc.add(...)`, then send.
- [ ] **Step 4: Run all three suites.** Expected: PASS.
- [ ] **Step 5: Commit** `Refuse writes over outside edits; record them as a step`.

**Ruling (made here, carried to the ledger).** The design says the agent is unchanged. The agent keeps its own copy of the history and takes the page's history only on the first `hello` (`director.py` `on_hello`, which returns early once ready). So a step added mid-session must reach it through one new message. Nothing in prompts, models or the voice pipeline changes. Cost if wrong: one small protocol addition that the design didn't list.

### Task 6: The page: checked writes and the "Changed outside Pablo" step

**Files:**
- Modify: `web/src/lib/protocol.ts:7` (`StateKind` adds `"outside"`; `ClientMessage` adds `{ t: "outside"; code: string }`)
- Modify: `web/src/lib/timeline.ts`
- Test: `web/src/lib/timeline.test.ts`
- Modify: `web/src/lib/host.ts` (file write)
- Modify: `web/src/lib/usePablo.ts` (`DesignTarget.write`, `put` at `:280-296`, `syncSides` at `:348-361`, load at `:745-764`)

**Interfaces:**
- Consumes: the 409 and `outside` message from Task 5.
- Produces: `export function outsideStep(t: Timeline, code: string, at: number): Timeline`. It appends `{ id: "s<max+1>", parent: <viewed id>, code, label: "Changed outside Pablo", cause: "", kind: "outside", at }` and views it. It is used only before the agent has joined.
- Produces: `DesignTarget` `file.write(code, expected?: string): Promise<{ changed?: string }>` and `OtherFiles.write(path, code, expected?: string)` with the same return shape.
- Produces: `usePablo(...)` takes a new argument `shownAt: number`. When it changes, the file is read again and compared.

- [ ] **Step 1: Failing tests** in `timeline.test.ts`:
  - `outsideStep appends and views the disk text`: from a two-state timeline viewing state 1, the result has three states. The last has `kind: "outside"`, the right `code` and label, `parent` = the viewed state's id, and `id` `"s3"` when the highest id is `s2`. `view === 2`.
  - `outsideStep ids follow the highest number` (ids `s1`, `s7` → `s8`).
- [ ] **Step 2: Run them.** `cd web && pnpm vitest run src/lib/timeline.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement `outsideStep`.** Then wire it in `usePablo.ts`:
  - **Main file, `put`.** Write with `expected = written.current.main`. On `{ changed }`:
    - set `written.current.main = changed`
    - when the agent is connected, send `{ t: "outside", code: changed }`, and the agent's `state` reply appends the step by the usual path
    - otherwise apply `outsideStep` locally
    - return `{ ok: false, error: "The file changed outside Pablo, so this wasn't written. The change is in the history as its own step." }`
  - **On load.** Replace the "start again" branch at `:760-764`. When a saved history exists and its viewed code differs from the disk, apply `outsideStep` before `hello`. A first visit still starts with "Start".
  - **On `shownAt` change.** Read the file. If it differs from `written.current.main`, take the same path as `put`'s `{ changed }`.
  - **Other files, `syncSides`.** Write with `expected = known.get(path)` every time, not only the first. On `{ changed }`, `known.set(path, changed)`, skip the write, and log "<path> changed outside Pablo, so it was left as it is."
- [ ] **Step 4: Run the tests.** `cd web && pnpm test`. Expected: PASS.
- [ ] **Step 5: Commit** `Show edits made outside Pablo as a step instead of losing the history`.

**Ruling (made here, carried to the ledger).** The design asks for the same step for other components' files. They are checked before every write and never written over. A visible step for them is deferred, because the agent's history has no record of other files, and a page-only step would give the page and agent different ids. Cost if wrong: an outside edit to another component's file appears only in the log, not on the scrubber.

### Task 7: The page's embedded mode

**Files:**
- Create: `web/src/lib/embed.ts` (+ `embed.test.ts`)
- Modify: `web/src/lib/host.ts` (add `attach`)
- Modify: `web/src/app/page.tsx` (`:109` Workbench key and props, `:527-533` Escape, `:763-775` and `:870-875` corner buttons, `:306` previews)
- Modify: `web/src/components/SidePanel.tsx`
- Create: `web/frame/keys.test.ts`

**Interfaces:**
- Consumes: `POST /attach` (Task 4) and `shownAt` (Task 6).
- Produces:
  ```ts
  export type OpenMessage = { address: string; size?: { width: number; height: number } };
  export type EmbedHost = { ready(): void; done(): void; onOpen(cb: (m: OpenMessage) => void): () => void };
  /** The host's calls when the page runs inside one (window.pabloHost), else null. */
  export function embedHost(w?: Window): EmbedHost | null;
  /** embedHost(), read on mount and again on the window event "pablo:host" (a host that sets it late, or a test). */
  export function useEmbedHost(): EmbedHost | null;
  /** A change that was still running when another screen was opened, kept for that file until it is next opened. */
  export function saveStopped(fileKey: string, words: string): void;
  export function takeStopped(fileKey: string): string | null;   // returns and clears
  /** Revised 2026-12-04: of the components that wrote the screen, outermost first, the first written in the project; else null. */
  export function topFile(owners: Owner[], files: string[], root: string, defines?: Record<string, string[]>): string | null;
  /** Asks the page's layer ("find-top") until it answers, then passes on the components that wrote the screen. */
  export function useTopOfScreen(getWindow: () => Window | null | undefined, enabled: boolean, onAnswer: (owners: Owner[]) => void): void;
  ```
- Produces: `host.attach(address: string): Promise<{ sessionId: string; file: string | null }>`.
- Produces: `SidePanel` prop `embedded: boolean`.

- [ ] **Step 1: Failing tests.**
  - `embed.test.ts`:
    - `embedHost is null without window.pabloHost`.
    - `embedHost wraps window.pabloHost` (a fake with spies).
    - Revised 2026-12-04, `topFile`: takes the outermost component written in the project; passes over a name several files define; takes a component known by its file; is null when none is in the project.
    - `owners.test.ts`, `topWriters`: puts first the component the whole screen is written from; leaves out a component that only holds the screen; of two at the top, puts first the one that wrote more; finds the top many components deep; is empty when no framework says anything.
    - `takeStopped returns what saveStopped kept, once`: a second `takeStopped` gives `null`, and another file's key gives `null`.
  - `keys.test.ts` (Review Focus 5): `Escape in a text field of the design is not posted`, and `Escape elsewhere is posted as a shortcut`. Use the module's `post` hook as `modes.test.ts` does for its modules.
- [ ] **Step 2: Run them.** `cd web && pnpm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.**
  - **`embed.ts` and `host.attach`.**
  - **In `page.tsx`, when `useEmbedHost()` is not null:**
    - Call `ready()` once.
    - If an `open` arrives for a different file while a change is running, call `saveStopped(oldKey, words)` before switching. Opening that file later shows "Stopped on "<words>" when you opened another screen.", with Return to try it again, as the existing dropped-message offer does.
    - On `open`, call `attach`, then `setSession` and `setFile`. Apply `size`, when given, the way the size panel does (`web/src/lib/view.ts`). Bump `shownAt`.
    - The Escape chain at `:527-533` ends with `else embed.done()`.
    - A **Done** button replaces `GitButton` at `:870` and calls `done()`.
    - `SidePanel` gets `embedded`: it hides workspaces, sessions, branches and the folder picker, and keeps the session log and the component list.
    - A 10-minute timer starts on `done` and clears on `open`. When it fires, the Workbench unmounts (the voice room closes) until the next `open`.
    - With a session and no file, ask the page's layer for `topWriters` (revised 2026-12-04: this replaced a first click the user rejected). Pass the answer to `topFile(...)` and then `setFile`. When it returns `null`, show "Pablo can't tell which file draws this screen." with the component list.
    - When `session.inPlace` and the app isn't drawing the component, show "The app isn't drawing <name> right now." instead of calling `usePreview`.
  - Outside a host nothing changes.
- [ ] **Step 4: Run the tests.** `cd web && pnpm test && pnpm lint`. Expected: PASS.
- [ ] **Step 5: Check in a browser, on private ports.**
  - Run the host with `PABLO_HOST_PORT=3299 PABLO_HOME=<scratch> PABLO_ORIGINS=http://localhost:3150` and the page with `PABLO_WEB_PORT=3150`.
  - Serve a throwaway Next app on another port.
  - In your own background Browser tab, use the JavaScript tool to set a fake `window.pabloHost` that records calls and keeps the `onOpen` callback. Dispatch `pablo:host`, then call the callback with `{ address: "http://localhost:<port>/" }`.
  - Expected:
    - the page shows the app with its page file picked
    - Escape walks back one thing per press, then calls `done`
    - Done calls `done`
    - opening a second address mid-change and then the first again shows the "Stopped on" note
- [ ] **Step 6: Commit** `Run Pablo inside a host: open on an address, Done and Escape go back`.

### Task 8: Tangent: the setting and Pablo's processes

**Files:**
- Create: `src/shared/pablo.ts`
- Create: `src/main/pablo/settings.ts`
- Create: `src/main/pablo/supervisor.ts`
- Modify: `src/main/index.ts` (IPC registration, quit)
- Modify: `src/preload/index.ts` and `src/preload/api.d.ts` (`tangent.pablo` API)
- Modify: `src/renderer/ui/Connections.tsx` (Experimental section)
- Test: `tests/node/pablo-settings.test.ts`
- Test: `tests/node/pablo-supervisor.test.ts`

**Interfaces:**
- Produces, in `src/shared/pablo.ts`:
  ```ts
  export const PABLO_HOST_PORT = 3210
  export const PABLO_PAGE_PORT = 3211
  export const PABLO_PAGE_ORIGIN = 'http://localhost:3211'
  export const PABLO_PARTITION = 'persist:pablo'
  export const PABLO_IPC = { settingsGet: 'pablo:settings:get', settingsSet: 'pablo:settings:set', ensure: 'pablo:ensure' } as const
  export interface PabloSettings { enabled: boolean; folder: string }
  export type PabloEnsure = { ok: true; pageUrl: string } | { ok: false; error: string; logPath: string }
  export function isLocalDevAddress(url: string): boolean   // http(s)://localhost:<port> or 127.0.0.1:<port>
  export function isPabloPageUrl(url: string): boolean      // origin === PABLO_PAGE_ORIGIN
  ```
- Produces: `readPabloSettings(dir: string): PabloSettings` and `writePabloSettings(dir: string, s: PabloSettings): Promise<void>`. Stored in `<userData>/pablo.json`. The default is `{ enabled: false, folder: '' }`.
- Produces:
  ```ts
  createPabloSupervisor(deps: {
    folder: string
    logPath: string
    probe(port: number): Promise<boolean>
    spawn(cmd: string, args: string[], opts: { cwd: string; log: string }): { kill(): void; exited: Promise<number> }
    waitMs?: number
  }): { ensure(): Promise<PabloEnsure>; stop(): void }
  ```

- [ ] **Step 1: Failing tests.**
  - Settings: `defaults when the file is missing or unreadable`, and `round trip`.
  - URL rules: `isLocalDevAddress` is true for `http://localhost:3000/x` and `http://127.0.0.1:5173`. It is false for `https://cloud.livekit.run`, `http://localhost` (no port) and `https://example.com`.
  - Supervisor, using fake `probe` and `spawn`:
    - `uses a running Pablo and never stops it`: both ports answer → ok, no spawn, and `stop()` kills nothing.
    - `starts dev.sh when nothing answers and stops it on quit`: the spawn is `./dev.sh` with `cwd` = folder. `stop()` kills it.
    - `refuses when only 3210 answers` (Review Focus 1): ok false, error "An older Pablo is running on port 3210. Stop it, then try again.", and no spawn.
    - `fails with the log path when it doesn't come up in time` (Review Focus 1): ok false, and `logPath` set.
    - `fails when the folder has no dev.sh`.
- [ ] **Step 2: Run them.** `npm run test -- tests/node/pablo-`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The supervisor spawns in its own process group, and `stop()` signals the group.
  - `index.ts` calls `ensure()` once at start when the setting is on, and again when it is switched on. It calls `stop()` on `will-quit`.
  - The Connections section is titled "Experimental", with a "Pablo" switch and a folder field with a "Choose…" button (the existing dialog IPC). Under it, one line: "Opens a preview of a localhost app in Pablo, to change it by voice. Needs Pablo running from its folder."
- [ ] **Step 4: Run the checks.** `npm run typecheck && npm run lint && npm run test`. Expected: PASS.
- [ ] **Step 5: Ask the user which identity to commit to Tangent with.** Then commit `Experimental: start Pablo when it is switched on`.

### Task 9: Tangent: the warm webview, the seam, the button

**Files:**
- Modify: `electron.vite.config.ts` (preload inputs `index` and `pablo`)
- Create: `src/preload/pablo.ts`
- Modify: `src/main/index.ts` (`:318-325` attach rule, `:706` permission handler, `:754-758` Escape)
- Create: `src/renderer/pablo/ui.ts`
- Create: `src/renderer/pablo/PabloStage.tsx`
- Modify: `src/renderer/App.tsx` (mount the stage; menu switch at `:799`)
- Modify: `src/renderer/preview/ui.ts:10-13` (`PreviewHandle.currentUrl?(): string`)
- Modify: `src/renderer/preview/PreviewCard.tsx` (register `currentUrl`)
- Modify: `src/renderer/preview/PreviewTools.tsx` (the button)
- Test: `tests/node/pablo-main.test.ts`
- Test: `tests/renderer/pablo-ui.test.ts`

**Interfaces:**
- Consumes: Task 8's shared module and `tangent.pablo.ensure()`. Pablo's page calls `window.pabloHost` (Task 7).
- Produces, in the preload `src/preload/pablo.ts`: `window.pabloHost = { ready(), done(), onOpen(cb) }`.
  - `ready` and `done` call `ipcRenderer.sendToHost('pablo:ready' | 'pablo:done')`.
  - `onOpen` listens for `'pablo:open'` and returns an unsubscribe.
- Produces, in main:
  - `pabloWebviewAllowed(partition: string, src: string): boolean`
  - `pabloPermission(permission: string, origin: string, mediaTypes?: string[]): boolean`, true only for `media` with audio only, from `PABLO_PAGE_ORIGIN`
- Produces, in the renderer (`ui.ts`):
  - `openPablo(address: string, size?)`, `closePablo()`, `isPabloShown(): boolean`
  - `pabloMenuAction(action: string): 'undo' | 'redo' | 'select-all' | 'ignore' | null`. It returns `null` when Pablo is hidden, so the normal switch runs.

- [ ] **Step 1: Failing tests.**
  - `pabloWebviewAllowed` is true only for `PABLO_PARTITION` with a Pablo page URL. It is false for that partition with another URL, and false for the preview partition.
  - `pabloPermission` allows `media` with `['audio']` from the Pablo origin. It refuses `video`, other origins, and other permissions.
  - `pabloMenuAction` returns `null` while hidden. While shown it maps `undo`, `redo` and `select-all` through and gives `'ignore'` for `command-palette`, `toggle-agent-panel` and `new-note`.
  - `openPablo then closePablo toggles isPabloShown`.
- [ ] **Step 2: Run them.** `npm run test -- tests/node/pablo-main tests/renderer/pablo-ui`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - **Attach rule.** In `will-attach-webview`, allow when `pabloWebviewAllowed`, and set `webPreferences.preload` to the built `pablo` preload (Tangent's own file, never the page's choice) with the sandbox and context isolation on. Otherwise keep today's rule.
  - **Permissions.** `session.fromPartition(PABLO_PARTITION).setPermissionRequestHandler` (and `setPermissionCheckHandler`) uses `pabloPermission`. The preview partition is unchanged.
  - **Escape.** The Escape forwarding in `web-contents-created` skips contents whose session is the Pablo partition's.
  - **The stage.** `PabloStage` mounts once while the setting is on and `ensure` is ok.
    - It is a `<webview partition=PABLO_PARTITION src=pageUrl>` over the canvas area, as `PreviewFullscreen` positions itself.
    - When hidden it has `visibility: hidden; pointer-events: none` (never unmounted).
    - When shown it fades in over 120 ms and takes the focus.
    - On `ipc-message` `pablo:ready`, mark it ready and send any queued `open`. On `pablo:done`, call `closePablo()` and focus the canvas.
    - If `ensure` failed, the button opens a small message with the error and `logPath` instead of a blank stage.
  - **Menu.** At the top of the menu-action switch: `const p = pabloMenuAction(action); if (p === 'ignore') return; if (p) return sendKeyToPablo(p)`. Here `sendKeyToPablo` uses `webview.sendInputEvent` as proven in Task 1.
  - **The button.** In `PreviewTools`, an "Open in Pablo" button appears when the setting is on and `isLocalDevAddress(handle.currentUrl())`. It calls `openPablo(currentUrl, size)`, where `size` is the card's chosen screen size from its Size menu, else omitted. Its tooltip: "Change this screen by voice in Pablo · Esc comes back".
- [ ] **Step 4: Run the checks.** `npm run typecheck && npm run lint && npm run test`. Expected: PASS.
- [ ] **Step 5: Commit** `Experimental: open a localhost preview in Pablo`.

### Task 10: The whole loop, with the user

**Files:** `README.md` in Pablo (a "Opened from another app" section). One paragraph in Tangent's `README.md` under "Mac experience".

- [ ] **Step 1: Write both READMEs.**
  - Pablo: the seam (`window.pabloHost`: `ready`, `done`, `onOpen`), in-place mode, outside-edit steps, the 10-minute sleep, and that previews are off in this mode.
  - Tangent: the experimental switch, the button, Esc, and that Pablo needs LiveKit Cloud and `uv` for now.
- [ ] **Step 2: The user runs it, with me reading along.** Pablo runs on 3210 and 3211 from this branch. That needs the user to stop their own `./dev.sh` first, and is their call. Tangent runs from `~/Tangent` on `pablo` with the switch on, and the card points at a `localhost` Next.js app. Expected, in order:
  1. Open in Pablo shows the screen with its page file picked.
  2. A spoken change lands, and the card behind updates.
  3. Escape walks back and closes, and the canvas has focus.
  4. Reopening the same card is instant, and undo reaches the earlier change.
  5. Editing the file in an editor, then reopening, shows "Changed outside Pablo" in the history. Undo puts Pablo's version back, and redo brings the edit back.
  6. A Vite or React Router app opens on its top component (its `App` file, say), ready to talk, with no click.
  7. ⌘Z inside Pablo undoes in Pablo, not on the canvas.
- [ ] **Step 3: Commit.** Commit the READMEs in each repo. Push only when the user asks. The Tangent pull request goes to its owner for review.
