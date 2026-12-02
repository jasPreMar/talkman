"""Measuring how well a pair of models follows a designer.

    uv run python -m pablo.measure --fast A,B --slow X --scenarios 2 --turns 6

For each fast and slow model it runs real sessions and scores them. Nothing
is simulated: the tool starts a copy of Pablo of its own (agent, host and
page, on ports of its own), opens the page in a headless browser, and types
requests into it the way a designer would. The session's own record (see
`trace.py`) is then read for what each request came to.

The requests are not a fixed list. A model plays the designer: before each
request it is shown the design as it is by then and told only what kind of
thing to ask for, so no two runs ask the same things and nothing in Pablo
can be shaped to the questions. `--seed` repeats a run's choice of subjects
and kinds; the wording still varies.

A turn is marked by a referee: a model that is neither of the two being
measured, given what was asked and what the page measured, and asked the
same question as Pablo's own judge. So the marks do not rest on the models
under test, and the judge is marked too, against the referee.

It spends credits: about four model calls for each turn, beside Pablo's own.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import random
import signal
import socket
import statistics
import subprocess
import sys
import time
from collections import Counter
from dataclasses import asdict, dataclass, field
from pathlib import Path

from .seen import effect, parse as parse_look
from .undo import changed_at

AGENT_DIR = Path(__file__).resolve().parent.parent
ROOT = AGENT_DIR.parent
DEFAULT_REFEREE = "openai/gpt-6.1-sol"
DEFAULT_DESIGNER = "google/gemini-3.8-flash"
AGENT_NAME = "pablo-measure"

# -- reading a session's record ---------------------------------------------------------


@dataclass
class Made:
    """One state a turn put on screen."""

    id: str
    label: str
    second: bool = False
    """Made on the second look, not by the first answer."""
    changed: bool | None = None
    """Whether the page measured a change in view. None when it never measured the state."""
    measured: str = ""


@dataclass
class Turn:
    words: str
    kind: str = ""
    """What kind of request the stand-in designer was asked to make."""
    outcome: str = ""
    states: list[Made] = field(default_factory=list)
    said: list[str] = field(default_factory=list)
    first_s: float | None = None
    """From the request to the first thing Pablo showed or said."""
    settled_s: float | None = None
    """From the request to the last thing that happened because of it."""
    trouble: str = ""
    judged: bool | None = None
    judge_why: str = ""
    looked: str = ""
    tries: int = 0
    errors: list[str] = field(default_factory=list)
    asks: dict[str, int] = field(default_factory=dict)
    referee_first: bool | None = None
    """The referee's mark for what the first answer did."""
    referee_final: bool | None = None
    """The referee's mark for what was on screen in the end."""
    referee_why: str = ""


def score(events: list[dict]) -> list[Turn]:
    """One turn for each typed request in a session's record, with what came of it."""
    turns: list[Turn] = []
    turn: Turn | None = None
    began = 0.0
    second = False
    by_id: dict[str, Made] = {}
    # Each state's file, so that a state is described by the element its change was made to.
    files = {event.get("hash"): str(event.get("code") or "") for event in events if event.get("e") == "file"}
    codes: dict[str, str] = {}
    parents: dict[str, str] = {}
    for event in events:
        kind, at = event.get("e"), float(event.get("at") or 0.0)
        if kind == "sent" and event.get("t") == "state" and event.get("file") in files:
            codes[str(event.get("id"))] = files[event["file"]]
            parents[str(event.get("id"))] = str(event.get("parent") or "")
        if kind == "heard" and event.get("how") == "typed":
            turn, began, second = Turn(words=str(event.get("text") or "")), at, False
            turns.append(turn)
            continue
        if turn is None:
            continue
        since = round(at - began, 1)
        if kind == "ask":
            brain = str(event.get("brain") or "")
            turn.asks[brain] = turn.asks.get(brain, 0) + 1
        elif kind == "sent" and event.get("t") == "state":
            # A jump with no words behind it only records where the designer already was.
            if event.get("kind") in ("edit", "repair") or (event.get("kind") == "jump" and event.get("cause")):
                made = Made(str(event.get("id")), str(event.get("label") or ""), second)
                by_id[made.id] = made
                if event.get("replaces"):
                    turn.states = [state for state in turn.states if state.id != event["replaces"]]
                turn.states.append(made)
                turn.first_s = since if turn.first_s is None else turn.first_s
        elif kind == "sent" and event.get("t") == "say":
            turn.said.append(str(event.get("text") or ""))
            turn.first_s = since if turn.first_s is None else turn.first_s
        elif kind == "handled" and not turn.outcome:
            turn.outcome = str(event.get("why") or "")
        elif kind == "seen" and not event.get("hand") and event.get("id") in by_id:
            look = parse_look(event)
            id = str(event["id"])
            edited = changed_at(codes[parents[id]], codes[id]) if parents.get(id) in codes and id in codes else None
            told = effect(look, 8, 10, edited) if look else None
            if told:
                by_id[event["id"]].changed = told.changed
                by_id[event["id"]].measured = told.text
        elif kind == "trouble":
            turn.trouble, second = str(event.get("why") or ""), True
        elif kind == "judged":
            turn.judged = bool(event.get("ok"))
            turn.judge_why = str(event.get("why") or "")
            second = second or not turn.judged
        elif kind == "looked":
            turn.looked, turn.tries = str(event.get("outcome") or ""), int(event.get("tries") or 0)
        elif kind == "error":
            turn.errors.append(str(event.get("error") or ""))
        if kind in ("sent", "seen", "judged", "looked", "handled", "tried", "error"):
            turn.settled_s = since
    return turns


def grade(turn: Turn) -> str:
    """What a turn came to, in a few words."""
    if not turn.states:
        if turn.said:
            return "answered"
        return "failed" if turn.errors else "nothing done"
    if turn.referee_final is None:
        return "not measured"
    if not turn.referee_final:
        return "wrong"
    # The second look made it right: the first answer was wrong, or left nothing on screen at all.
    first = [state for state in turn.states if not state.second]
    put_right = any(state.second for state in turn.states) and (turn.referee_first is False or not first)
    return "put right" if put_right else "right first time"


def summarise(turns: list[Turn]) -> dict:
    """How a set of turns adds up."""
    firsts = [turn.first_s for turn in turns if turn.first_s is not None]
    asks: Counter = Counter()
    for turn in turns:
        asks.update(turn.asks)
    both = [turn for turn in turns if turn.judged is not None and turn.referee_first is not None]
    return {
        "turns": len(turns),
        "grades": dict(Counter(grade(turn) for turn in turns)),
        "first_s_median": round(statistics.median(firsts), 1) if firsts else None,
        "second_looks": dict(Counter(turn.looked for turn in turns if turn.looked)),
        "calls_per_turn": {brain: round(count / len(turns), 1) for brain, count in sorted(asks.items())} if turns else {},
        # The judge is Pablo's own check. The referee's mark is taken for the truth.
        "judge": {
            "seen": len(both),
            "agreed": sum(turn.judged == turn.referee_first for turn in both),
            "missed": sum(turn.judged and not turn.referee_first for turn in both),
            "false_alarms": sum(not turn.judged and turn.referee_first for turn in both),
        },
    }


def conversation(turns: list[Turn]) -> str:
    """The turns so far as a judge is given a conversation: what was said, made and measured."""
    lines: list[str] = []
    for turn in turns:
        lines.append(f"designer: {turn.words}")
        for state in turn.states:
            lines.append(f'pablo: made {state.id} "{state.label}". On screen: {state.measured or "not measured."}')
        lines += [f'pablo: said "{text}"' for text in turn.said]
        if not turn.states and not turn.said:
            lines.append("pablo: did nothing")
    return "\n".join(lines)


# -- the stand-in designer and the referee ----------------------------------------------

SUBJECTS = (
    "a sign-in form",
    "a pricing card",
    "a profile card for a person",
    "a settings panel with a few switches",
    "a navigation bar for a web app",
    "a table of recent orders",
    "a music player",
    "a weather widget",
    "a comment with replies",
    "a file upload area",
    "a landing page hero for a small product",
    "a dashboard with three numbers and a chart placeholder",
    "a to-do list",
    "a chat window",
    "a product page for a pair of shoes",
    "a calendar for one month",
    "a notification list",
    "a search field with suggestions",
    "a checkout summary",
    "an empty state for a page with no projects yet",
)

KINDS = (
    "change how one thing looks: one property of one element",
    "change what one thing says",
    "add one small thing",
    "remove one thing",
    "move one thing somewhere else, or change the order of things",
    "give a vague direction about feel, with no specifics",
    "ask for something that is set and not drawn: a tooltip, where a link goes, a name for screen readers",
    "ask a question about the design that needs no change",
    # Harder ones: more than one thing at once, or a thing that has to be found or worked out.
    "ask for two different changes in one sentence",
    "ask for one thing in relation to another on screen: as wide as it, lined up with it, the same colour as it",
    "pick out one of several similar things by where it is or what it says, and change only that one",
    "change how something behaves: what happens on a click, on hover, or while typing",
    "change how a group of things is arranged: their direction, their spacing, how they line up",
    "ask for a change to everything of one kind at once: every heading, all the buttons, each row",
)
LATER_KINDS = (
    "follow on from your last request with a few words that only make sense after it: more, less, the other way",
    "say your last request did not come out as you meant, and say what you meant",
    "take back one thing you asked for earlier, not the latest, by describing it, and keep everything else",
    "ask again, in other words, for something you asked for earlier, as if it had not come out right",
    "change your mind about your last request: ask for the opposite, or for something else in its place",
)
"""Kinds of request that need something to have been asked before them."""

DESIGNER_SYSTEM = """You play a product designer who is talking to a tool that changes a live design while they speak. You are shown the design's source as it is now, and everything you have said so far. Say the next thing.

- Make the kind of request you are told to make, about the design as it is now.
- Speak the way a designer thinks aloud: one short sentence, plain words, as it would be said out loud.
- Name things by what they are or what they say. Never use code, class names or file terms, and give a number only where a designer would say one.
- Do not repeat a request you have already made.
- Reply with the sentence only: no quotes, no explanation."""


def plan(rng: random.Random, turns: int) -> tuple[str, list[str]]:
    """What a scenario is about, and the kind of each request after the first."""
    kinds: list[str] = []
    for i in range(max(0, turns - 1)):
        pool = KINDS + (LATER_KINDS if i >= 1 else ())
        fresh = [kind for kind in pool if kind not in kinds] or list(pool)
        kinds.append(rng.choice(fresh))
    return rng.choice(SUBJECTS), kinds


async def _reply(model: str, system: str, user: str) -> str:
    from .brains import make_llm, texts

    return "".join([piece async for piece in texts(make_llm(model, None), system, user)]).strip()


async def next_request(model: str, code: str, said: list[str], kind: str) -> str:
    listed = "\n".join(f"- {words}" for words in said) or "(nothing yet)"
    user = f"<design>\n{code.strip() or '(nothing designed yet)'}\n</design>\n<said>\n{listed}\n</said>\n<kind>{kind}</kind>"
    words = await _reply(model, DESIGNER_SYSTEM, user)
    return " ".join(words.strip().strip('"').split())


async def referee(model: str, before: list[Turn], turn: Turn, states: list[Made]) -> tuple[bool | None, str]:
    """Is what these states were measured to do what the turn asked? None when it cannot be said."""
    from .ops import Ok, OpParser, Rethink
    from .prompts import JUDGE_SYSTEM

    measured = [state for state in states if state.measured]
    if not measured:
        return None, ""
    listed = "\n".join(
        f'{"after a second look, " if state.second else ""}{state.id} "{state.label}": {state.measured}' for state in measured
    )
    said_so_far = conversation(before + [Turn(words=turn.words, states=states, said=turn.said)])
    user = f"<turns>\n{said_so_far}\n</turns>\n<asked>{turn.words}</asked>\n<measured>\n{listed}\n</measured>"
    for op in OpParser().feed(await _reply(model, JUDGE_SYSTEM, user)):
        if isinstance(op, Ok):
            return True, ""
        if isinstance(op, Rethink):
            return False, op.brief
    return None, ""


async def mark(model: str, turns: list[Turn]) -> None:
    """Have the referee mark every turn that put something on screen."""
    for i, turn in enumerate(turns):
        if not turn.states:
            continue
        first = [state for state in turn.states if not state.second]
        try:
            turn.referee_first, why = await referee(model, turns[:i], turn, first)
            if len(first) == len(turn.states):
                turn.referee_final, turn.referee_why = turn.referee_first, why
            else:
                turn.referee_final, turn.referee_why = await referee(model, turns[:i], turn, turn.states)
        except Exception as err:  # noqa: BLE001 - a turn the referee could not be asked about stays unmarked
            turn.referee_why = f"the referee could not be asked: {err.__cause__ or err}"


# -- a browser, driven over its debugging port -----------------------------------------------

CHROMES = (
    os.environ.get("PABLO_CHROME", ""),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
)

FOCUS_BOX = """(() => {
  const box = document.querySelector('[placeholder="Type a change"]');
  if (box) { box.focus(); return document.activeElement === box; }
  const open = [...document.querySelectorAll('button')].find((b) =>
    ((b.getAttribute('aria-label') || '') + (b.title || '')).includes('Type instead of speaking'));
  if (open) open.click();
  return false;
})()"""


class Browser:
    """A headless Chrome showing one page, with just enough of its debugging protocol to type into it."""

    def __init__(self, port: int, profile: Path) -> None:
        self.port, self.profile = port, profile
        self._process: subprocess.Popen | None = None
        self._session = None
        self._socket = None
        self._n = 0

    async def open(self, url: str) -> None:
        import aiohttp

        binary = next((path for path in CHROMES if path and Path(path).exists()), None)
        if binary is None:
            raise RuntimeError("No Chrome was found. Set PABLO_CHROME to a Chrome or Chromium binary.")
        self._process = subprocess.Popen(
            [
                binary,
                "--headless=new",
                f"--remote-debugging-port={self.port}",
                f"--user-data-dir={self.profile}",
                "--window-size=1280,860",
                "--no-first-run",
                "--no-default-browser-check",
                "--mute-audio",
                # The canvas waits for frames to be drawn. A browser nobody is looking at
                # stops drawing them unless it is told not to.
                "--disable-backgrounding-occluded-windows",
                "--disable-renderer-backgrounding",
                "--disable-background-timer-throttling",
                url,
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        self._session = aiohttp.ClientSession()
        for _ in range(100):
            try:
                async with self._session.get(f"http://127.0.0.1:{self.port}/json") as response:
                    pages = [page for page in await response.json() if page.get("type") == "page"]
                if pages:
                    self._socket = await self._session.ws_connect(pages[0]["webSocketDebuggerUrl"], max_msg_size=0)
                    return
            except aiohttp.ClientError:
                pass
            await asyncio.sleep(0.1)
        raise RuntimeError("Chrome did not open its debugging port.")

    async def call(self, method: str, **params: object) -> dict:
        self._n += 1
        n = self._n
        await self._socket.send_json({"id": n, "method": method, "params": params})
        while True:
            message = json.loads((await self._socket.receive()).data)
            if message.get("id") == n:
                return message.get("result") or {}

    async def evaluate(self, script: str) -> object:
        result = await self.call("Runtime.evaluate", expression=script, returnByValue=True, awaitPromise=True)
        return (result.get("result") or {}).get("value")

    async def type(self, words: str) -> None:
        """Type words into Pablo's box and send them, as a designer who types would."""
        for _ in range(60):
            if await self.evaluate(FOCUS_BOX):
                break
            await asyncio.sleep(0.25)
        else:
            raise RuntimeError("The page's typing box could not be reached.")
        await self.call("Input.insertText", text=words)
        key = {"key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13, "nativeVirtualKeyCode": 13}
        await self.call("Input.dispatchKeyEvent", type="keyDown", text="\r", **key)
        await self.call("Input.dispatchKeyEvent", type="keyUp", **key)

    async def close(self) -> None:
        if self._socket:
            await self._socket.close()
        if self._session:
            await self._session.close()
        if self._process:
            self._process.terminate()
            try:
                self._process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self._process.kill()


# -- running sessions -----------------------------------------------------------------------

QUIET_S = 3.0
"""How long nothing may happen in a session before a request counts as dealt with."""
TURN_WAIT_S = 120.0


def _read(path: Path) -> list[dict]:
    from .trace import load

    try:
        return load(path)
    except (OSError, ValueError):
        return []


def _settled(events: list[dict], words: str) -> bool:
    """Has everything that follows from these words happened, as far as the record shows?"""
    at = next((i for i in range(len(events) - 1, -1, -1) if events[i].get("e") == "heard" and events[i].get("text") == words), None)
    if at is None:
        return False
    after = events[at + 1 :]
    kinds = [event.get("e") for event in after]
    if "handled" not in kinds and "error" not in kinds:
        return False
    activity = [event for event in after if event.get("e") == "sent" and event.get("t") == "activity"]
    if activity and activity[-1].get("status") != "idle":
        return False
    if kinds.count("trouble") > kinds.count("looked"):
        return False
    judging = sum(1 for event in after if event.get("e") == "ask" and event.get("brain") == "judge")
    if judging > kinds.count("judged") + sum(1 for event in after if event.get("e") == "error" and event.get("where") == "judge"):
        return False
    # A second look that the judge set off is announced by a `trouble` of its own.
    return time.time() - float(events[-1].get("at") or 0.0) >= QUIET_S


def _latest_code(events: list[dict]) -> str:
    """The design as the session's record last sent it to the page."""
    files = {event.get("hash"): event.get("code") for event in events if event.get("e") == "file"}
    for event in reversed(events):
        if event.get("e") == "sent" and event.get("t") == "state" and event.get("file") in files:
            return str(files[event["file"]] or "")
    return ""


def in_use(port: int) -> bool:
    """Is something listening on this port, under either of this machine's own names?

    Both are tried because Pablo's page and its canvas use one each: a port taken
    under one name only would give a page whose canvas never answers.
    """
    for family, host in ((socket.AF_INET, "127.0.0.1"), (socket.AF_INET6, "::1")):
        try:
            with socket.socket(family, socket.SOCK_STREAM) as probe:
                probe.settimeout(0.3)
                if probe.connect_ex((host, port)) == 0:
                    return True
        except OSError:
            continue
    return False


def _spawn(command: list[str], cwd: Path, env: dict[str, str], log: Path) -> subprocess.Popen:
    # In a group of its own, so that what it starts in turn (a dev server's workers) stops with it.
    return subprocess.Popen(command, cwd=cwd, env=env, stdout=log.open("w"), stderr=subprocess.STDOUT, start_new_session=True)


def _stop(process: subprocess.Popen) -> None:
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except (ProcessLookupError, PermissionError):
        return
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except (ProcessLookupError, PermissionError):
            pass


async def _until(what: str, done, seconds: float) -> None:
    for _ in range(int(seconds / 0.25)):
        if done():
            return
        await asyncio.sleep(0.25)
    raise RuntimeError(f"Gave up waiting for {what}.")


async def session(
    page: str, home: Path, profile: Path, port: int, designer: str, subject: str, kinds: list[str], say=print
) -> list[Turn]:
    """One scenario: open the page afresh, make each request, and read the record afterwards."""
    traces = home / "traces"
    before = set(traces.glob("*.jsonl")) if traces.exists() else set()
    browser = Browser(port, profile)
    try:
        await browser.open(page)

        def mine() -> Path | None:
            new = sorted(set(traces.glob("*.jsonl")) - before) if traces.exists() else []
            return next((path for path in new if any(event.get("e") == "hello" for event in _read(path))), None)

        await _until("the page to reach the agent", lambda: mine() is not None, 60)
        record = mine()
        # Without a canvas that draws, nothing would be measured and every mark would be empty.
        await _until("the canvas to draw the starting state", lambda: any(e.get("e") == "result" for e in _read(record)), 30)
        said: list[str] = []
        for i, kind in enumerate([f"ask for a first design: {subject}", *kinds]):
            words = await next_request(designer, _latest_code(_read(record)), said, kind)
            said.append(words)
            say(f"    {i + 1}. {words}")
            await browser.type(words)
            try:
                await _until("the request to be dealt with", lambda: _settled(_read(record), words), TURN_WAIT_S)
            except RuntimeError:
                say("       (still not settled after two minutes; going on)")
        turns = score(_read(record))
        for turn, kind in zip(turns, ["a first design", *kinds]):
            turn.kind = kind
        return turns
    finally:
        await browser.close()


def _plain_env(**extra: str) -> dict[str, str]:
    # Some dev servers behave differently when they detect an agent's environment.
    keep = {name: os.environ[name] for name in ("HOME", "PATH", "USER", "SHELL", "TMPDIR") if name in os.environ}
    return {**keep, **extra}


async def measure(args: argparse.Namespace) -> None:
    from dotenv import load_dotenv

    load_dotenv(AGENT_DIR / ".env.local")
    taken = [port for port in (args.port, args.port + 1, args.port + 2) if in_use(port)]
    if taken:
        raise SystemExit(f"Port {taken[0]} is in use. Give --port three free ports in a row, away from a running Pablo (3000 and 3210).")
    out = Path(args.out or Path.home() / ".pablo" / "measure" / time.strftime("%Y%m%d-%H%M%S"))
    out.mkdir(parents=True, exist_ok=True)
    web, page = ROOT / "web", f"http://localhost:{args.port}"
    rng = random.Random(args.seed)
    scenarios = [plan(rng, args.turns) for _ in range(args.scenarios)]
    pairs = [(fast, slow) for fast in args.fast.split(",") for slow in args.slow.split(",")]
    print(f"seed {args.seed}; results in {out}")
    for subject, kinds in scenarios:
        print(f"  scenario: {subject}; then " + "; ".join(kind.split(":")[0] for kind in kinds))

    shared = {"PABLO_HOST_PORT": str(args.port + 1), "PABLO_AGENT_NAME": AGENT_NAME}
    subprocess.run(["node", "scripts/build-frame.mjs"], cwd=web, check=True, stdout=subprocess.DEVNULL)
    running: list[subprocess.Popen] = [
        _spawn(["node", "host/server.mjs"], ROOT, _plain_env(PABLO_HOME=str(out / "host"), PABLO_ORIGINS=page, **shared), out / "host.log"),
        _spawn(["pnpm", "exec", "next", "dev", "-p", str(args.port)], web, _plain_env(PABLO_HOME=str(out / "host"), **shared), out / "web.log"),
    ]
    results: dict[str, dict] = {}
    try:
        import aiohttp

        async def up() -> bool:
            try:
                async with aiohttp.ClientSession() as http, http.get(page) as response:
                    return response.status == 200
            except aiohttp.ClientError:
                return False

        for _ in range(240):
            if await up():
                break
            await asyncio.sleep(0.5)
        else:
            raise RuntimeError(f"The page did not come up on {page}. See {out / 'web.log'}.")

        for n, (fast, slow) in enumerate(pairs):
            name = f"{fast} + {slow}"
            print(f"\n{name}")
            home = out / f"pair-{n}"
            log = out / f"pair-{n}-agent.log"
            env = {**os.environ, "PABLO_HOME": str(home), "PABLO_AGENT_NAME": AGENT_NAME, "PABLO_FAST_MODEL": fast, "PABLO_SLOW_MODEL": slow}
            agent = _spawn([sys.executable, "agent.py", "dev"], AGENT_DIR, env, log)
            running.append(agent)
            turns: list[Turn] = []
            try:
                await _until("the agent to start", lambda: "registered worker" in log.read_text(errors="ignore"), 60)
                for i, (subject, kinds) in enumerate(scenarios):
                    print(f"  {subject}")
                    made = await session(page, home, out / f"profile-{n}-{i}", args.port + 2, args.designer, subject, kinds)
                    await mark(args.referee, made)
                    turns += made
            finally:
                _stop(agent)
                running.remove(agent)
            results[name] = {"summary": summarise(turns), "turns": [{**asdict(turn), "grade": grade(turn)} for turn in turns]}
            (out / "results.json").write_text(json.dumps({"seed": args.seed, "referee": args.referee, "designer": args.designer, "pairs": results}, indent=2))
    finally:
        for process in running:
            _stop(process)
    report(results)
    print(f"\nEvery turn, with what was measured and what the referee said: {out / 'results.json'}")


async def remark(out: Path, referee_model: str) -> dict[str, dict]:
    """Mark a finished run again from the records it kept: no new sessions, only the referee.

    Worth doing when what Pablo reports of a change has got better, since a turn is marked
    on that report. The sessions themselves are as they were.
    """
    old = json.loads((out / "results.json").read_text())
    results: dict[str, dict] = {}
    for n, (name, pair) in enumerate(old["pairs"].items()):
        turns: list[Turn] = []
        for path in sorted((out / f"pair-{n}" / "traces").glob("*.jsonl")):
            made = score(_read(path))
            if made:
                await mark(referee_model, made)
                turns += made
        if len(turns) == len(pair["turns"]):
            for turn, was in zip(turns, pair["turns"]):
                turn.kind = was.get("kind", "")
        results[name] = {"summary": summarise(turns), "turns": [{**asdict(turn), "grade": grade(turn)} for turn in turns]}
    (out / "results-remarked.json").write_text(json.dumps({**old, "referee": referee_model, "pairs": results}, indent=2))
    return results


def report(results: dict[str, dict]) -> None:
    order = ("right first time", "put right", "wrong", "not measured", "answered", "nothing done", "failed")
    for name, result in results.items():
        total = result["summary"]
        grades = total["grades"]
        judge = total["judge"]
        print(f"\n{name}: {total['turns']} turns")
        print("  " + ", ".join(f"{grades[key]} {key}" for key in order if grades.get(key)))
        print(f"  first change after {total['first_s_median']} s (median)")
        if total["second_looks"]:
            print("  second looks: " + ", ".join(f"{count} {outcome}" for outcome, count in total["second_looks"].items()))
        if judge["seen"]:
            print(f"  judge: agreed with the referee on {judge['agreed']} of {judge['seen']}, missed {judge['missed']}, false alarms {judge['false_alarms']}")
        print("  model calls for each turn: " + ", ".join(f"{count} {brain}" for brain, count in total["calls_per_turn"].items()))


def main() -> None:
    from .brains import DEFAULT_FAST_MODEL, DEFAULT_SLOW_MODEL

    parser = argparse.ArgumentParser(description="Measure how well models follow a designer, on generated requests.")
    parser.add_argument("--fast", default=DEFAULT_FAST_MODEL, help="fast models to measure, separated by commas")
    parser.add_argument("--slow", default=DEFAULT_SLOW_MODEL, help="slow models to measure, separated by commas")
    parser.add_argument("--scenarios", type=int, default=2, help="how many designs each pair works on")
    parser.add_argument("--turns", type=int, default=6, help="requests for each design, the first one included")
    parser.add_argument("--seed", type=int, default=int(time.time()) % 100000, help="repeats a run's subjects and kinds of request")
    parser.add_argument("--referee", default=DEFAULT_REFEREE, help="the model that marks each turn")
    parser.add_argument("--designer", default=DEFAULT_DESIGNER, help="the model that plays the designer")
    parser.add_argument("--port", type=int, default=3310, help="the page's port; the two after it are used too")
    parser.add_argument("--out", default="", help="where to keep the run (default ~/.pablo/measure/<time>)")
    parser.add_argument("--remark", default="", help="mark a finished run again from its folder, without running anything")
    args = parser.parse_args()
    if args.remark:
        from dotenv import load_dotenv

        load_dotenv(AGENT_DIR / ".env.local")
        report(asyncio.run(remark(Path(args.remark), args.referee)))
        return
    asyncio.run(measure(args))


if __name__ == "__main__":
    main()
