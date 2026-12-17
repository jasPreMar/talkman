"""What the page drew.

Talkman changes code, and code is not what the designer looks at. After each
state is put on screen the page reads back what it actually drew and what
differs from before (see `web/frame/seen.ts`), and sends that here. A change
is then known by what it did on screen, which can be less than what was
meant, more than what was meant, or nothing.

Nothing here knows what is being designed, or which styles matter: every
element and every measured difference is treated alike.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

NOTHING = "Nothing in view changed."
"""Said of a change that left everything the designer can see as it was."""

MAX_CHANGES = 80
MAX_ELEMENTS = 200
MAX_NAMED = 2
"""How many elements a description spells out. The rest are counted."""
MAX_DETAILS = 3
"""How many differences are given for one element. The rest are counted."""
MAX_VALUE = 40
SIDES = ("left", "top", "width", "height")
MAX_TAG_LINES = 8
"""How many lines below where an element opens an edited line may be and still be taken for
that element's: its opening tag run over several lines, or the words inside it."""


@dataclass(frozen=True)
class Change:
    """One element that is drawn differently, is new, or is gone."""

    what: str  # changed | added | removed
    key: str
    tag: str
    line: int
    text: str
    box: dict[str, tuple[float, float]] = field(default_factory=dict)
    """Size and place, before and after, where they differ."""
    styles: dict[str, tuple[str, str]] = field(default_factory=dict)
    """Computed styles, before and after, where they differ."""
    words: tuple[str, str] | None = None
    """What the element itself shows, before and after: its own words, what a field holds, which picture."""
    hidden: tuple[str, str] | None = None
    attrs: dict[str, tuple[str, str]] = field(default_factory=dict)
    """Attributes, before and after, where they differ. Most are not drawn: a tooltip, a link's address."""
    holds: tuple[tuple[str, str], ...] = ()
    """For something added: the tag and words of what it holds that says or shows something."""
    more: int = 0
    """For something added: how many more such things it holds than are listed."""
    wordless: int = 0
    """For something added: how many parts it holds that have no words: a bar, a line, a shape."""
    was: str = ""
    """The tag the element had before, when it was given another where it stands."""
    within: str = ""
    """Where in the page as it was the change happened: where the element was, or for something
    added, the nearest thing around it that was already there."""

    @property
    def own(self) -> bool:
        """Something about the element itself is drawn differently, not only where it sits or how
        large it is. A size or place alone is most often the result of a change to something else."""
        return self.what != "changed" or bool(self.styles or self.words or self.hidden or self.was)

    @property
    def visible(self) -> bool:
        """Something that can be seen differs. A changed attribute alone is not that."""
        return self.own or bool(self.box)

    def to_dict(self) -> dict:
        out: dict = {"what": self.what, "key": self.key, "tag": self.tag, "line": self.line, "text": self.text}
        if self.box:
            out["box"] = {side: list(pair) for side, pair in self.box.items()}
        if self.styles:
            out["styles"] = {name: list(pair) for name, pair in self.styles.items()}
        if self.words:
            out["words"] = list(self.words)
        if self.hidden:
            out["hidden"] = list(self.hidden)
        if self.attrs:
            out["attrs"] = {name: list(pair) for name, pair in self.attrs.items()}
        if self.holds:
            out["holds"] = [list(pair) for pair in self.holds]
        if self.more:
            out["more"] = self.more
        if self.wordless:
            out["wordless"] = self.wordless
        if self.was:
            out["was"] = self.was
        if self.within:
            out["within"] = self.within
        return out


@dataclass(frozen=True)
class Look:
    """What the page drew for one state, and what changed since the state before."""

    id: str
    since: str | None
    """The state the changes are measured from."""
    first: bool
    """Nothing had been looked at before, so there is nothing to compare with."""
    view: tuple[int, int]
    layout: str
    changes: tuple[Change, ...]
    more: int
    """Changes the page counted and did not list."""
    beyond: int
    """Elements of a very large page that were not read."""
    elements: tuple[dict, ...]
    """What is in view: line, tag, words, box, and why it cannot be seen when it cannot."""


@dataclass(frozen=True)
class Effect:
    changed: bool
    """Something in view is drawn differently."""
    text: str
    unseen: bool = False
    """Something changed that is not drawn: a tooltip, a link's address."""
    outside: str = ""
    """What changed in itself that is neither what the designer pointed at nor inside it. Empty
    when nothing did, or nothing was pointed at. A fact for whoever judges, not a verdict:
    "add a label beside this" is meant to change something outside this."""


# -- reading the page's message ---------------------------------------------------


def _pair(raw: object, kind: type) -> tuple | None:
    if not isinstance(raw, (list, tuple)) or len(raw) != 2:
        return None
    if kind is float:
        if not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in raw):
            return None
        return (float(raw[0]), float(raw[1]))
    if not all(isinstance(v, str) for v in raw):
        return None
    return (raw[0], raw[1])


def _change(raw: object) -> Change | None:
    if not isinstance(raw, dict) or raw.get("what") not in ("changed", "added", "removed"):
        return None
    box_raw, styles_raw, attrs_raw = raw.get("box"), raw.get("styles"), raw.get("attrs")
    box = {
        side: pair
        for side in SIDES
        if isinstance(box_raw, dict) and (pair := _pair(box_raw.get(side), float)) is not None
    }
    styles = {
        str(name)[:80]: pair
        for name, value in (styles_raw.items() if isinstance(styles_raw, dict) else ())
        if (pair := _pair(value, str)) is not None
    }
    attrs = {
        str(name)[:80]: (pair[0][:120], pair[1][:120])
        for name, value in (attrs_raw.items() if isinstance(attrs_raw, dict) else ())
        if (pair := _pair(value, str)) is not None
    }
    line = raw.get("line")
    holds: list[tuple[str, str]] = []
    for item in raw.get("holds") if isinstance(raw.get("holds"), list) else ():
        # As the page sends it, or as a record keeps it.
        tag, text = (item.get("tag"), item.get("text")) if isinstance(item, dict) else (tuple(item) + ("", ""))[:2] if isinstance(item, (list, tuple)) else ("", "")
        if isinstance(tag, str) and tag:
            holds.append((tag[:24].lower(), " ".join(str(text or "").split())[:80]))
    return Change(
        what=raw["what"],
        key=str(raw.get("key") or "")[:120],
        tag=str(raw.get("tag") or "")[:24].lower(),
        line=line if isinstance(line, int) and not isinstance(line, bool) and line > 0 else 0,
        text=" ".join(str(raw.get("text") or "").split())[:80],
        box=box,
        styles=styles,
        words=_pair(raw.get("words"), str),
        hidden=_pair(raw.get("hidden"), str),
        attrs=attrs,
        holds=tuple(holds[:40]),
        more=_count(raw.get("more")),
        wordless=_count(raw.get("wordless")),
        was=str(raw.get("was") or "")[:24].lower(),
        within=str(raw.get("within") or "")[:120],
    )


def _count(raw: object) -> int:
    return raw if isinstance(raw, int) and not isinstance(raw, bool) and raw > 0 else 0


def parse(raw: object) -> Look | None:
    """A look from the page's message, or None when it is not one."""
    if not isinstance(raw, dict) or not isinstance(raw.get("id"), str) or not raw["id"]:
        return None
    changes_raw = raw.get("changes") if isinstance(raw.get("changes"), list) else []
    changes = tuple(c for c in (_change(item) for item in changes_raw[:MAX_CHANGES]) if c is not None)
    elements_raw = raw.get("elements") if isinstance(raw.get("elements"), list) else []
    view = _pair(raw.get("view"), float) or (0.0, 0.0)
    since = raw.get("since")
    return Look(
        id=raw["id"],
        since=since if isinstance(since, str) and since else None,
        first=bool(raw.get("first")),
        view=(int(view[0]), int(view[1])),
        layout=str(raw.get("layout") or "")[:16],
        changes=changes,
        more=_count(raw.get("more")) + max(0, len(changes_raw) - MAX_CHANGES),
        beyond=_count(raw.get("beyond")),
        elements=tuple(item for item in elements_raw[:MAX_ELEMENTS] if isinstance(item, dict)),
    )


# -- saying what changed -----------------------------------------------------------

_CORNER = re.compile(r"-(top-left|top-right|bottom-right|bottom-left)(?=-|$)")
_SIDE = re.compile(r"-(top|right|bottom|left)(?=-|$)")


def _whole(name: str) -> tuple[str, str]:
    """A style's name without the side or corner it is for, and that side or corner."""
    for pattern in (_CORNER, _SIDE):
        found = pattern.search(name)
        if found:
            return name[: found.start()] + name[found.end() :], found.group(1)
    return name, ""


def _styles(styles: dict[str, tuple[str, str]]) -> list[tuple[str, str, str]]:
    """Style differences in order, with the same change on all four sides or corners said once."""
    together: dict[tuple[str, str, str], set[str]] = {}
    for name, (was, now) in styles.items():
        whole, part = _whole(name)
        if part:
            together.setdefault((whole, was, now), set()).add(part)
    out: list[tuple[str, str, str]] = []
    done: set[tuple[str, str, str]] = set()
    for name, (was, now) in styles.items():
        whole, part = _whole(name)
        group = (whole, was, now)
        if part and len(together[group]) == 4:
            if group not in done:
                done.add(group)
                out.append(group)
        else:
            out.append((name, was, now))
    return out


def _number(value: float) -> str:
    return f"{value:.1f}".rstrip("0").rstrip(".")


def _value(text: str) -> str:
    return text if len(text) <= MAX_VALUE else text[: MAX_VALUE - 1] + "…"


def name(change: Change) -> str:
    """How an element is referred to: by its tag and its words, or the line it is written on."""
    if change.text:
        return f'<{change.tag}> "{_value(change.text)}"'
    return f"<{change.tag}> on line {change.line}" if change.line else f"<{change.tag}>"


def _details(change: Change) -> list[str]:
    out: list[str] = []
    if change.was:
        out.append(f"was a <{change.was}>")
    if change.words:
        out.append(f'now shows "{_value(change.words[1])}" (was "{_value(change.words[0])}")')
    if change.hidden:
        was, now = change.hidden
        out.append(f"can no longer be seen ({now})" if now else "can be seen again")
    out += [f"{style} {_value(was)} → {_value(now)}" for style, was, now in _styles(change.styles)]
    for side in ("width", "height"):
        if side in change.box:
            was, now = change.box[side]
            out.append(f"{side} {_number(was)} → {_number(now)}")
    for side, back, forth in (("left", "left", "right"), ("top", "up", "down")):
        if side in change.box:
            was, now = change.box[side]
            out.append(f"moved {forth if now > was else back} {_number(abs(now - was))}")
    return out


def _describe(change: Change, max_details: int = MAX_DETAILS) -> str:
    if change.what != "changed":
        told = f"{change.what} {name(change)}"
        # A new thing is known by what is in it, not by its outermost element alone.
        listed = [f'<{tag}> "{_value(text)}"' if text else f"<{tag}>" for tag, text in change.holds[:max_details]]
        rest = len(change.holds) - len(listed) + change.more
        inside = ", ".join(listed) + (f" and {rest} more" if rest else "")
        # A bar or a line has nothing to name it by, and is part of what was made all the same.
        parts = f"{change.wordless} part{'' if change.wordless == 1 else 's'} without words" if change.wordless else ""
        if inside and parts:
            told += f" holding {inside}, and {parts}"
        elif inside or parts:
            told += f" holding {inside or parts}"
        return told
    details = _details(change)
    shown = ", ".join(details[:max_details])
    if len(details) > max_details:
        shown += f" and {len(details) - max_details} more"
    return f"{name(change)}: {shown}"


def _about(look: Look, edited: set[int]) -> set[int]:
    """The lines of the elements an edit was made to: for each line it changed, the element
    that opens on that line or most nearly above it."""
    opens = sorted({change.line for change in look.changes if change.line} | {
        item["line"] for item in look.elements if isinstance(item.get("line"), int) and item["line"] > 0
    })
    about: set[int] = set()
    for line in edited:
        above = [at for at in opens if at <= line]
        if above and line - above[-1] <= MAX_TAG_LINES:
            about.add(above[-1])
    return about


def _inside(within: str, target: tuple[str, ...]) -> bool:
    return any(within == key or within.startswith(key + "/") for key in target)


def effect(
    look: Look,
    max_named: int = MAX_NAMED,
    max_details: int = MAX_DETAILS,
    edited: set[int] | None = None,
    target: tuple[str, ...] = (),
) -> Effect | None:
    """What a state did on screen, in a sentence. None when there was nothing to compare it with.

    `max_named` elements are spelled out, with `max_details` differences each. The rest are counted.

    `edited` is the lines of the file the state's change touched, when that is known. The
    elements written there are what the change was about, and are described first. Without
    it, an element whose size is all that changed cannot be told from one that was only
    pushed aside: "make the dot bigger" reads as a neighbour getting narrower.

    `target` is where in the page what the designer pointed at was. What changed in itself
    somewhere else is then said apart, and so is what the edit was made to when that is
    somewhere else. Anything else that only moved or resized is never that: it follows from
    the change.
    """
    if look.first:
        return None
    seen = [change for change in look.changes if change.visible]
    if not seen and not look.more:
        # Something may have changed all the same: a tooltip, a link's address. It is named,
        # so that "nothing in view" is not taken for "nothing at all".
        unseen = [f"{', '.join(change.attrs)} on {name(change)}" for change in look.changes if change.attrs]
        extra = f" Changed without showing: {'; '.join(unseen[:max_named])}." if unseen else ""
        return Effect(False, NOTHING + extra, unseen=bool(unseen))
    about = _about(look, edited) if edited else set()
    # With something pointed at, what changed in itself elsewhere is said apart, in a sentence of
    # its own. So is what the edit was written on, though all that shows of it is another size.
    elsewhere = (
        [change for change in seen if (change.own or change.line in about) and not _inside(change.within, target)]
        if target
        else []
    )
    meant = [change for change in seen if change.line in about and change not in elsewhere]
    own = [change for change in seen if change.own and change not in meant and change not in elsewhere]
    moved = [change for change in seen if not change.own and change not in meant and change not in elsewhere]
    # What the edit was made to comes first, then what else changed in itself. What only moved
    # or resized is most often the result of those, and is spelled out only when there is
    # nothing else to say.
    first = meant + own
    # What was pointed at coming out another size is a change to it, whatever the edit was made to.
    resized = [change for change in moved if _inside(change.within, target) and {"width", "height"} & set(change.box)]
    if first or not elsewhere:
        named, rest = (first[:max_named], first[max_named:] + moved) if first else (moved[:1], moved[1:])
        parts = [_describe(change, max_details) for change in named]
    elif resized:
        rest = [change for change in moved if change is not resized[0]]
        parts = [_describe(resized[0], max_details)]
    else:
        # Everything that changed in itself was somewhere else.
        rest = moved
        parts = ["what was pointed at did not change in itself"]
    others = len(rest) + look.more
    if others:
        only_moved = not look.more and all(not change.own for change in rest)
        noun = "element" if others == 1 else "elements"
        parts.append(f"{others} other {noun} {'moved or resized' if only_moved else 'changed'}")
    text = "; ".join(parts) + "."
    text = text[:1].upper() + text[1:]
    outside = "; ".join(_describe(change, max_details) for change in elsewhere[:max_named])
    if len(elsewhere) > max_named:
        outside += f"; and {len(elsewhere) - max_named} more"
    if outside:
        text += f" Outside what was pointed at: {outside}."
    return Effect(True, text, outside=outside)


# -- saying what is on screen --------------------------------------------------------

MAX_SCREEN_ELEMENTS = 40
"""How many elements in view a model is given. The rest are counted."""
MAX_SCREEN_CHARS = 2400
MAX_SCREEN_TEXT = 30
"""How much of an element's words is given: enough to tell which element it is."""


def _element(raw: dict) -> str | None:
    """One element in view, on a line: where it is written, what it is, its size and its place."""
    tag, box = raw.get("tag"), raw.get("box")
    if not isinstance(tag, str) or not tag or not isinstance(box, (list, tuple)) or len(box) != 4:
        return None
    if not all(isinstance(v, (int, float)) and not isinstance(v, bool) for v in box):
        return None
    line = raw.get("line")
    at = f"{line}| " if isinstance(line, int) and not isinstance(line, bool) and line > 0 else ""
    text = " ".join(str(raw.get("text") or "").split())
    if len(text) > MAX_SCREEN_TEXT:
        text = text[: MAX_SCREEN_TEXT - 1] + "…"
    words = f' "{text}"' if text else ""
    left, top, width, height = (_number(float(v)) for v in box)
    hidden = raw.get("hidden")
    unseen = f", cannot be seen: {hidden[:60]}" if isinstance(hidden, str) and hidden else ""
    return f"{at}<{tag[:24].lower()}>{words} {width}x{height} at {left},{top}{unseen}"


def screen(look: Look, *, max_elements: int = MAX_SCREEN_ELEMENTS, max_chars: int = MAX_SCREEN_CHARS) -> str:
    """What the page drew for a state, as a model is given it: the size of the view, and each
    element in view in the order it is drawn. Sizes and places are in CSS pixels, measured
    from the top left of the page."""
    layout = f' layout="{look.layout}"' if look.layout else ""
    lines = [f'<screen state="{look.id}" view="{look.view[0]}x{look.view[1]}"{layout}>']
    listed = [line for line in (_element(raw) for raw in look.elements) if line is not None]
    room = max_chars
    shown = 0
    for line in listed[:max_elements]:
        if len(line) + 1 > room:
            break
        lines.append(line)
        room -= len(line) + 1
        shown += 1
    if shown < len(listed):
        lines.append(f"and {len(listed) - shown} more in view, not listed")
    if look.beyond:
        lines.append(f"{look.beyond} elements further down the page were not read")
    lines.append("</screen>")
    return "\n".join(lines)
