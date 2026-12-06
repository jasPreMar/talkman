"""Incremental parser that turns streamed model text into operations.

The model answers in a small tag format (see prompts.py). Operations are
emitted the moment their closing tag arrives, so the first edit of a response
can reach the screen while the model is still writing the second.
"""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Edit:
    label: str
    edits: list[tuple[str, str]] = field(default_factory=list)


@dataclass(frozen=True)
class Sub:
    """Replace `find` with `replace` inside one numbered line."""

    line: int
    find: str
    replace: str


@dataclass(frozen=True)
class Lines:
    """Replace numbered lines start..end with `text`. Empty text deletes them."""

    start: int
    end: int
    text: str


@dataclass(frozen=True)
class Insert:
    """Insert `text` after a numbered line. Line 0 is the top."""

    after: int
    text: str


Change = Sub | Lines | Insert


@dataclass(frozen=True)
class Patch:
    """One visible step made of line-addressed changes. The fast brain's format."""

    label: str
    changes: list[Change] = field(default_factory=list)


@dataclass(frozen=True)
class Rewrite:
    label: str
    code: str


@dataclass(frozen=True)
class Show:
    id: str


@dataclass(frozen=True)
class Undo:
    """Take back what one state changed, and keep everything done since."""

    id: str


@dataclass(frozen=True)
class Replay:
    pass


@dataclass(frozen=True)
class Say:
    text: str


@dataclass(frozen=True)
class Escalate:
    brief: str


@dataclass(frozen=True)
class Measure:
    """Ask the page what it drew for the element written on a line of the file: its size, its
    place, and how it is styled."""

    line: int


@dataclass(frozen=True)
class Read:
    """Ask for another file of the project, by its path or by a name in it."""

    file: str


@dataclass(frozen=True)
class Ask:
    """What was asked cannot be done as asked, or it is not clear which of several things is
    meant: why, in a sentence, and up to two things the designer could choose instead."""

    text: str
    options: tuple[str, ...] = ()


MAX_OFFERS = 2
"""How many things are offered at once: one to take with Return, and one other."""


@dataclass(frozen=True)
class Rethink:
    """A change that was already tried did not do what was asked: hand it to a second look."""

    brief: str


@dataclass(frozen=True)
class Done:
    """Said on a second look: the edit just tried does what was asked."""


@dataclass(frozen=True)
class Fine:
    """Said on a second look: what is on screen already does what was asked."""


@dataclass(frozen=True)
class Ok:
    """Said by the judge: what was measured is what was asked."""


@dataclass(frozen=True)
class Elsewhere:
    """The change belongs to a component this file only uses: it is made in that component's file."""

    component: str
    text: str


@dataclass(frozen=True)
class Malformed:
    """A complete operation that could not be read. It is retried, not dropped:
    the designer asked for something and must not be met with silence."""

    label: str
    reason: str


@dataclass(frozen=True)
class Wrote:
    """What came of a `Write`."""

    ok: bool
    """The file holds the new text, and that is a step of the history. False when the page
    could not draw it and put the file back."""
    changed: bool
    """The page drew something differently for it."""
    text: str
    """What the page measured, or why the change was not made."""


@dataclass(frozen=True)
class Write:
    """A whole file of the project, as a coding agent with tools of its own wants it written.

    Such an agent reads and searches the project by itself, so nothing is asked of the page
    for it. What it writes goes through the page like any other change, and `answer` is
    called once with what came of it."""

    path: str
    before: str
    """What the file held when the agent read it. Empty for a file that was not there."""
    code: str
    answer: Callable[[Wrote], None] = field(compare=False)
    label: str = ""


Op = Edit | Patch | Rewrite | Show | Undo | Replay | Say | Ask | Measure | Read | Escalate | Rethink | Done | Fine | Ok | Elsewhere | Write | Malformed

_OPEN = re.compile(
    r"<(edit|rewrite|show|undo|replay|done|fine|ok|measure|read|say|ask|escalate|rethink|elsewhere|sub|lines|insert|step)\b([^>\n]*)>"
)
_CHANGE = re.compile(r"<(sub|lines|insert)\b([^>\n]*)>(.*?)</\1>", re.DOTALL)
_ARROW = re.compile(r" ?==(?:>|&gt;) ?")  # models sometimes escape the arrow
_BLOCK = re.compile(
    r"<{5,9} SEARCH[^\n]*\n(.*?)\n={5,9}[ \t]*\n(.*?)\n?>{5,9} REPLACE", re.DOTALL
)
_EMPTY_SEARCH_BLOCK = re.compile(r"<{5,9} SEARCH[^\n]*\n={5,9}[ \t]*\n", re.DOTALL)
_ATTR = re.compile(r'(\w+)\s*=\s*"([^"]*)"')
_FENCE = re.compile(r"^\s*```[\w-]*\n(.*?)\n?```\s*$", re.DOTALL)


class OpParser:
    def __init__(self) -> None:
        self._buf = ""

    def feed(self, chunk: str) -> list[Op]:
        self._buf += chunk
        out: list[Op] = []
        while True:
            m = _OPEN.search(self._buf)
            if not m:
                # Keep only a tail that could still become an opening tag.
                idx = self._buf.rfind("<")
                self._buf = self._buf[idx:] if idx >= 0 else ""
                break
            name = m.group(1)
            attrs = dict(_ATTR.findall(m.group(2)))
            if name in ("show", "undo", "replay", "done", "fine", "ok", "measure", "read"):
                self._buf = self._buf[m.end() :]
                if name == "measure":
                    if attrs.get("line", "").strip().isdigit():
                        out.append(Measure(int(attrs["line"])))
                elif name == "read":
                    if attrs.get("file", "").strip():
                        out.append(Read(attrs["file"].strip()[:200]))
                elif name == "undo":
                    if attrs.get("id"):
                        out.append(Undo(attrs["id"]))
                elif name == "replay":
                    out.append(Replay())
                elif name == "done":
                    out.append(Done())
                elif name == "fine":
                    out.append(Fine())
                elif name == "ok":
                    out.append(Ok())
                elif attrs.get("id"):
                    out.append(Show(attrs["id"]))
                continue
            if name == "elsewhere" and m.group(2).rstrip().endswith("/"):
                # Closed in one tag: it names the component and says nothing more.
                self._buf = self._buf[m.end() :]
                op = self._build(name, attrs, "")
                if op is not None:
                    out.append(op)
                continue
            close = f"</{name}>"
            end = self._buf.find(close, m.end())
            if end < 0:
                self._buf = self._buf[m.start() :]
                break
            body = self._buf[m.end() : end]
            self._buf = self._buf[end + len(close) :]
            op = self._build(name, attrs, body)
            if op is not None:
                out.append(op)
        return out

    def close(self) -> list[Op]:
        """End of stream. Anything still incomplete is dropped."""
        self._buf = ""
        return []

    @staticmethod
    def _change(name: str, attrs: dict[str, str], body: str) -> Change | str | None:
        """A change, or the reason it cannot be read, or None for one that does nothing."""
        try:
            if name == "sub":
                parts = _ARROW.split(body.strip("\n"), maxsplit=1)
                if len(parts) != 2 or not parts[0]:
                    wrote = " ".join(body.split())[:160]
                    return (
                        'a <sub> needs " ==> " between the text to replace and its replacement.'
                        f" You wrote: `{wrote}`. To replace a whole line or several, or to move lines,"
                        ' use <lines from="N" to="M"> with the new lines inside'
                    )
                return Sub(int(attrs["line"]), parts[0], parts[1])
            text = body[1:] if body.startswith("\n") else body
            text = text[:-1] if text.endswith("\n") else text
            if name == "lines":
                start = int(attrs["from"])
                return Lines(start, int(attrs.get("to", start)), text)
            if name == "insert":
                return Insert(int(attrs["after"]), text) if text else None
        except (KeyError, ValueError):
            return f"a <{name}> needs its line numbers as attributes"
        return None

    @staticmethod
    def _build(name: str, attrs: dict[str, str], body: str) -> Op | None:
        label = attrs.get("label", "").strip()
        if name in ("sub", "lines", "insert"):
            change = OpParser._change(name, attrs, body)
            if isinstance(change, str):
                return Malformed(label, change)
            return Patch(label, [change]) if change else None
        if name == "step":
            changes = [
                OpParser._change(kind, dict(_ATTR.findall(raw)), inner)
                for kind, raw, inner in _CHANGE.findall(body)
            ]
            unreadable = [c for c in changes if isinstance(c, str)]
            if unreadable:
                return Malformed(label, unreadable[0])
            done = [c for c in changes if c is not None and not isinstance(c, str)]
            return Patch(label, done) if done else Malformed(label, "the <step> holds no change")
        if name == "edit":
            if _EMPTY_SEARCH_BLOCK.search(body):
                return None
            pairs = [(s, r) for s, r in _BLOCK.findall(body)]
            return Edit(label, pairs) if pairs else None
        if name == "rewrite":
            fenced = _FENCE.match(body)
            code = fenced.group(1) if fenced else body.strip("\n")
            return Rewrite(label, code + "\n") if code.strip() else None
        if name == "say":
            return Say(body.strip()) if body.strip() else None
        if name == "ask":
            # The lines that start with a dash are what is offered. The rest is why.
            lines = [line.strip() for line in body.splitlines() if line.strip()]
            offers = tuple(line.lstrip("-•* ").strip()[:60] for line in lines if line[0] in "-•*")
            why = " ".join(line for line in lines if line[0] not in "-•*")
            return Ask(why, tuple(offer for offer in offers if offer)[:MAX_OFFERS]) if why else None
        if name == "escalate":
            return Escalate(body.strip()) if body.strip() else None
        if name == "rethink":
            return Rethink(body.strip()) if body.strip() else None
        if name == "elsewhere":
            component = attrs.get("component", "").strip()
            text = body.strip() or (f"That belongs to {component}, which has its own file." if component else "")
            if component:
                return Elsewhere(component, text)
            # With no component named there is nothing to open: it is only something said.
            return Say(text) if text else None
        return None
