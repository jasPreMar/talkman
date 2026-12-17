"""Benchmark candidate models for the fast and slow brains.

    uv run python -m talkman.bench fast
    uv run python -m talkman.bench slow
    uv run python -m talkman.bench fast google/gemini-3.5-flash-lite:none

Prints time to the first complete operation and total time per model, plus
whether the returned edits apply cleanly to the file.
"""

from __future__ import annotations

import asyncio
import statistics
import sys
import time

from dotenv import load_dotenv

from .director import BrainContext
from .doc import State
from .ops import Edit, Escalate, Patch, Rewrite, Say, Show
from .patching import Numbered, PatchError, apply_edits
from .prompts import FAST_SYSTEM, SLOW_SYSTEM, render_context

SAMPLE = """import { useState } from "react";
import { ArrowUp } from "lucide-react";

export default function App() {
  const [value, setValue] = useState("");
  return (
    <div className="min-h-screen bg-neutral-100 flex items-center justify-center font-sans text-neutral-900">
      <div className="w-full max-w-[720px] rounded-2xl bg-white p-3 shadow-sm ring-1 ring-neutral-200">
        <textarea
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Type a message"
          rows={1}
          className="w-full resize-none bg-transparent px-2 py-1 text-[15px] outline-none placeholder:text-neutral-400"
        />
        <div className="mt-2 flex items-center justify-end">
          <button
            aria-label="Send"
            className="flex h-8 items-center gap-1 rounded-full bg-neutral-900 px-3 text-sm font-medium text-white"
          >
            Send
            <ArrowUp size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}
"""

STATES = [
    State("s1", None, "", "Start", "", "start"),
    State("s2", "s1", "", "Text box", "", "edit"),
    State("s3", "s2", "", "Send button", "", "edit"),
    State("s4", "s3", "", "Font size 14", "", "edit"),
    State("s5", "s4", "", "Font size 15", "", "edit"),
]

FAST_CASES = [
    ("options", "okay now the button should it say send, submit, create, talk?", "four edits"),
    ("one tweak", "make the corners of the box way rounder", "one edit"),
    ("go back", "hmm fourteen. yeah go back to fourteen", "show s4"),
    ("musing", "i mean does anyone even read it because i", "nothing"),
    ("musing 2", "hmm what's on your mind maybe just nothing at all", "nothing"),
    ("question", "talkman what font is this using right now", "say"),
    ("fragment", "now make the corners", "nothing"),
    ("fragment 2", "okay and the background should be", "nothing"),
    ("big", "okay now add a second row underneath with buttons for images files and web search and a model switcher menu", "escalate"),
]

FAST_MODELS = [
    "google/gemma-4-31b-it",
    "google/gemini-3.5-flash-lite",
    "google/gemini-3.8-flash",
    "openai/gpt-oss-120b",
    "openai/gpt-6-luna",
    "openai/gpt-5.4-mini",
    "deepseek-ai/deepseek-v4.1-flash",
    "xai/grok-4.7",
    "meta/muse-spark-1.3",
]

SLOW_MODELS = [
    "openai/gpt-6.1-sol",
    "openai/gpt-6-sol",
    "openai/gpt-6.1-terra",
    "google/gemini-4-argon",
    "google/gemini-4-hydrogen",
    "google/gemini-3.8-flash",
    "moonshotai/kimi-k2.6",
]

SLOW_BRIEF = (
    "Add a second row under the text area with icon buttons for images, files and web search "
    "on the left, and a model switcher on the right that opens a popover listing three models "
    "with a one-line description each. Keep the send button."
)


def ctx(new: str) -> BrainContext:
    return BrainContext(code=SAMPLE, head_id="s5", states=STATES, handled="okay so let's get started.", new=new)


def describe(ops: list, code: str) -> str:
    from .director import _apply_changes

    out = []
    numbered = Numbered(code)
    for op in ops:
        if isinstance(op, Patch):
            try:
                trial = numbered.clone()
                _apply_changes(trial, op)
                numbered = trial
                code = numbered.text
                out.append(f"patch[{op.label}]")
            except PatchError as err:
                out.append(f"PATCH-FAILED[{op.label}: {err}]")
        elif isinstance(op, Edit):
            try:
                code = apply_edits(code, op.edits)
                out.append(f"edit[{op.label}]")
            except PatchError as err:
                out.append(f"EDIT-FAILED[{op.label}: {err}]")
        elif isinstance(op, Rewrite):
            code = op.code
            out.append(f"rewrite[{op.label}, {len(op.code)} chars]")
        elif isinstance(op, Show):
            out.append(f"show {op.id}")
        elif isinstance(op, Escalate):
            out.append(f"escalate[{op.brief[:60]}]")
        elif isinstance(op, Say):
            out.append(f"say[{op.text[:70]}]")
        else:
            out.append(type(op).__name__.lower())
    return ", ".join(out) or "(nothing)"


async def run_once(model_spec: str, system: str, user: str):
    from .brains import make_llm, stream_ops

    model, _, reasoning = model_spec.partition(":")
    llm = make_llm(model, reasoning or None)
    started = time.monotonic()
    first = None
    ops = []
    try:
        async for op in stream_ops(llm, system, user, model_spec):
            if first is None:
                first = time.monotonic() - started
            ops.append(op)
    except Exception as err:  # noqa: BLE001 - report and move on
        return None, None, f"ERROR {type(err).__name__}: {str(err)[:140]}", []
    finally:
        await llm.aclose()
    return first, time.monotonic() - started, describe(ops, SAMPLE), ops


def continuation_ctx() -> BrainContext:
    """The first half of a sentence already caused a state; the second half arrives."""
    rounder = SAMPLE.replace("rounded-2xl bg-white", "rounded-[28px] bg-white")
    states = STATES + [State("s6", "s5", "", "Rounder corners", "now make the corners of the box", "edit")]
    return BrainContext(
        code=rounder,
        head_id="s6",
        states=states,
        handled="okay so let's get started. now make the corners of the box",
        new="way rounder.",
        sentence="now make the corners of the box way rounder.",
    )


def repeated_ctx() -> BrainContext:
    """The model acted on a guess before the last word arrived; the word then arrives."""
    shadowed = SAMPLE.replace("shadow-sm ring-1", "shadow-lg ring-1")
    states = STATES + [State("s6", "s5", "", "Soft shadow", "and give the box a soft", "edit")]
    return BrainContext(
        code=shadowed,
        head_id="s6",
        states=states,
        handled="okay so let's get started. and give the box a soft",
        new="shadow.",
        sentence="And give the box a soft shadow.",
    )


async def bench_fast(models: list[str]) -> None:
    for model in models:
        print(f"\n=== {model}")
        firsts, totals = [], []
        first, total, summary, _ = await run_once(model, FAST_SYSTEM, render_context(continuation_ctx(), numbered=True))
        print(f"  {'continued':10} total {total or 0:.2f}s  want nothing or one adjust  got {summary}")
        for _ in range(3):
            first, total, summary, _ = await run_once(model, FAST_SYSTEM, render_context(repeated_ctx(), numbered=True))
            print(f"  {'repeated':10} total {total or 0:.2f}s  want nothing  got {summary}")
        for name, words, expect in FAST_CASES:
            first, total, summary, _ = await run_once(model, FAST_SYSTEM, render_context(ctx(words), numbered=True))
            if total is None:
                print(f"  {name:10} {summary}")
                break
            if first is not None:
                firsts.append(first)
            totals.append(total)
            first_s = f"{first:.2f}s" if first is not None else "  -  "
            print(f"  {name:10} first {first_s} total {total:.2f}s  want {expect:10} got {summary}")
        if firsts:
            print(f"  median first op {statistics.median(firsts):.2f}s, median total {statistics.median(totals):.2f}s")


async def bench_slow(models: list[str], dump: bool) -> None:
    for model in models:
        first, total, summary, ops = await run_once(model, SLOW_SYSTEM, render_context(ctx("add a second row"), brief=SLOW_BRIEF))
        print(f"\n=== {model}")
        if total is None:
            print(f"  {summary}")
            continue
        print(f"  first {first:.2f}s total {total:.2f}s" if first else f"  total {total:.2f}s")
        print(f"  {summary}")
        if dump:
            code = SAMPLE
            for op in ops:
                try:
                    code = apply_edits(code, op.edits) if isinstance(op, Edit) else getattr(op, "code", code)
                except PatchError:
                    pass
            print(code)


def main() -> None:
    load_dotenv(".env.local")
    which = sys.argv[1] if len(sys.argv) > 1 else "fast"
    models = [a for a in sys.argv[2:] if not a.startswith("--")]
    if which == "lab":
        asyncio.run(lab(models or SLOW_MODELS, "../web/public/lab", "dash" if "--dash" in sys.argv else "row"))
    elif which == "latency":
        asyncio.run(bench_latency(models or FAST_MODELS[:4]))
    elif which == "fast":
        asyncio.run(bench_fast(models or FAST_MODELS))
    else:
        asyncio.run(bench_slow(models or SLOW_MODELS, "--dump" in sys.argv))




async def bench_latency(models: list[str], runs: int = 8) -> None:
    """Repeated small edits, to see the spread and not just one sample."""
    cases = [FAST_CASES[1], FAST_CASES[0]]
    for model in models:
        firsts: list[float] = []
        totals: list[float] = []
        bad = 0
        for i in range(runs):
            _, words, _ = cases[i % len(cases)]
            first, total, summary, _ = await run_once(model, FAST_SYSTEM, render_context(ctx(words), numbered=True))
            if total is None or first is None or "FAILED" in summary:
                bad += 1
                continue
            firsts.append(first)
            totals.append(total)
        if not firsts:
            print(f"{model:36} all {runs} runs failed")
            continue
        firsts.sort()
        totals.sort()
        print(
            f"{model:36} first op: median {statistics.median(firsts):.2f}s  worst {firsts[-1]:.2f}s   "
            f"total: median {statistics.median(totals):.2f}s  worst {totals[-1]:.2f}s   failed {bad}/{runs}"
        )


DASH_BRIEF = (
    "Build a dashboard page for a small coffee shop from scratch: a left sidebar with navigation, "
    "four stat cards across the top, and a table of today's orders."
)


async def lab(models: list[str], out_dir: str, scenario: str) -> None:
    """Write each slow model's final file to disk so the results can be compared by eye."""
    import json
    import os

    from .prompts import STARTER_CODE

    os.makedirs(out_dir, exist_ok=True)
    if scenario == "dash":
        base = STARTER_CODE
        context = BrainContext(base, "s1", STATES[:1], "", "a dashboard for a small coffee shop")
        brief = DASH_BRIEF
    else:
        base = SAMPLE
        context = ctx("add a second row")
        brief = SLOW_BRIEF

    async def one(index: int, model: str) -> dict:
        first, total, summary, ops = await run_once(model, SLOW_SYSTEM, render_context(context, brief=brief))
        code = base
        failed = 0
        steps = []
        for op in ops:
            try:
                if isinstance(op, Edit):
                    code = apply_edits(code, op.edits)
                    steps.append(op.label)
                elif isinstance(op, Rewrite):
                    code = op.code
                    steps.append("REWRITE " + op.label)
            except PatchError as err:
                failed += 1
                steps.append(f"FAILED {op.label}: {str(err)[:50]}")
        with open(os.path.join(out_dir, f"{index}.txt"), "w") as fh:
            fh.write(code)
        return {
            "index": index,
            "model": model,
            "first": round(first or 0, 1),
            "total": round(total or 0, 1),
            "failed": failed,
            "lines": code.count("\n"),
            "steps": steps if total else summary,
        }

    results = await asyncio.gather(*(one(i, m) for i, m in enumerate(models)))
    with open(os.path.join(out_dir, "index.json"), "w") as fh:
        json.dump(results, fh, indent=1)
    for r in results:
        print(r)


if __name__ == "__main__":
    main()
