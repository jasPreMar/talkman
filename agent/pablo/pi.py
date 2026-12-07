"""A coding agent in the fast brain's place: pi (https://github.com/earendil-works/pi, MIT).

Pablo's own fast brain is asked once and answers with edits to the one file it
was shown. pi is a short agent loop: it is given the same words and the same
file, and it has tools to read and search the rest of the project, so a change
that belongs in a component, a stylesheet or a content file is made there
without the designer saying where. After each change it is told what the page
drew. A change that shows ends the run: for a small ask that is one model
request, as before. One that drew nothing, or broke the page, it goes on from.

pi never writes a file itself. What it wants written comes here, and leaves as
a `Write` for the director: the page writes it, it is a step of the history,
and undo works on it like on any other change.

It is chosen as a model: `pi:<model>` in the fast brain's place. Everything
else (the slower model, the judge, a design made from nothing, which has no
project to read) stays with the brain Pablo has.

pi is a Node library, so it runs in a process of its own (pi/runner.mjs),
started when first needed. The same models are asked, at the same service.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from pathlib import Path

from livekit.agents.inference._utils import create_access_token, get_default_inference_url

from .director import BrainContext
from .models import split
from .ops import Op, OpParser, Replay, Say, Show, Undo, Write, Wrote
from .pointing import import_source, owned_from
from .pointing import render as render_pointed
from .prompts import turns_text
from .seen import screen as render_screen
from .trace import Trace
from .turns import caveats

log = logging.getLogger("pablo.pi")

LOCAL_PREFIX = "local:"
DEFAULT_LOCAL_URL = "http://localhost:1234/v1"
RUNNER = Path(__file__).resolve().parent.parent / "pi" / "runner.mjs"
MAX_CALLS = 12
"""Model requests one ask may take before it is given up. Most take one or two."""
START_WAIT_S = 20.0
KEY_TTL_S = 600
MAX_SAID = 240
MAX_OTHERS = 3
MAX_OTHER_CHARS = 40_000
"""The files handed over with a question besides the screen's own: how many, and how much text in all."""
ENDINGS = ("", ".tsx", ".ts", ".jsx", ".js", ".vue", ".svelte", ".astro", ".mdx", ".css")
NOTHING = "I didn't change anything for that."
NOT_SHOWN = "I couldn't get that to show on screen."
ON_PURPOSE = (
    "Those words were sent on purpose, and the designer is waiting. If they ask for a change, make it now"
    " with the edit tool. If they ask a question, answer it in one short sentence of plain words. If they ask for"
    " nothing (praise, thanks, a passing remark), reply with the single word: wait."
)
"""Sent on when words that were sent on purpose were answered with nothing."""
NO_TAG = (
    "That reply does nothing: nobody else will make the change. Find the file it belongs in, read it, and make"
    " the change there with the edit tool. If it cannot be done, say why in one short sentence of plain words."
)
"""Sent on when the answer was markup that is neither a change nor a move in the history."""

SYSTEM = """You change the source of a running web app for a designer who is watching the screen and thinking out loud. They speak or type, and you make the change while they watch.

What you are given:
- <new>: what the designer just said or typed. Do what it asks, and nothing more.
- <turns>: the conversation so far, oldest first, with what each change did on screen. It is context only: never act on it again.
- <states>: the history of the design, one line per state.
- <pointer> and <selected>: what the designer was pointing at, or has selected. "This", "that" and "it" mean that one thing, not everything like it.
- <screen>: what the page has drawn, measured: the size of the view and each element in view, in the order drawn, with its tag and words, its size, and where it sits in pixels from the top left of the page. This, and not the code, is what the designer is looking at. When they talk about space, size, alignment or what lines up with what, work the numbers out from here before you change anything.
- <file>: the file that draws the screen, as it is now. Do not read it again.
- <other>: other files of the project as they are now, given because the change is likely to belong in one of them. Do not read them again.

How to work:
- When <new> is not an instruction about the design yet (a half sentence, thinking aloud, talk to someone else), reply with the single word: wait. With <sent/>, the words were sent on purpose and are the whole message: make the change, or when they ask a question, answer it in one short sentence. Reply wait to them only when they ask for nothing at all: praise, thanks, a passing remark. Never explain why there is nothing to do.
- Parts of the screen are written in other files that <file> imports: components, styles, content. When the change belongs in one of those, change it there: straight away when it is given in <other>, and when it is not, find it and read it first. A change to one thing itself belongs where that thing is written. A change to how things are arranged belongs to the file that puts them next to each other.
- Make the change with the edit tool, in as few steps as you can: when it takes several edits, or edits to several files, make them all in the same reply. Do not explain, plan or ask first. Change only what was asked, and leave everything else exactly as it is.
- After an edit you are told what the page drew. If nothing changed on screen, the page broke, or an edit could not be made, look again and put it right.
- When everything <new> asked for has been made, stop: reply with nothing more. What the page drew is told to you so you know the edit arrived, not as something to improve on.
- Going back is not an edit. When the designer wants the change on screen gone, reply with only `<undo id="last"/>`. When they want the design as it was at an earlier state, reply with only `<show id="s12"/>`. Never retype by hand what these can take back. Only an earlier change that is to go while later ones stay is taken out by hand, with the edit tool.
- Every change you make is drawn on the designer's screen at once, and nothing is ever under way but what you do in this reply. So when they ask what you did, whether something was done, or whether you are working on it, answer from <turns> alone: what was changed and what the page measured, or that nothing was. Never say a change was made, or is being made, that <turns> does not show.
- When they say a change did not work, or that they cannot see it, do not explain or argue. Look at <screen> and the code, find what is wrong, and fix it now.
- If it cannot be done, say why in one short sentence.
- Anything you reply is read out to the designer: plain words only, and no tags but the two above."""


def _inside(file: Path, home: Path) -> str:
    """A file's path from the project's folder, or "" when it is not a file in it."""
    try:
        return file.resolve().relative_to(home).as_posix() if file.is_file() else ""
    except (ValueError, OSError):
        return ""


def _imported(source: str, project: str, home: Path) -> str:
    """The project's file an import names, by its path from the project's folder. "" for a package."""
    here = home / project
    if source.startswith("."):
        bases = [here.parent / source]
    elif source[:2] in ("@/", "~/"):
        # The project's own short name for its source folder, by the common convention.
        package = next((d for d in here.parents if (d == home or home in d.parents) and (d / "package.json").is_file()), home)
        bases = [package / source[2:], package / "src" / source[2:]]
    else:
        return ""
    for base in bases:
        for ending in ENDINGS:
            found = _inside(Path(f"{base}{ending}"), home) or (ending and _inside(base / f"index{ending}", home))
            if found:
                return found
    return ""


def also(ctx: BrainContext, root: str) -> list[tuple[str, str]]:
    """The other files of the project a change is most likely to be made in, with their text
    as it is now: those that draw what the designer points at, then those this conversation
    has changed, latest first. Handed over with the question, they need not be asked for,
    which is a whole request to the model saved on most changes."""
    if not root:
        return []
    home = Path(root).resolve()
    wanted: list[str] = []
    pointed = ctx.pointed
    targets = ([pointed.selected] if pointed.selected else []) + [rest.target for rest in reversed(pointed.rests)]
    for target in targets:
        mine = owned_from(target.by, ctx.code, ctx.project)
        for name, file in target.by[: mine if mine is not None else MAX_OTHERS]:
            given = _inside(Path(file) if Path(file).is_absolute() else home / file, home) if file else ""
            wanted.append(given or (_imported(import_source(name, ctx.code), ctx.project, home) if name else ""))
    for turn in reversed(ctx.turns):
        wanted += [deed.path for deed in reversed(turn.deeds) if deed.kind == "changed" and deed.path]
    found: list[tuple[str, str]] = []
    room = MAX_OTHER_CHARS
    seen = {ctx.project, ""}
    for path in wanted:
        path = _inside(home / path, home)
        if path in seen:
            continue
        seen.add(path)
        try:
            text = (home / path).read_text()
        except (OSError, UnicodeDecodeError):
            continue
        if len(text) > room:
            continue
        room -= len(text)
        found.append((path, text))
        if len(found) == MAX_OTHERS:
            break
    return found


def render(ctx: BrainContext, root: str = "") -> str:
    """The question for pi: the same parts Pablo's own fast brain is given, with the files last."""
    marks = caveats(ctx.turns)
    states = "\n".join(
        f"{s.id}: {s.label}{f'  ({marks[s.id]})' if s.id in marks else ''}{'  (on screen)' if s.id == ctx.head_id else ''}"
        for s in ctx.states
    )
    parts = []
    turns = turns_text(ctx)
    if turns:
        parts.append(f"<turns>\n{turns}\n</turns>")
    if states:
        parts.append(f"<states>\n{states}\n</states>")
    if ctx.sentence and ctx.sentence != ctx.new:
        parts.append(f"<sentence>{ctx.sentence}</sentence>")
    parts.append(f"<new>{ctx.new}</new>")
    if ctx.sent:
        parts.append("<sent/>")
    parts += render_pointed(ctx.pointed, ctx.code, ctx.project, reach=True)
    if ctx.screen is not None:
        parts.append(render_screen(ctx.screen))
    parts += [f'<other path="{path}">\n{text.rstrip()}\n</other>' for path, text in also(ctx, root)]
    parts.append(f'<file path="{ctx.project}">\n{ctx.code.rstrip()}\n</file>')
    return "\n".join(parts)


def _doing(tool: str, args: dict) -> str:
    """What a tool call is, for the designer: a few words, and no more of the code than a name."""
    name = Path(str(args.get("path") or "")).name
    if tool == "read":
        return f"Reading {name}" if name else "Reading"
    if tool in ("grep", "find"):
        what = str(args.get("pattern") or "").strip()
        return f"Looking for {what[:40]}" if what else "Looking through the project"
    if tool in ("edit", "write"):
        return f"Changing {name}" if name else "Changing"
    return "Working"


class Runner:
    """The Node process that runs pi. Started when first needed, and again if it has gone."""

    def __init__(self, script: Path = RUNNER) -> None:
        self.script = script
        self._proc: asyncio.subprocess.Process | None = None
        self._reader: asyncio.Task | None = None
        self._ready: asyncio.Future | None = None
        self._asks: dict[int, asyncio.Queue] = {}
        self._starting = asyncio.Lock()

    def missing(self) -> str:
        """Why pi cannot run here. Empty when it can."""
        if not shutil.which("node"):
            return "pi needs Node, which was not found"
        if not (self.script.parent / "node_modules").is_dir():
            return f"pi is not installed: run `pnpm install --ignore-workspace` in {self.script.parent}"
        return ""

    async def start(self) -> None:
        async with self._starting:
            if self._proc and self._proc.returncode is None:
                return
            self._proc = await asyncio.create_subprocess_exec(
                "node",
                str(self.script),
                stdin=asyncio.subprocess.PIPE,
                stdout=asyncio.subprocess.PIPE,
                cwd=str(self.script.parent),
                # A line holds a whole file, twice over.
                limit=32 * 1024 * 1024,
            )
            self._ready = asyncio.get_running_loop().create_future()
            self._reader = asyncio.create_task(self._read(self._proc, self._ready), name="pablo-pi-runner")
            await asyncio.wait_for(asyncio.shield(self._ready), START_WAIT_S)
            log.info("pi is running (pid %s)", self._proc.pid)

    async def _read(self, proc: asyncio.subprocess.Process, ready: asyncio.Future) -> None:
        assert proc.stdout
        try:
            async for line in proc.stdout:
                try:
                    msg = json.loads(line)
                except ValueError:
                    continue  # something a library printed
                if not isinstance(msg, dict):
                    continue
                if msg.get("t") == "ready":
                    if not ready.done():
                        ready.set_result(True)
                    continue
                inbox = self._asks.get(msg.get("n"))
                if inbox:
                    inbox.put_nowait(msg)
        finally:
            if not ready.done():
                ready.set_exception(RuntimeError("pi did not start"))
            # Whoever was waiting on it is told, so that no ask hangs.
            for inbox in self._asks.values():
                inbox.put_nowait({"t": "gone"})

    def open(self, n: int) -> asyncio.Queue:
        inbox: asyncio.Queue = asyncio.Queue()
        self._asks[n] = inbox
        return inbox

    def close(self, n: int) -> None:
        self._asks.pop(n, None)

    def send(self, msg: dict) -> None:
        if self._proc and self._proc.stdin and self._proc.returncode is None:
            self._proc.stdin.write((json.dumps(msg) + "\n").encode())

    async def aclose(self) -> None:
        proc, self._proc = self._proc, None
        if proc and proc.returncode is None:
            proc.terminate()
            try:
                await asyncio.wait_for(proc.wait(), 3)
            except TimeoutError:
                proc.kill()
        if self._reader:
            self._reader.cancel()


def connect(model: str) -> tuple[str, str, str]:
    """Where `model` is asked, the key for it, and its id there. The same service Pablo's
    own brain asks: LiveKit Inference, or for `local:<name>` a server on this machine."""
    if model.startswith(LOCAL_PREFIX):
        return os.getenv("PABLO_LOCAL_URL", DEFAULT_LOCAL_URL), os.getenv("PABLO_LOCAL_KEY", "local"), model[len(LOCAL_PREFIX) :]
    # A pass that lasts ten minutes, as the SDK makes for its own requests. It is made anew for every ask.
    key = create_access_token(os.getenv("LIVEKIT_INFERENCE_API_KEY") or os.getenv("LIVEKIT_API_KEY"), os.getenv("LIVEKIT_INFERENCE_API_SECRET") or os.getenv("LIVEKIT_API_SECRET"), KEY_TTL_S)
    return get_default_inference_url(), key, model


class PiBrain:
    """The brain Pablo has, with pi doing the fast brain's work on a project while `on`.

    Everything it does not do itself is the inner brain's: the slower model, the judge,
    which model is in use, what a request costs.
    """

    def __init__(
        self,
        inner,
        *,
        on: bool = False,
        runner: Runner | None = None,
        trace: Trace | None = None,
        connect: Callable[[str], tuple[str, str, str]] = connect,
    ) -> None:
        self.inner = inner
        self.on = on
        self.root = ""
        """The project's folder on this machine, which pi reads and searches. Empty until the page says."""
        self.doing: Callable[[str], Awaitable[None]] | None = None
        """Called with what pi is doing, for the designer to see while nothing has changed yet."""
        self.runner = runner or Runner()
        self.trace = trace or getattr(inner, "trace", None) or Trace(None)
        self._connect = connect
        self._n = 0
        self._told = ""

    def __getattr__(self, name: str):
        return getattr(self.inner, name)

    @property
    def own_loop(self) -> bool:
        """pi is told what each change drew and goes on from there by itself, so its turns
        are not gone over by another model as well."""
        return self.on and bool(self.root) and not self.runner.missing()

    async def ready(self) -> None:
        """Start pi ahead of the first words, where it will be used, so that they do not wait for it."""
        if not self.own_loop:
            return
        try:
            await self.runner.start()
        except Exception:  # noqa: BLE001 - it is started again when first asked, and the failure told then
            log.warning("pi could not be started ahead of time", exc_info=True)

    def use(self, brain: str, model: str, reasoning: str | None = "keep") -> bool:
        if brain == "fast":
            was = self.on
            self.on, model = split(model)
            if self.on != was:
                log.info("the fast brain's work on a project is now done by %s", "pi" if self.on else "Pablo's own brain")
            return self.inner.use(brain, model, reasoning) or self.on != was
        return self.inner.use(brain, model, reasoning)

    def fast(self, ctx: BrainContext) -> AsyncIterator[Op]:
        if self.on and ctx.project and not self.root and self._told != "no folder":
            self._told = "no folder"
            log.warning("pi is chosen, and the page has not said where the project is. Pablo's own fast brain is used instead.")
        if not (self.on and self.root and ctx.project):
            return self.inner.fast(ctx)
        missing = self.runner.missing()
        if missing:
            if missing != self._told:
                self._told = missing
                log.warning("%s. Pablo's own fast brain is used instead.", missing)
            return self.inner.fast(ctx)
        return self._run(ctx)

    async def _run(self, ctx: BrainContext) -> AsyncIterator[Op]:
        self._n += 1
        n = self._n
        model = self.inner.fast_model
        url, key, id = self._connect(model)
        prompt = render(ctx, self.root)
        asked = self.trace.event(
            "ask",
            brain="pi",
            model=model,
            head=ctx.head_id,
            new=ctx.new,
            sentence=ctx.sentence,
            turns=turns_text(ctx),
            file=self.trace.file(ctx.code),
            system=self.trace.file(SYSTEM),
            path=ctx.project,
            root=self.root,
            others=[path for path, _ in also(ctx, self.root)],
            **({"pointed": "\n".join(render_pointed(ctx.pointed, ctx.code, ctx.project, reach=True))} if ctx.pointed else {}),
        )
        started = time.monotonic()
        first: float | None = None
        steps: list[str] = []
        end, error, done = "stopped", "", None
        sent_on = False
        budget = getattr(self.inner, "budget", None)
        spent = budget.spend(len(SYSTEM) + len(prompt)) if budget else None
        inbox = self.runner.open(n)
        try:
            await self.runner.start()
            effort = getattr(self.inner, "_reasoning", {}).get("fast")
            self.runner.send(
                {"t": "ask", "n": n, "root": self.root, "system": SYSTEM, "prompt": prompt, "model": id, "url": url, "key": key, "max": MAX_CALLS, "effort": effort}
            )
            while True:
                msg = await inbox.get()
                kind = msg.get("t")
                if kind == "doing":
                    tool, args = str(msg.get("tool") or ""), msg.get("args") if isinstance(msg.get("args"), dict) else {}
                    steps.append(f"{tool} {json.dumps(args)[:160]}")
                    if self.doing and tool not in ("edit", "write"):
                        await self.doing(_doing(tool, args))
                elif kind == "write":
                    answer: list[Wrote] = []
                    if first is None:
                        first = time.monotonic() - started
                    yield Write(str(msg.get("path") or ""), str(msg.get("before") or ""), str(msg.get("code") or ""), answer.append)
                    # The director has put it to the page and heard back, or this would not have gone on.
                    wrote = answer[0] if answer else Wrote(False, False, "The change was not made.")
                    steps.append(f"  wrote {msg.get('path')}: {'changed' if wrote.changed else 'no change' if wrote.ok else 'failed'} {wrote.text[:160]}")
                    self.runner.send({"t": "wrote", "n": n, "w": msg.get("w"), "ok": wrote.ok, "changed": wrote.changed, "text": wrote.text})
                elif kind == "failed":
                    steps.append(f"  {msg.get('tool')} failed: {str(msg.get('text') or '')[:160]}")
                elif kind == "call":
                    # Each request is one the service counts. The first was charged when it left.
                    if budget:
                        taken, given = int(msg.get("input") or 0), int(msg.get("output") or 0)
                        budget.settle(spent or budget.spend(0), prompt_tokens=taken, total_tokens=taken + given)
                    spent = None
                elif kind == "idle":
                    # It stopped with no change on screen. Once, it is sent on: the same run, with more to go by.
                    more = "" if sent_on else self._more(str(msg.get("said") or ""), bool(msg.get("edits")), ctx.sent)
                    if more:
                        sent_on = True
                        steps.append(f"  sent on after {str(msg.get('said') or '')[:80]!r}")
                    self.runner.send({"t": "more", "n": n, "prompt": more})
                elif kind == "done":
                    done = msg
                    break
                elif kind == "gone":
                    raise RuntimeError("pi stopped running")
            end = "done"
            if done.get("error") and not done.get("landed"):
                raise RuntimeError(str(done["error"]))
            if not done.get("landed"):
                for op in self._said(str(done.get("said") or ""), bool(done.get("edits") or done.get("gaveUp")), ctx.sent):
                    yield op
        except (GeneratorExit, asyncio.CancelledError):
            end = "stopped"  # newer words came, or another answer got there first
            raise
        except Exception as err:
            end, error = "error", str(err)
            raise
        finally:
            self.runner.close(n)
            if done is None:
                self.runner.send({"t": "stop", "n": n})
            if budget and spent:
                budget.settle(spent)
            self.trace.event(
                "reply",
                ask=asked,
                end=end,
                took=round(time.monotonic() - started, 2),
                first=None if first is None else round(first, 2),
                calls=(done or {}).get("calls"),
                edits=(done or {}).get("edits"),
                landed=(done or {}).get("landed"),
                steps=steps,
                text=str((done or {}).get("said") or ""),
                **({"error": error} if error else {}),
            )
            log.info(
                "pi by %s: %s after %.2fs, %s requests, first change after %s",
                model,
                end,
                time.monotonic() - started,
                (done or {}).get("calls", "?"),
                f"{first:.2f}s" if first is not None else "n/a",
            )

    @staticmethod
    def _reply(text: str) -> tuple[str, list[Op]]:
        """What kind of thing pi's last words are: "moves" in the history (with them), "words"
        for the designer, "markup" that is neither, or "nothing"."""
        text = text.strip()
        parser = OpParser()
        ops = [op for op in [*parser.feed(text), *parser.close()] if isinstance(op, (Show, Undo, Replay, Say))]
        if ops:
            return "moves", ops
        if text.lower().strip(".`<>/ ") in ("wait", ""):
            return "nothing", []
        if text.startswith("<"):
            return "markup", []
        return "words", [Say(text if len(text) <= MAX_SAID else text[: MAX_SAID - 1].rstrip() + "…")]

    @classmethod
    def _more(cls, text: str, tried: bool, sent: bool) -> str:
        """What to send a run on with when it stopped with no change on screen, or "" to let it end."""
        kind, _ = cls._reply(text)
        if kind == "markup":
            return NO_TAG
        if kind == "nothing" and sent and not tried:
            return ON_PURPOSE
        return ""

    @classmethod
    def _said(cls, text: str, tried: bool, sent: bool = False) -> list[Op]:
        """What pi's last words come to when no change of its own is on screen: a move in the
        history, something to tell the designer, or nothing. Markup is never read out. Nor is
        anything when it twice took words sent on purpose as asking for nothing: the designer
        is shown that nothing was changed, by the director, and is not talked to about it."""
        kind, ops = cls._reply(text)
        if kind in ("moves", "words"):
            return ops
        if tried:
            return [Say(NOT_SHOWN)]
        return [Say(NOTHING)] if sent and kind == "markup" else []
