"""Apply search-and-replace edits to source text.

An edit either applies cleanly or raises PatchError. The input string is never
left half-patched: callers get a new string or an exception.
"""

from __future__ import annotations


class PatchError(Exception):
    pass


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
