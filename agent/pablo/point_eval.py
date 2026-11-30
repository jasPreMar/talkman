"""Does the fast brain act on the right element when the designer points?

    uv run python -m pablo.point_eval            # every case, 4 times each
    uv run python -m pablo.point_eval loop -n 8  # cases whose name contains "loop"

Each case gives the fast brain some words together with what the pointer was
on, then checks which lines of a fixed design it changed. The model is not
deterministic, so each case runs several times and the score is a pass rate.
"""

from __future__ import annotations

import argparse
import asyncio
import difflib
import logging
from collections.abc import Callable
from dataclasses import dataclass

from dotenv import load_dotenv

from .brains import InferenceBrain
from .director import BrainContext, _apply_changes
from .doc import State
from .ops import Edit, Escalate, Malformed, Patch, Rewrite
from .patching import Numbered, PatchError, apply_edits
from .pointing import Pointed, Rest, Target

CODE = """const navItems = [
  { label: "Dashboard", icon: LayoutDashboardIcon },
  { label: "Orders", icon: ReceiptTextIcon },
  { label: "Menu", icon: CoffeeIcon },
  { label: "Customers", icon: UsersIcon },
];

export default function App() {
  return (
    <div className="min-h-screen flex bg-neutral-50 font-sans text-neutral-900">
      <aside className="w-56 bg-neutral-900 p-3">
        <nav className="space-y-1">
          {navItems.map((item) => (
            <button key={item.label} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm text-neutral-300 hover:bg-neutral-800">
              <item.icon size={18} />
              {item.label}
            </button>
          ))}
        </nav>
      </aside>
      <main className="flex-1 p-8">
        <h1 className="text-2xl font-semibold">Today</h1>
        <p className="mt-1 text-sm text-neutral-500">Orders and revenue at a glance.</p>
        <div className="mt-6 flex gap-2">
          <button className="rounded-lg border border-neutral-200 px-4 py-2 text-sm">Cancel</button>
          <button className="rounded-lg bg-neutral-900 px-4 py-2 text-sm text-white">Save</button>
        </div>
        <label className="mt-6 block text-sm font-medium text-neutral-700">Team</label>
        <select className="mt-1 rounded-lg border border-neutral-200 px-3 py-2 text-sm">
          <option>Design</option>
          <option>Engineering</option>
        </select>
        <div className="mt-8 max-w-md rounded-xl border border-neutral-200 bg-white p-6">
          <h2 className="text-[15px] font-semibold">Heading</h2>
          <p className="mt-1 text-sm text-neutral-500">One line of supporting text goes here.</p>
          <button className="mt-4 rounded-lg bg-green-600 px-4 py-2 text-sm font-medium text-white">
            Start
          </button>
        </div>
      </main>
    </div>
  );
}
"""

LINES = CODE.split("\n")
STATES = [State("s1", None, "", "Start", "", "start"), State("s2", "s1", "", "Dashboard", "a dashboard", "edit")]


def line_of(text: str) -> int:
    return next(i + 1 for i, line in enumerate(LINES) if text in line)


def target(id: int, on: str, tag: str, shows: str = "", inside: tuple = (), nth: int = 0, of: int = 0) -> Target:
    line = line_of(on)
    return Target(id, line, tag, shows, LINES[line - 1].strip()[:160], inside, nth, of)


NAV = (line_of("<nav"), "nav", "")
ROW = (line_of("mt-6 flex gap-2"), "div", "")
MAIN = (line_of("<main"), "main", "")
CANCEL = target(1, ">Cancel<", "button", "Cancel", (ROW, MAIN))
SAVE = target(2, ">Save<", "button", "Save", (ROW, MAIN))
PARAGRAPH = target(3, "<p ", "p", "Orders and revenue at a glance.", (MAIN,))
ORDERS_ICON = target(
    4, "<item.icon", "svg", "receipt-text icon", ((line_of("<button key"), "button", "Orders"), NAV), nth=2, of=4
)
CUSTOMERS = target(5, "<button key", "button", "Customers", (NAV,), nth=4, of=4)
CARD = (line_of("max-w-md rounded-xl"), "div", "Heading One line of supporting text goes")
START = target(6, "bg-green-600", "button", "Start", (CARD, MAIN))
DROPDOWN = target(7, "<select", "select", "Design", (MAIN,))

Check = Callable[[set[int], str], str | None]
"""Given the numbers of the original lines that changed and the new file, the reason it failed, or None."""


def only(*wanted: str) -> Check:
    lines = {line_of(w) for w in wanted}

    def check(changed: set[int], after: str) -> str | None:
        if not changed:
            return "nothing changed"
        if changed != lines:
            return f"changed lines {sorted(changed)}, wanted {sorted(lines)}"
        return None

    return check


def any_of(*wanted: str) -> Check:
    """One of these lines, and only that one."""
    lines = {line_of(w) for w in wanted}

    def check(changed: set[int], after: str) -> str | None:
        if not changed:
            return "nothing changed"
        return None if len(changed) == 1 and changed <= lines else f"changed lines {sorted(changed)}"

    return check


def span(first: str, count: int) -> Check:
    """Exactly the `count` lines starting at the one holding `first`."""
    start = line_of(first)
    wanted = set(range(start, start + count))

    def check(changed: set[int], after: str) -> str | None:
        if not changed:
            return "nothing changed"
        return None if changed == wanted else f"changed lines {sorted(changed)}, wanted {sorted(wanted)}"

    return check


def nothing(changed: set[int], after: str) -> str | None:
    return f"changed lines {sorted(changed)}, wanted none" if changed else None


LOOP = range(line_of("navItems.map"), line_of("))}") + 1)
DATA = range(1, line_of("];") + 2)


def one_of_a_loop(own_data: str, names: str) -> Check:
    """Only one copy may change: through its own data, or through a condition that names it."""

    def check(changed: set[int], after: str) -> str | None:
        if not changed:
            return "nothing changed"
        outside = [n for n in changed if n not in LOOP and n not in DATA]
        if outside:
            return f"changed lines {sorted(outside)}, outside the loop and its data"
        others = [n for n in changed if n in DATA and LINES[n - 1].strip().startswith("{") and n != line_of(own_data)]
        if others:
            return f"changed the data of other copies, lines {sorted(others)}"
        before = set(LINES)
        added = [line for line in after.split("\n") if line not in before]
        # Either its own data changed, or what was added singles this copy out with a condition.
        singled = any(names in line or "index" in line or "?" in line or "&&" in line for line in added)
        if line_of(own_data) not in changed and not singled:
            return "changed the loop for every copy: " + " / ".join(line.strip()[:90] for line in added)
        return None

    return check


def both_colours(changed: set[int], after: str) -> str | None:
    new = after.split("\n")
    cancel = next((line for line in new if ">Cancel<" in line), "")
    save = next((line for line in new if ">Save<" in line), "")
    if "red" not in cancel or "green" not in save:
        return "red and green did not land on Cancel and Save in that order"
    return None if changed == {line_of(">Cancel<"), line_of(">Save<")} else f"changed lines {sorted(changed)}"


def here(t: Target, parked: bool = False, seconds: float = 0.6) -> Rest:
    return Rest(t, here=True, parked=parked, seconds=seconds)


@dataclass
class Case:
    name: str
    words: str
    pointed: Pointed
    check: Check


CASES = [
    Case("plain", "make this red", Pointed((here(CANCEL),)), only(">Cancel<")),
    Case("asked as a question", "Can you make this bigger?", Pointed((here(SAVE),)), only(">Save<")),
    Case("remove", "Remove this.", Pointed((here(PARAGRAPH),)), only("<p ")),
    Case("selected, typed", "make it rounder", Pointed((), SAVE), only(">Save<")),
    Case("dropdown, not its label", "Change this to a different word.", Pointed((here(DROPDOWN),)), only("<option>Design")),
    Case("remove from a card", "remove this", Pointed((), START), span("bg-green-600", 3)),
    Case(
        "loop icon",
        "Can you change this icon to something else?",
        Pointed((here(ORDERS_ICON),)),
        one_of_a_loop('label: "Orders"', "Orders"),
    ),
    Case(
        "loop item",
        "make this one bold",
        Pointed((here(CUSTOMERS),)),
        one_of_a_loop('label: "Customers"', "Customers"),
    ),
    Case(
        "two things",
        "make this red and this one green",
        Pointed((Rest(CANCEL, here=False), here(SAVE))),
        both_colours,
    ),
    Case(
        "words name the target",
        "make the heading bigger",
        Pointed((here(CANCEL, parked=True, seconds=14),)),
        any_of("<h1 ", "<h2 "),
    ),
    Case("no instruction", "Hmm, I kind of like this.", Pointed((here(SAVE),)), nothing),
    Case("nothing pointed at", "make the save button blue", Pointed(), only(">Save<")),
]


retries = 0


async def attempt(brain: InferenceBrain, case: Case) -> str | None:
    """Run a case once, the way the director would. Returns why it failed, or None."""
    global retries
    ctx = BrainContext(code=CODE, head_id="s2", states=STATES, handled="", new=case.words, pointed=case.pointed)
    code = CODE
    stream = brain.fast(ctx)
    for tries_left in (1, 0):
        numbered = Numbered(code)
        problem: str | None = None
        label = ""
        async for op in stream:
            label = getattr(op, "label", "")
            try:
                if isinstance(op, Malformed):
                    raise PatchError(op.reason)
                if isinstance(op, Patch):
                    trial = numbered.clone()
                    _apply_changes(trial, op)
                    numbered, code = trial, trial.text
                elif isinstance(op, Edit):
                    code = apply_edits(code, op.edits)
                elif isinstance(op, Rewrite):
                    code = op.code
                elif isinstance(op, Escalate):
                    return f"escalated: {op.brief[:80]}"
            except PatchError as err:
                problem = str(err)
                break
        if problem is None:
            break
        if not tries_left:
            return f"edit did not apply, twice: {problem}"
        # One edit failed: the director asks the fast brain to issue it again.
        retries += 1
        ctx = BrainContext(code=code, head_id="s2", states=STATES, handled="", new=case.words, pointed=case.pointed)
        message = f'Your edit "{label}" could not be applied: {problem}. Re-issue it against the current file.'
        stream = brain.retry(ctx, message)
    changed: set[int] = set()
    matcher = difflib.SequenceMatcher(a=LINES, b=code.split("\n"), autojunk=False)
    for kind, a1, a2, _b1, _b2 in matcher.get_opcodes():
        if kind != "equal":
            changed |= set(range(a1 + 1, max(a2, a1 + 1) + 1))
    return case.check(changed, code)


async def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("only", nargs="?", default="", help="run cases whose name contains this")
    parser.add_argument("-n", type=int, default=4, help="times to run each case")
    parser.add_argument("--replies", action="store_true", help="print replies that held no operation")
    args = parser.parse_args()
    load_dotenv(".env.local")
    if args.replies:
        logging.basicConfig(level=logging.WARNING, format="       %(message)s")
        logging.getLogger("pablo.brains").setLevel(logging.INFO)

    brain = InferenceBrain()
    cases = [c for c in CASES if args.only in c.name]
    results = await asyncio.gather(*(attempt(brain, c) for c in cases for _ in range(args.n)))
    total = 0
    for i, case in enumerate(cases):
        failures = [r for r in results[i * args.n : (i + 1) * args.n] if r]
        passed = args.n - len(failures)
        total += passed
        print(f"{passed}/{args.n}  {case.name:24} {case.words!r}")
        for reason in sorted(set(failures)):
            print(f"       {failures.count(reason)}x {reason}")
    print(f"\n{total}/{len(cases) * args.n} passed on {brain.fast_model}, with {retries} edits re-issued")


if __name__ == "__main__":
    asyncio.run(main())
