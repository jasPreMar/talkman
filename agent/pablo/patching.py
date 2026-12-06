"""Apply search-and-replace edits to source text.

An edit either applies cleanly or raises PatchError. The input string is never
left half-patched: callers get a new string or an exception.
"""

from __future__ import annotations

import html


class PatchError(Exception):
    pass


_MARKERS = ("<<<<<<<", "=======", ">>>>>>>")


def leftover(before: str, after: str) -> str | None:
    """A line an edit brought into the file that is a marker of the edit format itself, such
    as `=======`. It is never part of a design: a model wrote one marker too many, and the rest
    of its edit landed in the file as text. None when there is none.

    A line like it that was in the file already is left alone. That one is the designer's.
    """
    had = {line.strip() for line in before.splitlines()}
    for line in after.splitlines():
        bare = line.strip()
        if bare.startswith(_MARKERS) and bare not in had and (bare == "=======" or bare[7:8] in ("", " ")):
            return bare
    return None


def refuse_leftover(before: str, after: str) -> None:
    """Raise when an edit left a marker of the edit format in the file."""
    marker = leftover(before, after)
    if marker:
        raise PatchError(
            f"it left a line of `{marker}` in the file, which is a marker of the edit format and not part of the design."
            " Write the edit again with one SEARCH, one ======= and one REPLACE to a block"
        )


def apply_edits(code: str, edits: list[tuple[str, str]]) -> str:
    out = code
    for search, replace in edits:
        out = _apply_one(out, search, replace)
    return out


def _first_line(text: str) -> str:
    for line in text.splitlines():
        if line.strip():
            return line.strip()[:80]
    return ""


def _indent(line: str) -> int:
    return len(line) - len(line.lstrip(" \t"))


def _apply_one(code: str, search: str, replace: str) -> str:
    if not search.strip():
        raise PatchError("empty search text")

    count = code.count(search)
    if count == 1:
        return code.replace(search, replace, 1)
    if count > 1:
        raise PatchError(
            f"search text occurs {count} times, include more surrounding lines "
            f"to make it unique: {_first_line(search)!r}"
        )

    # Models often drift on indentation and trailing whitespace. Match line by
    # line ignoring surrounding whitespace, and re-indent the replacement to
    # the file's own indentation.
    code_lines = code.split("\n")
    search_lines = [ln for ln in search.strip("\n").split("\n")]
    while search_lines and not search_lines[0].strip():
        search_lines.pop(0)
    while search_lines and not search_lines[-1].strip():
        search_lines.pop()
    want = [ln.strip() for ln in search_lines]
    n = len(want)

    hits = [
        i
        for i in range(len(code_lines) - n + 1)
        if [ln.strip() for ln in code_lines[i : i + n]] == want
    ]
    if len(hits) > 1:
        raise PatchError(
            f"search text occurs {len(hits)} times, include more surrounding "
            f"lines to make it unique: {_first_line(search)!r}"
        )
    if not hits:
        raise PatchError(f"search text not found in the file: {_first_line(search)!r}")

    start = hits[0]
    delta = _indent(code_lines[start]) - _indent(search_lines[0])
    replace_lines = replace.strip("\n").split("\n") if replace.strip() else []
    fixed: list[str] = []
    for ln in replace_lines:
        if not ln.strip():
            fixed.append("")
        elif delta >= 0:
            fixed.append(" " * delta + ln)
        else:
            fixed.append(ln[min(-delta, _indent(ln)) :])
    return "\n".join(code_lines[:start] + fixed + code_lines[start + n :])


NEAR_LINES = 2


class Numbered:
    """A file addressed by the line numbers the model was shown.

    The fast brain names lines instead of quoting them, which keeps its output
    short. Numbers keep meaning "the file as shown" for a whole reply, however
    many lines earlier operations in that reply added or removed.
    """

    def __init__(self, code: str) -> None:
        self._rows: list[tuple[int | None, str]] = [
            (i + 1, line) for i, line in enumerate(code.split("\n"))
        ]

    @property
    def text(self) -> str:
        return "\n".join(text for _, text in self._rows)

    def clone(self) -> "Numbered":
        other = Numbered("")
        other._rows = list(self._rows)
        return other

    def _index(self, line: int) -> int:
        for i, (number, _) in enumerate(self._rows):
            if number == line:
                return i
        raise PatchError(f"line {line} is not in the file as shown")

    def sub(self, line: int, find: str, replace: str) -> None:
        """Replace `find` with `replace` inside one line."""
        if not find:
            raise PatchError("empty text to replace")
        i = self._index(line)
        text = self._rows[i][1]
        if "&" in find and find not in text:
            # Models sometimes write `>` as `&gt;` (and the like) inside a tag. When the text is
            # not on the line as written but is there with the plain characters, those were meant.
            plain = html.unescape(find)
            if plain != find and plain in text:
                find, replace = plain, html.unescape(replace)
        count = text.count(find)
        if count == 0:
            # Models miscount by a line now and then. When exactly one line right
            # next to the one named holds the text, that is the line that was meant.
            near = [
                j
                for j in range(max(0, i - NEAR_LINES), min(len(self._rows), i + NEAR_LINES + 1))
                if self._rows[j][1].count(find) == 1
            ]
            if len(near) != 1:
                raise PatchError(f"line {line} does not contain {find!r}. The line is: {text.strip()!r}")
            i = near[0]
            text = self._rows[i][1]
            self._rows[i] = (self._rows[i][0], text.replace(find, replace, 1))
            return
        if count > 1:
            raise PatchError(
                f"{find!r} occurs {count} times in line {line}, include more of the line to make it unique"
            )
        self._rows[i] = (line, text.replace(find, replace, 1))

    def replace_lines(self, start: int, end: int, text: str) -> None:
        """Replace lines start..end (inclusive) with `text`. Empty text deletes them."""
        i, j = self._index(start), self._index(end)
        if j < i:
            raise PatchError(f"lines {start} to {end} are not a range")
        new = text.split("\n") if text else []
        old_numbers = [number for number, _ in self._rows[i : j + 1]]
        if len(new) == len(old_numbers):
            rows = list(zip(old_numbers, new))  # same shape: the lines keep their numbers
        else:
            rows = [(start if k == 0 else None, line) for k, line in enumerate(new)]
        self._rows[i : j + 1] = rows

    def insert_after(self, line: int, text: str) -> None:
        """Insert `text` after a line. Line 0 means the top of the file."""
        at = 0 if line == 0 else self._index(line) + 1
        self._rows[at:at] = [(None, new) for new in text.split("\n")]


def number_lines(code: str) -> str:
    """The file as the fast brain sees it: `12| code`."""
    return "\n".join(f"{i + 1}| {line}" for i, line in enumerate(code.rstrip("\n").split("\n")))
