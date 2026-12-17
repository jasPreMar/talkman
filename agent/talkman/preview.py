"""A preview of one component.

Talkman can pull a component out of the running app only while the app is
drawing it. For any other component it adds a page to the project that draws
just that one, and the slow brain writes what the page draws: the component
with example content, shaped like what the app really passes it.

The host knows where the page goes and what the project's framework needs of
its file (`rules`), and finds where the app uses the component (`uses`). This
module only asks for the file's text and keeps what comes back.
"""

from __future__ import annotations

import logging
import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

log = logging.getLogger("talkman.preview")

PREVIEW_SYSTEM = """You write a preview of one component of a designer's project.

A preview is a small file that draws just that component, by itself, with example content, so the designer can look at it and change it without finding it in the running app. The project's own dev server runs the file.

You are given the component's source, the path the preview must import it from, what the project's framework needs of the file, and places where the app uses the component.

## What to write
- Import the component from exactly the path in <import-from>, the way its source exports it: by name, or as the default.
- Draw the component once and nothing else: no page around it, no heading, no caption, no frame.
- Give it every input it needs, with example content that is realistic for this app. Take the shape of each input from how the source reads it and from the uses shown. Every field the source reads gets a value.
- Choose the example that shows the most of the component: content present, lists with a few items, the open or active state when it has one. When the source draws nothing for some values, do not choose those values.
- A function it is given does nothing: `() => {}`, or `async () => {}` when the source awaits it. One whose result the source reads resolves with example data.
- Some inputs are live browser objects: a media track or stream, a DOM element, a canvas, a socket. A plain object in their place breaks the component. Make a real one inside the preview when the browser can (an audio track from an oscillator, an element from a ref), and otherwise pass the empty value the source accepts, such as `null`.
- When it cannot work without something around it, such as a context provider its source reads from, add only that.
- The preview is shown at the component's own size. A component made to fill the width of whatever holds it (a bar, a panel, a row, a section) needs a holder to fill: wrap it in one element with the width it would have in the app, for example `<div style={{ width: 960 }}>`. Anything else gets no wrapper.

## What to leave out
- Never call a server, read storage, or depend on anything outside the file. The preview must work alone.
- Import nothing but the component, the framework itself, and modules you can see the component's own source import.
- No commentary and no code fence. Your whole reply is the file, ready to save.

## When an attempt failed
You may be given the last attempt and what went wrong with it. Write the whole file again with that put right, changing as little else as you can. The same idea fails the same way: change the thing the error points at.
"""


class PreviewError(Exception):
    """A preview could not be written."""


@dataclass
class PreviewRequest:
    path: str
    """The component's file, as a path in the project."""
    code: str
    names: list[str]
    """The components the file defines, the likeliest one first."""
    import_path: str
    """What the preview file imports the component from."""
    rules: str
    """What the project's framework needs of a preview file."""
    uses: list[tuple[str, str]] = field(default_factory=list)
    """Places the app uses the component: the file, and the lines around the use."""
    previous: str = ""
    """The last attempt, when it did not work."""
    error: str = ""
    """What went wrong with it."""


def parse_request(msg: dict) -> PreviewRequest | None:
    """Read the page's request. None when it lacks what a preview cannot be written without."""
    path, code, import_path = msg.get("path"), msg.get("code"), msg.get("importPath")
    if not (isinstance(path, str) and path and isinstance(code, str) and code.strip()):
        return None
    if not (isinstance(import_path, str) and import_path):
        return None
    names = msg.get("names")
    uses = msg.get("uses")
    return PreviewRequest(
        path=path,
        code=code,
        names=[name for name in names if isinstance(name, str)] if isinstance(names, list) else [],
        import_path=import_path,
        rules=str(msg.get("rules") or ""),
        uses=[
            (use["file"], use["text"])
            for use in (uses if isinstance(uses, list) else [])
            if isinstance(use, dict) and isinstance(use.get("file"), str) and isinstance(use.get("text"), str)
        ],
        previous=str(msg.get("previous") or ""),
        error=str(msg.get("error") or ""),
    )


def render_request(request: PreviewRequest) -> str:
    """What the model is shown."""
    parts = [
        f'<component path="{request.path}" names="{", ".join(request.names)}">\n{request.code.rstrip()}\n</component>',
        f"<import-from>{request.import_path}</import-from>",
        f"<framework>\n{request.rules.strip()}\n</framework>",
    ]
    parts += [f'<use file="{file}">\n{text.rstrip()}\n</use>' for file, text in request.uses]
    if request.previous.strip():
        parts.append(f"<attempt>\n{request.previous.rstrip()}\n</attempt>")
    if request.error.strip():
        parts.append(f"<went-wrong>{request.error.strip()}</went-wrong>")
    return "\n\n".join(parts) + "\n"


_FENCED = re.compile(r"```[^\n]*\n(.*?)```", re.DOTALL)


def extract_code(reply: str) -> str:
    """The file in a reply: what is inside a code fence when there is one, else all of it."""
    fenced = _FENCED.findall(reply)
    code = max(fenced, key=len) if fenced else reply
    code = code.strip()
    return code + "\n" if code else ""


Complete = Callable[[str, str], Awaitable[str]]
"""Ask a model: instructions and a message in, its whole reply out."""


async def write_preview(complete: Complete, request: PreviewRequest) -> str:
    """The text of a preview file for the component in `request`."""
    code = extract_code(await complete(PREVIEW_SYSTEM, render_request(request)))
    if not code:
        raise PreviewError("The model wrote nothing.")
    return code


def _why(err: BaseException) -> str:
    """A failure of the model service, in words for the designer."""
    detail = str(err.__cause__ or err)
    lowered = detail.lower()
    if "credit" in lowered:
        # Not a limit that lifts by itself: the project has no model credits left.
        return "The LiveKit Inference model credits are used up, so the model cannot write the preview."
    if "rate limit" in lowered or "429" in lowered or "tpm" in lowered:
        return "The model service is rate limited: too many tokens in the last minute. Try again in a minute."
    return f"The model could not write it: {detail[:160]}"


async def answer(msg: dict, complete: Complete) -> dict:
    """The reply to the page's request for a preview: the file's text, or why there is none."""
    number = msg.get("n")
    request = parse_request(msg)
    if request is None:
        return {"t": "preview", "n": number, "error": "The request for a preview was incomplete."}
    if request.error:
        log.info("the last preview of %s went wrong: %s", request.path, request.error[:300])
    try:
        code = await write_preview(complete, request)
    except PreviewError as err:
        return {"t": "preview", "n": number, "error": str(err)}
    except Exception as err:  # noqa: BLE001 - the page is waiting on an answer either way
        log.exception("writing a preview of %s failed", request.path)
        return {"t": "preview", "n": number, "error": _why(err)}
    log.info("wrote a preview of %s: %d lines", request.path, code.count("\n"))
    return {"t": "preview", "n": number, "code": code}
