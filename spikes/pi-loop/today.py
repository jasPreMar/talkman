"""Today's Pablo, first try, for the spike's runner.

Run with the agent's own Python, from the agent folder. It uses Pablo's real
prompt, its real reply parser, its real way of applying an edit, the one
re-issue Pablo allows when an edit does not fit the file, and its way of
taking a change to the file of the component it belongs to (one further hop
allowed, as in the director). A reply that asks for the stronger model gets it,
once, in the same file.

Left out, because they need Pablo's own page: the measure of what changed on
screen, the judge and the second look.

One JSON line in per ask:
  {"say": ..., "root": <project folder>, "path": <top file, in the project>, "point": {tag, text, cls, by} | null}
JSON lines out: {"ev": "write"} for each edit that reached a file, then {"ev": "done", ...}.
"""

from __future__ import annotations

import asyncio
import json
import re
import sys
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(".env.local")

from pablo.brains import InferenceBrain  # noqa: E402
from pablo.director import MAX_HOPS, BrainContext, _apply_changes  # noqa: E402
from pablo.doc import State  # noqa: E402
from pablo.ops import Edit, Elsewhere, Escalate, Malformed, Patch, Rethink, Rewrite  # noqa: E402
from pablo.patching import Numbered, PatchError, apply_edits  # noqa: E402
from pablo.pointing import Pointed, Rest, Target, import_source  # noqa: E402
from pablo.trace import Trace  # noqa: E402

ENDINGS = ("", ".tsx", ".ts", ".jsx", ".js", "/index.tsx", "/index.ts")


def say(**fields: object) -> None:
    print(json.dumps(fields), flush=True)


def find_file(root: Path, path: str, code: str, component: str) -> str | None:
    """The project file a component is written in: where `path` imports it from,
    and failing that the one project file that defines it. As the page finds it."""
    source = import_source(component, code)
    if source.startswith("."):
        base = (root / path).parent / source
        for ending in ENDINGS:
            found = Path(f"{base}{ending}")
            if found.is_file():
                return str(found.resolve().relative_to(root.resolve()))
    defines = re.compile(rf"\b(?:function|const|class)\s+{re.escape(component)}\b")
    places = [p for p in root.rglob("*") if p.suffix in (".tsx", ".ts", ".jsx", ".js") and "node_modules" not in p.parts and defines.search(p.read_text())]
    return str(places[0].resolve().relative_to(root.resolve())) if len(places) == 1 else None


async def one(brain: InferenceBrain, ask: dict) -> None:
    root = Path(ask["root"])
    point = ask.get("point")
    pointed = Pointed()
    if point:
        target = Target(id=0, line=0, tag=point["tag"], text=point.get("text", ""), cls=point.get("cls", ""), by=tuple((name, "") for name in point.get("by", [])))
        pointed = Pointed(rests=(Rest(target=target, here=True),), on="s1")
    result = {"calls": 0, "edits": 0, "failed": [], "other": [], "files": []}

    async def change(path: str, hops: int, top: bool) -> None:
        current = (root / path).read_text()

        def ctx() -> BrainContext:
            return BrainContext(
                code=current,
                head_id="s1" if top else "",
                states=[State("s1", None, current, "Start", "", "start")] if top else [],
                handled="",
                new=ask["say"],
                sentence=ask["say"],
                pointed=pointed,
                project=path,
                sent=True,
            )

        async def run(stream, first: bool) -> None:
            nonlocal current
            result["calls"] += 1
            shown, numbered = current, None
            async for op in stream:
                if isinstance(op, (Edit, Patch, Rewrite)):
                    try:
                        if isinstance(op, Patch):
                            if numbered is None and shown == current:
                                numbered = Numbered(current)
                            if numbered is None or numbered.text != current:
                                raise PatchError("the file changed since it was shown, so the line numbers are stale")
                            trial = numbered.clone()
                            _apply_changes(trial, op)
                            new, numbered = trial.text, trial
                        elif isinstance(op, Edit):
                            new = apply_edits(current, op.edits)
                        else:
                            new = op.code
                    except PatchError as err:
                        result["failed"].append(str(err)[:160])
                        if first:
                            again = f'Your edit "{op.label}" could not be applied: {err}. Re-issue it against the current file.'
                            await run(brain.retry(ctx(), again), False)
                        break
                    if new != current:
                        current = new
                        (root / path).write_text(current)
                        result["edits"] += 1
                        if path not in result["files"]:
                            result["files"].append(path)
                        say(ev="write")
                elif isinstance(op, Malformed):
                    # The model meant to change something and garbled it. Pablo asks again, once.
                    result["failed"].append(op.reason[:160])
                    if first:
                        again = f'Your edit "{op.label}" could not be applied: {op.reason}. Re-issue it against the current file.'
                        await run(brain.retry(ctx(), again), False)
                    break
                elif isinstance(op, Elsewhere):
                    found = find_file(root, path, current, op.component) if first and hops <= MAX_HOPS else None
                    if found and found != path:
                        await change(found, hops + 1, False)
                    else:
                        result["other"].append(f"said it belongs to {op.component}: {op.text}"[:200])
                    break
                elif isinstance(op, (Escalate, Rethink)) and first:
                    await run(brain.slow(ctx(), op.brief), False)
                    break
                else:
                    result["other"].append(repr(op)[:200])

        await run(brain.fast(ctx()), True)

    try:
        await change(ask["path"], 0, True)
    except Exception as err:  # noqa: BLE001 - whatever went wrong is the result
        result["failed"].append(f"{type(err).__name__}: {err}"[:200])
    say(ev="done", **result)


async def main() -> None:
    model = sys.argv[1]
    # Every question and reply is kept, to see afterwards why an ask went the way it did.
    record = Path(__file__).parent / "results" / "today-replies.jsonl"
    brain = InferenceBrain(fast_model=model, slow_model=model, trace=Trace(record))
    say(ev="ready")
    loop = asyncio.get_running_loop()
    while True:
        line = await loop.run_in_executor(None, sys.stdin.readline)
        if not line:
            return
        await one(brain, json.loads(line))


asyncio.run(main())
