"""A coding agent with tools of its own in the fast brain's place.

It reads and searches the project itself, and hands each file it wants written
to Pablo: the page writes it, it becomes a step of the history like any other
change, and the agent is told what the page drew.
"""

import asyncio

import pytest

from pablo.director import Director
from pablo.ops import Say, Undo, Write, Wrote
from tests.test_director import STARTER, FakeBrain, _until
from tests.test_seen import changed, look

TOP = 'import { Panel } from "./components/Panel";\n\nexport default function Page() {\n  return <Panel />;\n}\n'
PANEL = "export function Panel() {\n  return <button>Go</button>;\n}\n"
SEND = PANEL.replace("Go", "Send")
SHOWS = [changed(text="Send", words=["Go", "Send"])]


class OwnLoop(FakeBrain):
    own_loop = True


@pytest.fixture
async def project():
    """A project's page, with a brain that runs its own loop."""
    brain = OwnLoop()
    sent: list[dict] = []
    spoken: list[str] = []

    async def send(msg):
        sent.append(msg)

    async def speak(text):
        spoken.append(text)

    d = Director(brain, send, speak, starter=STARTER)
    d.settle_s = 0.05
    d.fanout = 1
    d.try_wait_s = 0.5
    d.start()
    await d.on_hello([{"id": "s1", "parent": None, "code": TOP, "label": "Start", "cause": "", "kind": "start"}], "s1", "app/page.tsx", True)
    await d.wait_idle()
    yield d, brain, sent, spoken
    await d.aclose()


def steps(sent):
    return [m for m in sent if m["t"] == "state" and m["kind"] == "edit"]


async def step(sent, n=1):
    """The nth change the director put on screen."""
    for _ in range(500):
        if len(steps(sent)) >= n:
            return steps(sent)[n - 1]
        await asyncio.sleep(0.001)
    raise AssertionError(f"change {n} was not sent")


async def test_a_file_the_agent_wrote_is_a_step_and_it_is_told_what_the_page_drew(project):
    d, brain, sent, _ = project
    told: list[Wrote] = []
    brain.fast_script = [[Write("components/Panel.tsx", PANEL, SEND, told.append)]]
    d.on_typed("make the button say send")
    state = await step(sent)
    # This file stays as it is, and the other file's change rides along, as for any change made elsewhere.
    assert state["code"] == TOP and state["cause"] == "make the button say send"
    assert state["side"] == {"path": "components/Panel.tsx", "before": PANEL, "code": SEND}
    assert told == []  # not before the page has said what it drew
    d.on_result(state["id"], True)
    await d.on_seen(look(SHOWS, id=state["id"], since="s1"))
    await d.wait_idle()
    (wrote,) = told
    assert wrote.ok and wrote.changed and "Send" in wrote.text
    assert d.turns.elsewhere(d.turns.latest())


async def test_a_change_to_the_file_on_screen_is_an_ordinary_step(project):
    d, brain, sent, _ = project
    told: list[Wrote] = []
    new = TOP.replace("<Panel />", "<main><Panel /></main>")
    brain.fast_script = [[Write("app/page.tsx", TOP, new, told.append)]]
    d.on_typed("wrap it in a main")
    state = await step(sent)
    assert state["code"] == new and "side" not in state
    d.on_result(state["id"], True)
    await d.on_seen(look(SHOWS, id=state["id"], since="s1"))
    await d.wait_idle()
    assert told[0].ok and d.doc.head.code == new


async def test_a_change_that_draws_nothing_stays_and_the_agent_is_told_so(project):
    """It may be the first half of a change that takes two files. The agent goes on from it."""
    d, brain, sent, _ = project
    told: list[Wrote] = []
    quiet = PANEL.replace("<button>", '<button className="wide">')
    brain.fast_script = [[Write("components/Panel.tsx", PANEL, quiet, told.append)]]
    d.on_typed("make the button wide")
    state = await step(sent)
    d.on_result(state["id"], True)
    await d.on_seen(look([], id=state["id"], since="s1"))
    await d.wait_idle()
    (wrote,) = told
    assert wrote.ok and not wrote.changed and "nothing" in wrote.text.lower()
    assert state["id"] in d.doc.states


async def test_a_change_that_breaks_the_page_is_taken_back_and_the_agent_is_told_why(project):
    d, brain, sent, _ = project
    told: list[Wrote] = []
    brain.fast_script = [[Write("components/Panel.tsx", PANEL, "export function Panel() {", told.append)]]
    d.on_typed("make the button say send")
    state = await step(sent)
    d.on_result(state["id"], False, "Unexpected end of file")
    await d.wait_idle()
    (wrote,) = told
    assert not wrote.ok and "Unexpected end of file" in wrote.text
    assert state["id"] not in d.doc.states
    # The agent is the one that puts it right: no repair is asked of another model.
    assert brain.kinds() == ["fast"]


async def test_the_agent_is_not_left_waiting_when_the_page_says_nothing(project):
    d, brain, sent, _ = project
    d.try_wait_s = 0.05
    told: list[Wrote] = []
    brain.fast_script = [[Write("components/Panel.tsx", PANEL, SEND, told.append)]]
    d.on_typed("make the button say send")
    await step(sent)
    await d.wait_idle()
    # The step stands: the page wrote it, for all Pablo knows.
    assert told == [Wrote(True, True, "")]


async def test_each_file_it_writes_is_told_apart_and_all_of_them_are_one_step(project):
    d, brain, sent, _ = project
    told: list[Wrote] = []
    wide = PANEL.replace("<button>", '<button className="wide">')
    brain.fast_script = [[Write("components/Panel.tsx", PANEL, wide, told.append), Write("app/styles.css", "", ".wide { width: 100% }\n", told.append)]]
    d.on_typed("make the button wide")
    first = await step(sent)
    assert len(steps(sent)) == 1  # the second waits for the page's word on the first
    d.on_result(first["id"], True)
    await d.on_seen(look([], id=first["id"], since="s1"))
    second = await step(sent, 2)
    # More of the same instruction: it takes the first one's place, where the first one stood.
    assert second["side"]["path"] == "app/styles.css" and second["replaces"] == first["id"] and second["parent"] == "s1"
    d.on_result(second["id"], True)
    await d.on_seen(look(SHOWS, id=second["id"], since=first["id"]))
    await d.wait_idle()
    assert [w.changed for w in told] == [False, True]
    assert first["id"] not in d.doc.states and d.doc.base.id == second["id"] and d.doc.base.parent == "s1"
    (turn,) = d._record()
    assert [deed.id for deed in turn.deeds if deed.kind == "changed"] == [second["id"]]


async def test_a_change_to_this_file_and_to_another_is_one_step_and_one_undo(project):
    d, brain, sent, _ = project
    told: list[Wrote] = []
    main = TOP.replace("<Panel />", "<main><Panel /></main>")
    brain.fast_script = [[Write("app/page.tsx", TOP, main, told.append), Write("components/Panel.tsx", PANEL, SEND, told.append)], [Undo("last")]]
    d.on_typed("wrap it in a main and make the button say send")
    first = await step(sent)
    assert first["code"] == main and "side" not in first
    d.on_result(first["id"], True)
    await d.on_seen(look([changed(text="Go", tag="main", key="1", box={"width": [240, 800]})], id=first["id"], since="s1"))
    second = await step(sent, 2)
    assert second["code"] == main and second["side"]["path"] == "components/Panel.tsx" and second["replaces"] == first["id"]
    d.on_result(second["id"], True)
    await d.on_seen(look(SHOWS, id=second["id"], since=first["id"]))
    await d.wait_idle()
    # What the page measured for the first part is still told.
    (turn,) = d._record()
    (deed,) = [deed for deed in turn.deeds if deed.kind == "changed"]
    assert "<main>" in deed.effect.text and "Send" in deed.effect.text and deed.path == "components/Panel.tsx"
    d.on_typed("no, undo that")
    for _ in range(500):
        jumps = [m for m in sent if m["t"] == "state" and m["kind"] == "jump"]
        if jumps:
            break
        await asyncio.sleep(0.001)
    (back,) = jumps
    # Both files go back: this one by its text, the other by the page, which puts it as it was at that state.
    assert back["code"] == TOP and d.doc.base.id == back["id"]


async def test_a_second_part_the_page_could_not_draw_leaves_the_first_part_standing(project):
    d, brain, sent, _ = project
    told: list[Wrote] = []
    main = TOP.replace("<Panel />", "<main><Panel /></main>")
    brain.fast_script = [[Write("app/page.tsx", TOP, main, told.append), Write("components/Panel.tsx", PANEL, "export function Panel() {", told.append)]]
    d.on_typed("wrap it in a main and make the button say send")
    first = await step(sent)
    d.on_result(first["id"], True)
    await d.on_seen(look([changed(text="Go", tag="main")], id=first["id"], since="s1"))
    second = await step(sent, 2)
    d.on_result(second["id"], False, "Unexpected end of file")
    await d.wait_idle()
    assert [w.ok for w in told] == [True, False]
    assert d.doc.base.id == first["id"] and second["id"] not in d.doc.states
    (turn,) = d._record()
    assert [deed.id for deed in turn.deeds if deed.kind == "changed" and not deed.gone] == [first["id"]]


async def test_a_turn_the_agent_worked_on_itself_gets_no_second_look(project):
    """It was told the change drew nothing and went on, or stopped: another model going over it would be a second cook."""
    d, brain, sent, _ = project
    told: list[Wrote] = []
    brain.fast_script = [[Write("components/Panel.tsx", PANEL, PANEL + "\n", told.append), Say("I could not make it wide.")]]
    d.on_typed("make the button wide")
    state = await step(sent)
    d.on_result(state["id"], True)
    await d.on_seen(look([], id=state["id"], since="s1"))
    await d.wait_idle()
    await asyncio.sleep(0.05)
    assert brain.kinds() == ["fast"]
    assert [m["text"] for m in sent if m["t"] == "say"] == ["I could not make it wide."]


async def test_what_the_agent_is_doing_is_shown_while_it_works(project):
    d, brain, sent, _ = project
    await d.working("Reading components/Panel.tsx")
    assert await _until(sent, "activity") == {"t": "activity", "status": "building", "detail": "Reading components/Panel.tsx"}


async def test_words_sent_on_purpose_that_come_to_nothing_are_answered_and_not_gone_over_by_another_model(project):
    """The agent has its own loop and has had its say. The designer is told nothing was changed."""
    d, brain, sent, _ = project
    brain.fast_script = [[]]
    d.on_typed("did you fix it?")
    await _until(sent, "cant")
    await d.wait_idle()
    assert brain.kinds() == ["fast"]
    (cant,) = [m for m in sent if m["t"] == "cant"]
    assert "Tried" not in cant["text"]


async def test_taking_back_the_change_on_screen_works_when_it_was_made_in_another_file(project):
    """The file on screen never changed, so there is nothing in it to put into reverse: it is a step back."""
    d, brain, sent, _ = project
    brain.fast_script = [[Write("components/Panel.tsx", PANEL, SEND, lambda wrote: None)], [Undo("last")]]
    d.on_typed("make the button say send")
    state = await step(sent)
    d.on_result(state["id"], True)
    await d.on_seen(look(SHOWS, id=state["id"], since="s1"))
    await d.wait_idle()
    d.on_typed("no, undo that")
    for _ in range(500):
        jumps = [m for m in sent if m["t"] == "state" and m["kind"] == "jump"]
        if jumps:
            break
        await asyncio.sleep(0.001)
    (back,) = jumps
    assert back["code"] == TOP and d.doc.base.id == back["id"]
    await d.wait_idle()
    assert [m for m in sent if m["t"] == "cant"] == []


async def test_a_session_picked_up_again_knows_which_file_each_change_was_made_in():
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    d = Director(OwnLoop(), send, None, starter=STARTER)
    d.start()
    states = [
        {"id": "s1", "parent": None, "code": TOP, "label": "Start", "cause": "", "kind": "start"},
        {"id": "s2", "parent": "s1", "code": TOP, "label": "Say send", "cause": "make the button say send", "kind": "edit",
         "side": {"path": "components/Panel.tsx", "before": PANEL, "code": SEND}},
    ]  # fmt: skip
    await d.on_hello(states, "s2", "app/page.tsx", True)
    (turn,) = d._record()
    assert [deed.path for deed in turn.deeds] == ["components/Panel.tsx"]
    assert "s2" in d._side
    await d.aclose()
