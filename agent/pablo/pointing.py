"""What the designer is pointing at.

The browser reports the element under the pointer and the element the
designer has selected, each described by where it is written in the source.
This module remembers where the pointer rested, so that words can be matched
with what was pointed at while they were being said, and turns that into the
few lines of context the brains read.

It supplies facts only. The page decides when the pointer counts: it reports
an element only while the pointer is showing over the design, and nothing once
the pointer has been hidden for not moving or is over Pablo's own controls.
Whether the words are about what was pointed at is for the model to judge.
"""

from __future__ import annotations

import math
import re
import time
from collections.abc import Callable
from dataclasses import dataclass

MIN_REST_S = 0.25
"""A pointer that crossed an element faster than this was passing through."""
MAX_RESTS = 3
KEEP_S = 30.0
MAX_BY = 5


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
    by: tuple[tuple[str, str], ...] = ()
    """The components that draw it, nearest first, each as a name and a file (either may be
    empty). Known on a project's page when the framework's development build says."""
    key: str = ""
    """Where it sits in the page's tree, as the page's reading names elements (see `seen.py`)."""
    box: tuple[float, float, float, float] | None = None
    """Left, top, width and height in CSS pixels, when the page gave them."""


@dataclass(frozen=True)
class Rest:
    """Somewhere the pointer was while the designer was saying or typing something."""

    target: Target
    here: bool
    """The pointer was still on it when the words ended."""
    typed: bool = False
    """It came with typed words: what the pointer was on when they were sent."""


@dataclass(frozen=True)
class Pointed:
    """What a set of words may refer to."""

    rests: tuple[Rest, ...] = ()
    selected: Target | None = None
    on: str = ""
    """The state that was on screen then. Where a target is in the page holds for that page only."""

    def __bool__(self) -> bool:
        return bool(self.rests) or self.selected is not None


def _clean(value: object, limit: int) -> str:
    return " ".join(str(value or "").split())[:limit]


_NAME = re.compile(r"[A-Za-z_$][\w$.]{0,59}")


def _parse_by(raw: object) -> tuple[tuple[str, str], ...]:
    out: list[tuple[str, str]] = []
    for step in raw if isinstance(raw, list) else []:
        if not isinstance(step, dict):
            continue
        name = _clean(step.get("name"), 60)
        owner = (name if _NAME.fullmatch(name) else "", _clean(step.get("file"), 300))
        if any(owner) and owner not in out:
            out.append(owner)
    return tuple(out[:MAX_BY])


def _box(raw: object) -> tuple[float, float, float, float] | None:
    if not isinstance(raw, (list, tuple)) or len(raw) != 4:
        return None
    if not all(isinstance(value, (int, float)) and not isinstance(value, bool) for value in raw):
        return None
    return (float(raw[0]), float(raw[1]), float(raw[2]), float(raw[3]))


def _size(box: tuple[float, float, float, float]) -> str:
    left, top, width, height = (f"{value:.1f}".rstrip("0").rstrip(".") for value in box)
    return f"{width}x{height} at {left},{top}"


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
            by=_parse_by(raw.get("by")),
            key=_clean(raw.get("key"), 120) if isinstance(raw.get("key"), str) else "",
            box=_box(raw.get("box")),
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

    def during(self, since: float, until: float | None = None) -> tuple[Rest, ...]:
        """What the pointer was on between `since` and `until`, oldest first.

        `until` is when the last of the words was heard. The model may be asked
        some time after that, and where the pointer has gone since is not what
        the words were about. Left out, it is now.
        """
        if until is None:
            until = self.clock()
        out: list[Rest] = []
        for target, arrived, left in self._rests:
            if arrived > until:
                continue  # it got there after the words
            here = left is None or left > until
            if not here and (left < since or left - arrived < MIN_REST_S):
                continue
            if out and out[-1].target.id == target.id:
                out.pop()  # left and came straight back
            out.append(Rest(target, here))
        return tuple(out[-MAX_RESTS:])

    def pointed(self, since: float | None, until: float | None = None, typed: tuple[Target, ...] = ()) -> Pointed:
        """What words may refer to.

        `since` and `until` are when spoken words began and ended; `since` is
        None when nothing was spoken. `typed` is what the page sent along with
        typed words: the element the pointer was on when they were sent.
        """
        rests = self.during(since, until) if since is not None else ()
        rests += tuple(Rest(target, here=True, typed=True) for target in typed)
        if self.selected is not None:
            # Pointing at the selection adds nothing to it.
            rests = tuple(r for r in rests if r.target.id != self.selected.id)
        return Pointed(rests[-MAX_RESTS:], self.selected)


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


_DEFINED = (
    re.compile(r"^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s+([A-Z]\w*)", re.MULTILINE),
    re.compile(r"^\s*(?:export\s+)?(?:const|let|var)\s+([A-Z]\w*)\s*[=:]", re.MULTILINE),
    re.compile(r"^\s*(?:export\s+)?(?:default\s+)?class\s+([A-Z]\w*)", re.MULTILINE),
)
_IMPORT = re.compile(r"""import\s+(?:type\s+)?([^;'"]*?)\s+from\s*['"]([^'"]+)['"]""")
_LAZY = r"""\b(?:const|let|var)\s+%s\s*=[^;\n]*?\bimport\(\s*['"]([^'"]+)['"]"""


def defined_in(code: str) -> set[str]:
    """The components a file defines itself, by the names they are written with."""
    return {name for pattern in _DEFINED for name in pattern.findall(code)}


def import_source(name: str, code: str) -> str:
    """Where a file imports `name` from, as it is written there. Empty when it does not import it."""
    for names, source in _IMPORT.findall(code):
        for part in re.split(r"[{},]", names):
            words = part.split()
            # `Button`, `Button as Local`, `* as Local`: the last word is the name used here.
            if words and words[-1] == name:
                return source
    lazy = re.search(_LAZY % re.escape(name), code)
    return lazy.group(1) if lazy else ""


def owned_from(owners: tuple[tuple[str, str], ...], code: str, project: str = "") -> int | None:
    """Which of the components that draw an element is the first one this file defines.

    Those before it are components the file only uses. None when the file defines
    none of them, as far as the page could tell.
    """
    defined = defined_in(code)
    return next(
        (i for i, (name, file) in enumerate(owners) if (name and name in defined) or _same_file(file, project)),
        None,
    )


def _same_file(file: str, project: str) -> bool:
    file, project = file.replace("\\", "/"), project.replace("\\", "/")
    return bool(file and project) and (file == project or file.endswith("/" + project) or project.endswith("/" + file))


def _owner_name(owner: tuple[str, str]) -> str:
    name, file = owner
    return name or file.replace("\\", "/").rsplit("/", 1)[-1].rsplit(".", 1)[0]


def _has_token(line: str, token: str) -> bool:
    return re.search(rf"(?<![\w-]){re.escape(token)}(?![\w-])", line) is not None


def find_line(target: Target, code: str, component: str = "") -> int | None:
    """The line of `code` an element known only by its looks is written on.

    Class names and text are usually written in the source as they appear on the
    page, so the line that holds them is the element. A line is only given when
    one line plainly fits better than every other: a wrong line is worse than none.
    """
    tokens = [t for t in dict.fromkeys(target.cls.split()) if len(t) > 1]
    words = [w for w in dict.fromkeys((target.under, target.text)) if len(w) > 2]
    tags = [f"<{target.tag}"] + ([f"<{component}"] if component else [])
    best: tuple[int, int] | None = None
    tied = False
    for number, line in enumerate(code.split("\n"), 1):
        if "<" not in line and "class" not in line.lower():
            continue
        classes = sum(_has_token(line, token) for token in tokens)
        text = any(word in line for word in words)
        tag = any(re.search(re.escape(t) + r"(?![\w-])", line) for t in tags)
        enough = max(2, math.ceil(0.6 * len(tokens)))
        fits = (tokens and classes >= min(len(tokens), enough) and (len(tokens) > 1 or tag or text)) or (
            text and (classes > 0 or tag)
        )
        if not fits:
            continue
        score = classes * 2 + (3 if text else 0) + (1 if tag else 0)
        if best is None or score > best[0]:
            best, tied = (score, number), False
        elif score == best[0]:
            tied = True
    return best[1] if best and not tied else None


def _use_line(target: Target, code: str, component: str) -> int | None:
    """The line where a file uses a component, when it is plain which use is meant."""
    uses = [n for n, line in enumerate(code.split("\n"), 1) if re.search(rf"<{re.escape(component)}(?![\w-])", line)]
    if len(uses) > 1:
        words = [w for w in (target.under, target.text) if len(w) > 2]
        uses = [n for n in uses if any(word in code.split("\n")[n - 1] for word in words)]
    return uses[0] if len(uses) == 1 else None


def _looks(target: Target) -> str:
    showing = f' showing "{target.text}"' if target.text else ""
    text = f"the <{target.tag}>{showing}"
    if target.cls:
        text += f' with class "{target.cls}"'
    if target.box:
        # As drawn. The sizes of what is around it are in <screen>.
        text += f", {_size(target.box)}"
    if target.under and target.under != target.text:
        text += f', with the pointer right on the words "{target.under}"'
    steps = [f"<{tag}>" + (f' showing "{shows}"' if shows else "") for _, tag, shows in target.path]
    if steps:
        text += ", inside " + ", inside ".join(steps)
    if target.of > 1:
        text += f". It is number {target.nth} of {target.of} like it"
    return text


def _source(code: str, line: int) -> str:
    return " ".join(code.split("\n")[line - 1].split())[:200]


def _uses(owners: tuple[tuple[str, str], ...]) -> str:
    """`A`, which `B` uses, which `C` uses: each component is written into the next."""
    names = [f"`{_owner_name(owner)}`" for owner in owners]
    return ", which ".join([names[0]] + [f"{name} uses" for name in names[1:]]) if names else ""


def _by_looks(target: Target, code: str, project: str = "", reach: bool = False) -> str:
    """An element of a page Pablo did not build, known by how it appears and, when the
    framework says, by which components write it: the one the element is written in,
    then the one that uses that, and so on outward.

    A brain that is given this one file names the component a change belongs to, and
    Pablo takes the words there. One that opens the project's files itself (`reach`)
    is told to make the change there."""
    owners = target.by
    mine = owned_from(owners, code, project)
    # The component this file itself uses, which the element is written in or reached through.
    used = _owner_name(owners[mine - 1]) if mine else ""
    line = find_line(target, code, used) or (_use_line(target, code, used) if used else None)
    looks = _looks(target)
    # Who uses this file's own component: a change to where it sits among other things belongs there.
    outer = owners[mine + 1 : mine + 3] if mine is not None else ()
    user = _owner_name(owners[mine]) if mine is not None else ""
    used_by = f". `{user}` is used by {_uses(outer)}" if outer else ""
    if mine:
        # A component this file uses draws it. The file writes the use, not the element.
        inner = [f"`{_owner_name(owner)}`" for owner in owners[:mine]]
        where = f" at line {line} `{_source(code, line)}`" if line else ""
        files = [file for _, file in owners[:mine] if file]
        if len(inner) == 1:
            known = f", `{files[0]}`" if reach and files else ""
            theirs = f"What {inner[0]} itself is made of is written in another file{known}: when the change belongs there"
            there = "make it in that file"
        else:
            theirs = f"What {' and '.join(inner)} themselves are made of is written in other files: when the change belongs to one of them"
            there = "make it in that one's own file"
        if not reach:
            there = f'reply `<elsewhere component="{used}">` with that one\'s name, and do not edit'
        return (
            f"{looks}. It is written in the component {_uses(owners[:mine])}, which `{user}` in this file uses{where}."
            f" What this file gives `{used}` there (its props, its classes, what goes inside it, where it sits"
            f" among what is around it) is changed here. {theirs}, {there}{used_by}"
        )
    if line is not None:
        inside = f", in `{user}`" if mine == 0 else ""
        text = (
            f"line {line} `{_source(code, line)}`: {looks}. It is written in this file{inside}:"
            f" line {line} was found by its text and class names"
        )
        if target.of > 1:
            text += f". If a loop or a reused component draws all {target.of} from that line, change only this one's own entry"
        return text + used_by
    if mine == 0:
        return (
            f"{looks}. It is written in this file, in `{user}`, but on which line is not known:"
            f" find it by its text and class names{used_by}"
        )
    if owners:
        nearest = _owner_name(owners[0])
        theirs = (
            f"{looks}. It does not seem to be part of what this file draws: the page says it is written in the"
            f" component {_uses(owners[:4])}. Unless you find it in <file> by its text and class names,"
        )
        if reach:
            return f"{theirs} the change belongs to whichever of those draws what is to change: make it in that one's own file"
        return (
            f"{theirs} this file"
            " cannot change it: reply with <elsewhere> naming whichever of those the change belongs to, as in"
            f' `<elsewhere component="{nearest}">`, and do not edit'
        )
    known = looks + ". Its place in <file> is not known: find it by its text and class names. If it is not written in this file, it comes from another one"
    return known + (": find that file and change it there" if reach else ", and this file cannot change it")


def describe(target: Target, code: str, project: str = "", reach: bool = False) -> str:
    """`project` is the file's path in the designer's project, when it belongs to one.
    `reach`: the brain this is for opens and changes the project's other files itself."""
    if target.line == 0:
        return _by_looks(target, code, project, reach)
    line = locate(target, code)
    showing = f' showing "{target.text}"' if target.text else ""
    if line is None:
        return f"a <{target.tag}>{showing} that is not in this version of the file"
    text = f"line {line} `{' '.join(code.split(chr(10))[line - 1].split())[:200]}`: the <{target.tag}>{showing}"
    if target.box:
        # As drawn. The sizes of what is around it are in <screen>.
        text += f", {_size(target.box)}"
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


def render(pointed: Pointed, code: str, project: str = "", reach: bool = False) -> list[str]:
    """The <selected> and <pointer> blocks for a prompt."""
    parts: list[str] = []
    if pointed.selected is not None:
        parts.append(f"<selected>{describe(pointed.selected, code, project, reach)}</selected>")
    if pointed.rests:
        rows = []
        for rest in pointed.rests:
            row = describe(rest.target, code, project, reach)
            if rest.typed:
                row += ". The pointer was on it when this was typed."
            elif rest.here:
                row += ". The pointer was on it as these words were said."
            else:
                row += ". The pointer rested on it, then moved on."
            rows.append(row)
        if len(rows) > 1:
            rows = [f"{i}. {row}" for i, row in enumerate(rows, 1)]
        parts.append("<pointer>\n" + "\n".join(rows) + "\n</pointer>")
    return parts

