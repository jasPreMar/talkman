"""What the designer is pointing at.

The browser reports the element under the pointer and the element the
designer has selected, each described by where it is written in the source.
This module remembers where the pointer rested, so that words can be matched
with what was pointed at while they were being said, and turns that into the
few lines of context the brains read.

It supplies facts only. Whether "this" means the pointer, or the pointer just
happens to be resting somewhere, is for the model to judge from the words.
"""

from __future__ import annotations

import time
from collections.abc import Callable
from dataclasses import dataclass

MIN_REST_S = 0.25
"""A pointer that crossed an element faster than this was passing through."""
MAX_RESTS = 3
KEEP_S = 30.0
PARKED_S = 3.0
"""A pointer that has been still for this long before the words may just be resting."""


@dataclass(frozen=True)
class Target:
    """An element of the design, by where it is written."""

    id: int
    line: int
    tag: str
    text: str = ""
    src: str = ""
    path: tuple[tuple[int, str, str], ...] = ()
    """Enclosing elements, nearest first: line, tag, and what it shows."""
    nth: int = 0
    of: int = 0
    under: str = ""
    """The words right under the pointer, when the element holds more than those."""
    cls: str = ""
    """Its class names, which are usually written in the source as they appear."""


@dataclass(frozen=True)
class Rest:
    """Somewhere the pointer stayed while the designer was speaking."""

    target: Target
    here: bool
    """The pointer is still on it."""
    parked: bool = False
    """It was already there well before these words began."""
    seconds: float = 0.0
    """How long it has been there."""


@dataclass(frozen=True)
class Pointed:
    """What a set of words may refer to."""

    rests: tuple[Rest, ...] = ()
    selected: Target | None = None

    def __bool__(self) -> bool:
        return bool(self.rests) or self.selected is not None


def _clean(value: object, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


def parse_target(raw: object) -> Target | None:
    """A target from the browser's message, or None if it is not usable."""
    if not isinstance(raw, dict):
        return None
    try:
        line = int(raw["line"])
        tag = _clean(raw["tag"], 24).lower()
        path = tuple(
            (int(step["line"]), _clean(step["tag"], 24).lower(), _clean(step.get("text"), 40))
            for step in (raw.get("path") or [])[:4]
            if isinstance(step, dict)
        )
        target = Target(
            id=int(raw.get("id") or 0),
            line=line,
            tag=tag,
            text=_clean(raw.get("text"), 80),
            src=_clean(raw.get("src"), 200),
            path=path,
            nth=int(raw.get("nth") or 0),
            of=int(raw.get("of") or 0),
            under=_clean(raw.get("under"), 80),
            cls=_clean(raw.get("cls"), 160),
        )
    except (KeyError, TypeError, ValueError):
        return None
    if line < 0 or not tag.replace("-", "").isalnum():
        return None
    return target


class Pointing:
    """Where the pointer has rested lately, and what is selected."""

    def __init__(self, clock: Callable[[], float] = time.monotonic) -> None:
        self.clock = clock
        self.selected: Target | None = None
        # Each rest is [target, arrived, left]. `left` is None while the pointer is still there.
        self._rests: list[list] = []
        self._seq = -1

    def update(self, hover: Target | None, selected: Target | None, seq: int | None = None) -> None:
        if seq is not None:
            if seq <= self._seq:
                return  # an older message that arrived late
            self._seq = seq
        self.selected = selected
        now = self.clock()
        current = self._rests[-1] if self._rests and self._rests[-1][2] is None else None
        if current and hover and current[0].id == hover.id:
            # The same element, described afresh: an edit moved its line or changed its text.
            current[0] = hover
        else:
            if current:
                current[2] = now
            if hover:
                self._rests.append([hover, now, None])
        self._rests = [r for r in self._rests if r[2] is None or now - r[2] < KEEP_S][-12:]

    def during(self, since: float) -> tuple[Rest, ...]:
        """What the pointer rested on between `since` and now, oldest first."""
        now = self.clock()
        out: list[Rest] = []
        for target, arrived, left in self._rests:
            here = left is None
            if not here and (left < since or left - arrived < MIN_REST_S):
                continue
            if out and out[-1].target.id == target.id:
                out.pop()  # left and came straight back
            out.append(Rest(target, here, parked=arrived < since - PARKED_S, seconds=now - arrived))
        return tuple(out[-MAX_RESTS:])

    def pointed(self, since: float | None) -> Pointed:
        """`since` is when the words began, or None when they were typed."""
        rests = self.during(since) if since is not None else ()
        if self.selected is not None:
            # Pointing at the selection adds nothing to it.
            rests = tuple(r for r in rests if r.target.id != self.selected.id)
        return Pointed(rests, self.selected)


def locate(target: Target, code: str) -> int | None:
    """The line of `code` where the target is written now.

    The browser described it against the code it had on screen, which an edit
    may since have shifted. Its source line says where it went.
    """
    lines = code.split("\n")
    want = target.src

    def matches(index: int) -> bool:
        return " ".join(lines[index].split()).startswith(want)

    in_range = 1 <= target.line <= len(lines)
    if in_range and (not want or matches(target.line - 1)):
        return target.line
    if not want:
        return None
    found = [i + 1 for i in range(len(lines)) if matches(i)]
    if found:
        return min(found, key=lambda n: abs(n - target.line))
    # Its line is nowhere to be found: an edit just changed the element itself,
    # and the browser has not described it again yet. It is still where it was.
    if in_range and f"<{target.tag}" in lines[target.line - 1].lower():
        return target.line
    return None


def _by_looks(target: Target) -> str:
    """An element known only by how it appears on the page, for finding in the file by eye."""
    showing = f' showing "{target.text}"' if target.text else ""
    text = f"the <{target.tag}>{showing}"
    if target.cls:
        text += f' with class "{target.cls}"'
    if target.under and target.under != target.text:
        text += f', with the pointer right on the words "{target.under}"'
    steps = [f"<{tag}>" + (f' showing "{shows}"' if shows else "") for _, tag, shows in target.path]
    if steps:
        text += ", inside " + ", inside ".join(steps)
    if target.of > 1:
        text += f". It is number {target.nth} of {target.of} like it"
    return (
        text + ". Its place in <file> is not known: find it by its text and class names. If it is not written"
        " in this file, it comes from another one, and this file cannot change it"
    )


def describe(target: Target, code: str) -> str:
    if target.line == 0:
        return _by_looks(target)
    line = locate(target, code)
    showing = f' showing "{target.text}"' if target.text else ""
    if line is None:
        return f"a <{target.tag}>{showing} that is not in this version of the file"
    text = f"line {line} `{' '.join(code.split(chr(10))[line - 1].split())[:200]}`: the <{target.tag}>{showing}"
    if target.under and target.under != target.text:
        # The element holds more than this. These words are what the pointer is on.
        text += f', with the pointer right on the words "{target.under}"'
    if line == target.line and target.path:
        # What the parent shows only helps tell apart things with no words of their
        # own, or copies of one line. Otherwise it draws attention to the parent.
        wordless = target.of > 1 or target.tag in ("svg", "img") or not target.text
        steps = [
            f"<{tag}>" + (f' showing "{shows}"' if shows and wordless else "") + f" (line {n})"
            for n, tag, shows in target.path
        ]
        text += ", inside " + ", inside ".join(steps)
    if target.of > 1:
        # The one case where the line given is the wrong place to edit.
        text += (
            f". Line {line} is drawn {target.of} times, by a loop or a reused component, and this is number"
            f" {target.nth}. Editing line {line} would change all {target.of}. To change only this one, edit"
            " its own entry in the data the loop reads, or its own use of the component, or add a condition for it"
        )
    return text


def render(pointed: Pointed, code: str) -> list[str]:
    """The <selected> and <pointer> blocks for a prompt."""
    parts: list[str] = []
    if pointed.selected is not None:
        parts.append(f"<selected>{describe(pointed.selected, code)}</selected>")
    if pointed.rests:
        rows = []
        for rest in pointed.rests:
            row = describe(rest.target, code)
            if not rest.here:
                row += ". The pointer rested on it, then moved on."
            elif rest.parked:
                row += f". The pointer is on it now and has not moved for {round(rest.seconds)} seconds."
            else:
                row += ". The pointer is on it now and moved there as these words were said."
            rows.append(row)
        if len(rows) > 1:
            rows = [f"{i}. {row}" for i, row in enumerate(rows, 1)]
        parts.append("<pointer>\n" + "\n".join(rows) + "\n</pointer>")
    return parts

