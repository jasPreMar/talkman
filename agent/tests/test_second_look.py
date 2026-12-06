"""Noticing that what was done did not do what was asked, and looking again."""

import asyncio

import pytest

from pablo.director import Director
from pablo.ops import Done, Edit, Fine, OpParser, Rethink, Say
from pablo.seen import NOTHING, Effect
from pablo.turns import WAITING, Turns, render
from tests.test_brains import server  # noqa: F401
from tests.test_director import STARTER, FakeBrain, swap
from tests.test_seen import changed, look

# -- telling that a turn went wrong -------------------------------------------------


def test_a_turn_whose_change_showed_is_not_in_trouble():
    turns = Turns()
    turns.changed("s2", "Send")
    n = turns.heard("make it say send", "acted")
    turns.seen("s2", Effect(True, 'Now shows "Send".'))
    assert turns.trouble(n) is None


def test_a_turn_is_not_judged_before_the_page_has_measured_it():
    turns = Turns()
    turns.changed("s2", "Send")
    n = turns.heard("make it say send", "acted")
    assert turns.trouble(n) == WAITING


def test_a_change_that_drew_nothing_is_not_trouble_by_that_alone():
    """It may be a tooltip, or what a click does, and be all that was asked. That takes judging."""
    turns = Turns()
    turns.changed("s2", "Wider card")
    n = turns.heard("make it wider", "acted")
    turns.seen("s2", Effect(False, NOTHING))
    assert turns.trouble(n) is None and turns.measured(n) == [("s2", "Wider card", NOTHING)]


def test_only_the_last_state_of_a_turn_is_judged_by_what_it_showed():
    turns = Turns()
    turns.changed("s2", "A")
    turns.changed("s3", "B")
    n = turns.heard("a or b", "acted")
    turns.seen("s2", Effect(False, NOTHING))
    turns.seen("s3", Effect(True, "Changed."))
    assert turns.trouble(n) is None


def test_an_edit_that_could_not_be_applied_is_trouble():
    turns = Turns()
    turns.failed("Wider card", "line 3 does not contain w-72")
    n = turns.heard("make it wider", "answered, nothing done")
    assert turns.trouble(n) == 'the edit "Wider card" could not be applied: line 3 does not contain w-72'


def test_an_edit_that_left_the_file_as_it_was_is_trouble():
    turns = Turns()
    turns.nothing('"Blue" changed nothing in the file')
    n = turns.heard("make it blue", "answered, nothing done")
    assert turns.trouble(n) == '"Blue" changed nothing in the file'


def test_an_answer_that_came_to_nothing_is_trouble():
    turns = Turns()
    n = turns.heard("make it blue", "answered, nothing done")
    assert turns.trouble(n) == "the answer came to nothing"


def test_judging_there_was_nothing_to_do_is_not_trouble():
    turns = Turns()
    assert turns.trouble(turns.heard("hmm let me think", "nothing to do")) is None
    turns.said("It says Go.")
    assert turns.trouble(turns.heard("what does it say", "acted")) is None


def test_a_state_that_did_not_draw_and_was_not_repaired_is_trouble():
    turns = Turns()
    turns.changed("s2", "Menu")
    n = turns.heard("add a menu", "acted")
    turns.dropped("s2", "Unexpected token")
    assert turns.trouble(n) == '"Menu" did not draw: Unexpected token'
    turns.changed("s3", "Menu", after="s2")
    assert turns.trouble(n) == WAITING
    turns.seen("s3", Effect(True, "Added <nav>."))
    assert turns.trouble(n) is None


def test_what_is_done_on_a_second_look_goes_with_the_turn_it_is_about():
    turns = Turns()
    turns.changed("s2", "Wider card")
    n = turns.heard("make it wider", "acted")
    turns.heard("hmm", "nothing to do")
    turns.note("looked again", to=n)
    turns.changed("s3", "Card 800 wide", to=n)
    assert render(turns.recent()).startswith(
        "designer: make it wider\n"
        'pablo: made s2 "Wider card". On screen: not measured.\n'
        "pablo: looked again\n"
        'pablo: made s3 "Card 800 wide". On screen: not measured.\n'
        "designer: hmm"
    )
    assert turns.turn_of("s3") == n and turns.words(n) == "make it wider" and turns.latest() == n + 1


# -- the operations of a second look ---------------------------------------------------


def test_done_fine_and_rethink_are_read():
    parser = OpParser()
    assert parser.feed("<done/>") == [Done()]
    assert parser.feed("<fine/>") == [Fine()]
    assert parser.feed("<rethink>The card stayed 287 wide.</rethink>") == [Rethink("The card stayed 287 wide.")]


def test_a_note_is_not_trouble():
    turns = Turns()
    turns.note("played the session back from its first state")
    assert turns.trouble(turns.heard("play it back", "acted")) is None


# -- the edit loop looks again --------------------------------------------------------

WIDE = "<button class='w'>Go</button>\n"
SHOWS = [changed(box={"width": [84, 800]})]


@pytest.fixture
async def again():
    brain = FakeBrain()
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    d = Director(brain, send, None, starter=STARTER)
    d.settle_s = 0.05
    d.fanout = 1
    d.try_wait_s = 0.5
    # These are about what happens once a change is on screen. Drawing it out of sight first is in test_check_first.py.
    d.check_first = False
    d.start()
    await d.on_hello([], None, can_try=True)
    await d.wait_idle()

    async def say(words, *script):
        brain.fast_script = [list(script)]
        d.on_final(words)
        await d.wait_idle()

    async def tried(changes=SHOWS, **over):
        """The page's answer to the latest request to try an edit out of sight."""
        for _ in range(500):
            asked = [m for m in sent if m["t"] == "try"]
            if asked and not asked[-1].get("answered"):
                break
            await asyncio.sleep(0.001)
        else:
            raise AssertionError("no edit was sent to be tried")
        asked[-1]["answered"] = True
        d.on_tried({"n": asked[-1]["n"], "ok": True, **look(changes, id="try", since="base"), **over})
        # Until the second look ends, or has another edit for the page to try.
        for _ in range(2000):
            if d.looked() or any(m["t"] == "try" and not m.get("answered") for m in sent):
                break
            await asyncio.sleep(0.001)
        if d.looked():
            await d.wait_idle()
        return asked[-1]

    yield d, brain, sent, say, tried
    await d.aclose()


def of(sent, kind):
    return [m for m in sent if m["t"] == kind]


NOT_WIDE = "It was asked to be wide, and nothing in view changed."


async def a_change_that_shows_nothing(d, say):
    """A change the page measures as drawing nothing, which the judge says is not what was asked."""
    d.brain.judge_script = [[Rethink(NOT_WIDE)]]
    await say("make it wide", swap("<button>", "<button class='w'>", "Wide"))
    await d.on_seen(look([]))


async def test_a_change_that_went_well_is_left_alone(again):
    d, brain, sent, say, tried = again
    await say("make it say send", swap("Go", "Send"))
    await d.on_seen(look([changed(text="Send", words=["Go", "Send"])]))
    await d.wait_looked()
    assert "rethink" not in brain.kinds()


async def test_a_change_that_showed_nothing_is_looked_at_again_with_what_was_measured(again):
    d, brain, sent, say, tried = again
    brain.rethink_script = [[Fine()]]
    await a_change_that_shows_nothing(d, say)
    await d.wait_looked()
    kind, ctx, trouble, tries = brain.calls[-1]
    assert (kind, ctx.new, ctx.code, tries) == ("rethink", "make it wide", WIDE, [])
    assert trouble == NOT_WIDE
    assert 'pablo: made s2 "Wide". On screen: Nothing in view changed.' in render(ctx.turns)


async def test_an_edit_on_a_second_look_is_tried_out_of_sight_and_shown_only_when_called_done(again):
    d, brain, sent, say, tried = again
    brain.rethink_script = [[Edit("800 wide", [("class='w'", "style='width:800px'")])], [Done()]]
    await a_change_that_shows_nothing(d, say)
    asked = await tried()
    # The edit went to the page to be measured, and not to the screen.
    assert (asked["base"], asked["code"]) == (WIDE, "<button style='width:800px'>Go</button>\n")
    # Asked again, the model was shown what its edit would do.
    _, _, _, tries = brain.calls[-1]
    assert [(t.label, t.text) for t in tries] == [("800 wide", '<button> "Send": width 84 → 800.')]
    state = of(sent, "state")[-1]
    assert (state["id"], state["label"], state["code"], state["cause"]) == (
        "s3",
        "800 wide",
        "<button style='width:800px'>Go</button>\n",
        "make it wide",
    )
    assert render(d.turns.recent()).endswith('pablo: looked again\npablo: made s3 "800 wide". On screen: not measured.')


async def test_a_second_try_starts_from_what_is_on_screen_and_not_from_the_first(again):
    d, brain, sent, say, tried = again
    brain.rethink_script = [
        [Edit("First", [("class='w'", "class='x'")])],
        [Edit("Second", [("class='w'", "class='y'")])],
        [Done()],
    ]
    await a_change_that_shows_nothing(d, say)
    await tried([])
    second = await tried()
    assert second["code"] == "<button class='y'>Go</button>\n"
    _, _, _, tries = brain.calls[-1]
    # A try that would draw the same is given with what it changes in the file, which is all there is to go by.
    assert [(t.label, t.text) for t in tries] == [
        ("First", f"{NOTHING} In the file: took out `<button class='w'>Go</button>`; put in `<button class='x'>Go</button>`."),
        ("Second", '<button> "Send": width 84 → 800.'),
    ]
    assert of(sent, "state")[-1]["label"] == "Second"


async def test_when_what_is_on_screen_is_already_right_nothing_is_changed(again):
    d, brain, sent, say, tried = again
    brain.rethink_script = [[Fine()]]
    await a_change_that_shows_nothing(d, say)
    await d.wait_looked()
    assert len(of(sent, "state")) == 2 and not of(sent, "try") and not of(sent, "say")
    assert render(d.turns.recent()).endswith("pablo: looked again, and what is on screen does what was asked")


async def test_what_cannot_be_done_is_said(again):
    d, brain, sent, say, tried = again
    brain.rethink_script = [[Say("A button cannot be wider than its card.")]]
    await a_change_that_shows_nothing(d, say)
    await d.wait_looked()
    assert of(sent, "say")[-1]["text"] == "A button cannot be wider than its card."
    assert len(of(sent, "state")) == 2


async def test_an_edit_that_does_not_fit_the_file_or_does_not_draw_is_told_to_the_model(again):
    d, brain, sent, say, tried = again
    brain.rethink_script = [
        [Edit("Missing", [("not in the file", "x")])],
        [Edit("Broken", [("class='w'", "class=")])],
        [Fine()],
    ]
    await a_change_that_shows_nothing(d, say)
    await tried(ok=False, error="SyntaxError: Unexpected token (1:15)")
    _, _, _, tries = brain.calls[-1]
    assert tries[0].label == "Missing" and tries[0].text.startswith("could not be applied: ")
    assert (tries[1].label, tries[1].text) == ("Broken", "did not draw: SyntaxError: Unexpected token (1:15)")
    assert len(of(sent, "try")) == 1


async def test_after_a_few_tries_it_stops_and_says_so(again):
    d, brain, sent, say, tried = again
    # The first answer could not be applied at all, so the designer has nothing on screen for their words.
    brain.retry_script = [[swap("Nope", "Still nope", "Wide")]]
    brain.rethink_script = [[Edit(f"Try {n}", [("<button>", f"<button class='w{n}'>")])] for n in range(9)]
    await say("make it wide", swap("Missing", "x", "Wide"))
    for _ in range(3):
        await tried([])
    # Each edit is tried, and the model is asked once more whether the last one is right.
    assert brain.kinds().count("rethink") == 4 and len(of(sent, "try")) == 3
    assert len(of(sent, "state")) == 1
    assert of(sent, "drop")[-1]["label"] == "Make it wide"
    assert "pablo: looked again and tried 3 edits out of sight; none did what was asked" in render(d.turns.recent())


async def test_a_fix_is_not_shown_when_the_design_has_moved_on_meanwhile(again):
    d, brain, sent, say, tried = again
    brain.rethink_script = [[Edit("800 wide", [("class='w'", "style='width:800px'")])], [Done()]]
    await a_change_that_shows_nothing(d, say)
    for _ in range(500):
        if of(sent, "try"):
            break
        await asyncio.sleep(0.001)
    # While the edit is being tried, the designer says something else and it is done.
    await say("make it say send", swap("Go", "Send"))
    await tried()
    assert [s["label"] for s in of(sent, "state")][1:] == ["Wide", "Send"]


async def test_a_turn_is_looked_at_again_once(again):
    d, brain, sent, say, tried = again
    brain.rethink_script = [[Edit("800 wide", [("class='w'", "style='width:800px'")])], [Done()], [Fine()]]
    await a_change_that_shows_nothing(d, say)
    await tried()
    # The fix is measured too, and whatever it showed, the turn is not gone over again.
    await d.on_seen(look([], id="s3", since="s2"))
    await d.wait_looked()
    assert brain.kinds().count("rethink") == 2


async def test_an_edit_that_could_not_be_applied_is_looked_at_again(again):
    d, brain, sent, say, tried = again
    brain.retry_script = [[swap("Nope", "Still nope", "Send label")]]
    brain.rethink_script = [[Fine()]]
    await say("make it say send", swap("Missing", "Send", "Send label"))
    await d.wait_looked()
    assert brain.calls[-1][0] == "rethink" and brain.calls[-1][2].startswith('the edit "Send label" could not be applied: ')


async def test_nothing_is_looked_at_again_where_the_page_cannot_try_an_edit_out_of_sight(again):
    d, brain, sent, say, tried = again
    d.can_try = False
    await a_change_that_shows_nothing(d, say)
    await d.wait_looked()
    assert "rethink" not in brain.kinds()


async def test_a_page_that_never_answers_a_try_ends_the_second_look(again):
    d, brain, sent, say, tried = again
    d.try_wait_s = 0.02
    brain.rethink_script = [[Edit("800 wide", [("class='w'", "style='width:800px'")])], [Done()]]
    await a_change_that_shows_nothing(d, say)
    await d.wait_looked()
    assert len(of(sent, "state")) == 2 and brain.kinds().count("rethink") == 1


async def test_the_designer_is_shown_that_pablo_is_looking_again_and_when_it_stops(again):
    d, brain, sent, say, tried = again
    brain.rethink_script = [[Fine()]]
    await a_change_that_shows_nothing(d, say)
    await d.wait_looked()
    statuses = [m["status"] for m in of(sent, "activity")]
    assert statuses[-2:] == ["checking", "idle"]


# -- the designer says it did not work ----------------------------------------------------


async def test_the_fast_brain_can_hand_a_change_that_failed_to_a_second_look(again):
    d, brain, sent, say, tried = again
    await say("make it say send", swap("Go", "Send"))
    await d.on_seen(look([changed(text="Send", words=["Go", "Send"])]))
    brain.rethink_script = [[Fine()]]
    await say("no, that is not what i meant", Rethink("The label should read Submit, and it reads Send."))
    await d.wait_looked()
    kind, ctx, trouble, tries = brain.calls[-1]
    assert (kind, trouble) == ("rethink", "The label should read Submit, and it reads Send.")
    assert ctx.new == "no, that is not what i meant"


async def test_where_nothing_can_be_tried_out_of_sight_a_handed_over_change_goes_to_the_builder(again):
    d, brain, sent, say, tried = again
    d.can_try = False
    brain.slow_script = [[]]
    await say("no, that is not what i meant", Rethink("The label should read Submit."))
    assert brain.kinds() == ["fast", "slow"] and brain.calls[-1][2] == "The label should read Submit."


# -- what the stronger model is given ---------------------------------------------------


def test_a_second_look_is_given_the_trouble_and_what_its_tries_measured():
    from pablo.director import BrainContext, Try
    from pablo.prompts import render_context, systems

    ctx = BrainContext("<button>Go</button>\n", "s2", [], "", "make it wide")
    first = render_context(ctx, trouble='"Wide" was made, and the page measured: Nothing in view changed.', tries=[])
    assert '<trouble>"Wide" was made, and the page measured: Nothing in view changed.</trouble>' in first
    assert "<tries>" not in first
    later = render_context(ctx, trouble="x", tries=[Try("800 wide", '<button> "Go": width 84 → 800.'), Try("Missing", "could not be applied: no such text")])
    assert '<tries>\n1. "800 wide": <button> "Go": width 84 → 800.\n2. "Missing": could not be applied: no such text\n</tries>' in later
    system = systems(ctx).rethink
    for tag in ("<file>", "<screen>", "<turns>", "<new>", "<trouble>", "<tries>", "<done/>", "<fine/>", "<say>", "<edit"):
        assert tag in system


async def test_a_second_look_asks_the_slower_model_and_is_recorded(server, monkeypatch, tmp_path):  # noqa: F811
    from pablo.brains import InferenceBrain
    from pablo.director import BrainContext, Try
    from pablo.trace import Trace, load

    url, seen_requests = server
    monkeypatch.setenv("PABLO_LOCAL_URL", url)
    brain = InferenceBrain(fast_model="local:quick", slow_model="local:strong", trace=Trace(tmp_path / "t.jsonl"))
    ctx = BrainContext("<button>Go</button>\n", "s2", [], "", "make it wide")
    [_ async for _ in brain.rethink(ctx, "it showed nothing", [Try("800 wide", "Nothing in view changed.")])]
    ask = next(e for e in load(tmp_path / "t.jsonl") if e["e"] == "ask")
    assert (ask["brain"], ask["model"], ask["trouble"]) == ("rethink", "local:strong", "it showed nothing")
    assert ask["tries"] == [{"label": "800 wide", "text": "Nothing in view changed."}]


async def test_a_hidden_canvas_that_fails_is_not_blamed_on_the_edit(again):
    d, brain, sent, say, tried = again
    brain.rethink_script = [[Edit("800 wide", [("class='w'", "style='width:800px'")])], [Done()]]
    await a_change_that_shows_nothing(d, say)
    await tried(ok=False, broken=True, error="The hidden canvas did not say what it drew.")
    assert brain.kinds().count("rethink") == 1 and len(of(sent, "state")) == 2
    assert not of(sent, "drop")


# -- on a project's own page, where nothing can be drawn out of sight --------------------


@pytest.fixture
async def project(again):
    d, brain, sent, say, tried = again
    d.can_try = False
    d.project = "components/Card.jsx"

    async def shown(changes=SHOWS, ok=True, error=None):
        """The page's word on the latest try: whether it drew, and what it measured."""
        for _ in range(500):
            states = [m for m in of(sent, "state") if "since" in m and not m.get("answered")]
            if states:
                break
            await asyncio.sleep(0.001)
        else:
            raise AssertionError("no try was put on screen")
        state = states[-1]
        state["answered"] = True
        d.on_result(state["id"], ok, error)
        if ok and changes is not None:
            await d.on_seen(look(changes, id=state["id"], since=state["since"]))
        for _ in range(3000):
            if d.looked() or any("since" in m and not m.get("answered") for m in of(sent, "state")):
                break
            await asyncio.sleep(0.001)
        if d.looked():
            await d.wait_idle()
        return state

    return d, brain, sent, say, shown


async def test_on_a_project_a_try_is_a_step_on_screen_measured_from_the_state_before_it(project):
    d, brain, sent, say, shown = project
    brain.rethink_script = [[Edit("800 wide", [("class='w'", "style='width:800px'")])], [Done()]]
    await a_change_that_shows_nothing(d, say)
    state = await shown()
    assert not of(sent, "try")
    assert (state["id"], state["label"], state["code"], state["since"], state.get("replaces")) == (
        "s3",
        "800 wide",
        "<button style='width:800px'>Go</button>\n",
        "s2",
        None,
    )
    _, _, _, tries = brain.calls[-1]
    assert [(t.label, t.text) for t in tries] == [("800 wide", '<button> "Send": width 84 → 800.')]
    # Called done, it stays: nothing more is sent.
    assert [s["id"] for s in of(sent, "state")] == ["s1", "s2", "s3"]
    assert render(d.turns.recent()).endswith('pablo: looked again\npablo: made s3 "800 wide". On screen: <button> "Send": width 84 → 800.')


async def test_on_a_project_a_second_try_takes_the_place_of_the_first_and_starts_from_the_same_file(project):
    d, brain, sent, say, shown = project
    brain.rethink_script = [
        [Edit("First", [("class='w'", "class='x'")])],
        [Edit("Second", [("class='w'", "class='y'")])],
        [Done()],
    ]
    await a_change_that_shows_nothing(d, say)
    await shown([])
    second = await shown()
    assert (second["code"], second["since"], second["replaces"]) == ("<button class='y'>Go</button>\n", "s2", "s3")
    assert d.doc.order == ["s1", "s2", "s4"] and d.doc.states["s4"].parent == "s2"
    assert 'made s3 "First"' not in render(d.turns.recent())


async def test_on_a_project_a_try_that_was_not_right_is_taken_back(project):
    d, brain, sent, say, shown = project
    brain.rethink_script = [[Edit("First", [("class='w'", "class='x'")])], [Say("It cannot be made wider here.")]]
    await a_change_that_shows_nothing(d, say)
    await shown([])
    back = of(sent, "state")[-1]
    assert (back["kind"], back["code"], back["parent"]) == ("jump", WIDE, "s2")
    assert of(sent, "say")[-1]["text"] == "It cannot be made wider here."
    assert 'pablo: made s3 "First", which is gone: taken back, it did not do what was asked' in render(d.turns.recent())
    # Taking it back is not news to the designer.
    await d.on_seen(look(SHOWS, id=back["id"], since="s3"))
    assert [m["id"] for m in of(sent, "effect")] == ["s2", "s3"]


async def test_on_a_project_a_try_that_does_not_draw_is_told_to_the_model_and_not_repaired(project):
    d, brain, sent, say, shown = project
    brain.rethink_script = [[Edit("Broken", [("class='w'", "class=")])], [Fine()]]
    await a_change_that_shows_nothing(d, say)
    await shown(ok=False, error="Unexpected token (1:15)")
    _, _, _, tries = brain.calls[-1]
    assert [(t.label, t.text) for t in tries] == [("Broken", "did not draw: Unexpected token (1:15)")]
    assert "repair" not in brain.kinds() and d.doc.order == ["s1", "s2"]
    # The page never showed it, so there is nothing to take back.
    assert [s["kind"] for s in of(sent, "state")] == ["start", "edit", "edit"]


async def test_on_a_project_a_try_that_does_not_draw_leaves_the_one_before_it_on_screen(project):
    d, brain, sent, say, shown = project
    brain.rethink_script = [
        [Edit("First", [("class='w'", "class='x'")])],
        [Edit("Broken", [("class='w'", "class=")])],
        [Edit("Third", [("class='w'", "style='width:800px'")])],
        [Done()],
    ]
    await a_change_that_shows_nothing(d, say)
    await shown([])
    await shown(ok=False, error="Unexpected token (1:15)")
    # The page still shows the first try, and so does the history: the third takes its place.
    third = await shown()
    assert (third["id"], third["replaces"], third["since"]) == ("s5", "s3", "s2")
    assert d.doc.order == ["s1", "s2", "s5"] and d.doc.head.label == "Third"


async def test_on_a_project_a_page_that_does_not_measure_a_try_has_it_taken_back(project):
    d, brain, sent, say, shown = project
    d.try_wait_s = 0.02
    brain.rethink_script = [[Edit("First", [("class='w'", "class='x'")])], [Done()]]
    await a_change_that_shows_nothing(d, say)
    await shown(None)
    assert of(sent, "state")[-1]["kind"] == "jump" and brain.kinds().count("rethink") == 1


async def test_on_a_project_words_said_during_a_second_look_wait_for_it(project):
    d, brain, sent, say, shown = project
    brain.rethink_script = [[Edit("800 wide", [("class='w'", "style='width:800px'")])], [Done()]]
    await a_change_that_shows_nothing(d, say)
    for _ in range(500):
        if any("since" in m for m in of(sent, "state")):
            break
        await asyncio.sleep(0.001)
    brain.fast_script = [[swap("Go", "Send", "Says send")]]
    d.on_final("make it say send")
    await asyncio.sleep(0.05)
    assert "Says send" not in [s["label"] for s in of(sent, "state")]
    await shown()
    await d.wait_idle()
    # It is then made on top of the fix.
    assert of(sent, "state")[-1]["code"] == "<button style='width:800px'>Send</button>\n"


async def test_on_a_project_nothing_is_tried_when_what_is_on_screen_is_already_right(project):
    d, brain, sent, say, shown = project
    brain.rethink_script = [[Fine()]]
    await a_change_that_shows_nothing(d, say)
    await d.wait_looked()
    assert len(of(sent, "state")) == 2 and brain.kinds().count("rethink") == 1


async def test_a_change_made_in_another_file_is_not_gone_over_in_this_one(project):
    """A second look works on the file in hand. What went wrong in another file is not put right from here."""
    d, brain, sent, say, shown = project
    d.turns.changed("s2", "Rounder button", path="components/Button.jsx")
    turn = d.turns.heard("make the button rounder", "acted")
    d.turns.seen("s2", Effect(False, NOTHING))
    d._check(turn)
    await d.wait_looked()
    assert "rethink" not in brain.kinds()


async def test_an_edit_that_was_already_tried_is_not_tried_again(again):
    d, brain, sent, say, tried = again
    same = Edit("Titled", [("class='w'", "class='w' title='Go'")])
    brain.rethink_script = [[same], [same], [Done()]]
    await a_change_that_shows_nothing(d, say)
    await tried([changed(attrs={"title": ["", "Go"]})])
    assert len(of(sent, "try")) == 1
    _, _, _, tries = brain.calls[-1]
    assert tries[1].text == "is the same edit as try 1, and would measure the same"
    # What the first try measured still stands, so it can be called done.
    assert of(sent, "state")[-1]["code"] == "<button class='w' title='Go'>Go</button>\n"


def test_a_second_look_is_told_how_to_read_a_try_that_changes_something_not_drawn():
    from pablo.prompts import RETHINK_SYSTEM

    assert "Changed without showing" in RETHINK_SYSTEM
    assert "the try did not work either" not in RETHINK_SYSTEM


# -- a change that did only part of what it set out to do ----------------------------------


async def test_parts_of_a_change_that_left_the_file_as_it_was_are_kept_as_that(again):
    """The model wrote four changes and named the step for all of them. Three did nothing."""
    from pablo.ops import Patch, Sub

    d, brain, sent, say, tried = again
    d.can_try = False
    await say("grey price, and put the label back", Patch("Grey price, label restored", [Sub(1, "Go", "Go!"), Sub(1, "<button>", "<button>")]))
    assert of(sent, "state")[-1]["code"] == "<button>Go!</button>\n"
    assert render(d.turns.recent()).endswith(
        'pablo: made s2 "Grey price, label restored". On screen: not measured. '
        "In doubt: 1 of its 2 changes changed nothing in the file"
    )


async def test_a_change_that_did_only_part_is_looked_at_again_even_though_it_showed_something(again):
    from pablo.ops import Patch, Sub

    d, brain, sent, say, tried = again
    brain.judge_script = [[Rethink("The label was not put back.")]]
    brain.rethink_script = [[Fine()]]
    await say("grey price, and put the label back", Patch("Grey price, label restored", [Sub(1, "Go", "Go!"), Sub(1, "<button>", "<button>")]))
    await d.on_seen(look([changed(text="Go!", words=["Go", "Go!"])]))
    await d.wait_looked()
    # The judge is shown that part of the step did nothing, and says what that left undone.
    judging = next(call for call in brain.calls if call[0] == "judge")
    assert "In doubt: 1 of its 2 changes changed nothing in the file" in render(judging[1].turns)
    kind, _, trouble, _ = brain.calls[-1]
    assert (kind, trouble) == ("rethink", "The label was not put back.")


async def test_a_search_and_replace_that_replaces_text_with_itself_is_counted_too(again):
    d, brain, sent, say, tried = again
    d.can_try = False
    await say("say send and keep the tag", Edit("Send, tag kept", [("Go", "Send"), ("<button>", "<button>")]))
    assert render(d.turns.recent()).endswith("In doubt: 1 of its 2 changes changed nothing in the file")


def test_after_a_try_the_question_ends_by_saying_what_to_do_with_it():
    """The file a second look is shown never holds its tries. Left at that, a model that has
    just made the right edit sees a file without it and makes it again."""
    from pablo.director import BrainContext, Try
    from pablo.prompts import render_context

    ctx = BrainContext("<button>Go</button>\n", "s2", [], "", "add a bell icon")
    first = render_context(ctx, trouble="x", tries=[])
    assert "<next>" not in first
    later = render_context(ctx, trouble="x", tries=[Try("Bell icon", 'Added <svg> "bell icon".')])
    assert later.rstrip().endswith("</next>")
    assert 'Your last try, "Bell icon", is not in <file>' in later and "<done/>" in later.split("<next>")[1]


# -- a change that belongs to another file of the project ------------------------------------
#
# Where the code is written is not the designer's to know. A change that belongs to another
# file is gone over in that file when it goes wrong, the same as one in the file in hand.

from pablo.ops import Elsewhere  # noqa: E402
from tests.test_director import PANEL, SWAPPED, _until  # noqa: E402

PANEL_PATH = "components/Panel.tsx"


@pytest.fixture
async def other_file(project):
    d, brain, sent, say, shown = project
    d.can_fetch = True

    async def hand_over(path=PANEL_PATH, code=PANEL):
        """The page's answer to the latest request for another file."""
        for _ in range(500):
            asked = [m for m in of(sent, "need") if not m.get("answered")]
            if asked:
                break
            await asyncio.sleep(0.001)
        else:
            raise AssertionError("no file was asked for")
        asked[-1]["answered"] = True
        d.on_file(asked[-1]["n"], path, code)

    return d, brain, sent, shown, hand_over


async def test_a_change_that_came_to_nothing_in_another_file_is_gone_over_there(other_file):
    """The fast brain said where it belongs and then did nothing there. The second look is put to that file."""
    d, brain, sent, shown, hand_over = other_file
    brain.fast_script = [[Elsewhere("Panel", "Their order belongs to Panel.")], []]
    brain.rethink_script = [[Edit("Swapped", [(PANEL, SWAPPED)])], [Done()]]
    d.on_final("swap them")
    await hand_over()
    state = await shown()
    kind, ctx, why, _ = [call for call in brain.calls if call[0] == "rethink"][0]
    assert (ctx.project, ctx.code, ctx.new, why) == (PANEL_PATH, PANEL, "swap them", "the answer came to nothing")
    # The try is a step of this history that changes the other file, and it stays once called done.
    assert state["side"] == {"path": PANEL_PATH, "before": PANEL, "code": SWAPPED}
    assert state["code"] == d.doc.states[state["since"]].code
    assert not of(sent, "cant") and not of(sent, "say")
    assert render(d.turns.recent()).endswith(f'pablo: made {state["id"]} "Swapped" in {PANEL_PATH}. On screen: <button> "Send": width 84 → 800.')


async def test_the_other_file_handing_the_words_on_has_the_slower_model_asked_about_that_file(other_file):
    """As in the file in hand on a project: a fast brain that asks for more thought gets the slower model, there."""
    d, brain, sent, shown, hand_over = other_file
    brain.fast_script = [[Elsewhere("Panel", "x")], [Rethink("The buttons should swap places.")]]
    brain.slow_script = [[Edit("Swapped", [(PANEL, SWAPPED)])]]
    d.on_final("no, the other way round")
    await hand_over()
    await d.wait_idle()
    kind, ctx, brief = [call for call in brain.calls if call[0] == "slow"][0]
    assert (ctx.project, ctx.code, brief) == (PANEL_PATH, PANEL, "The buttons should swap places.")
    assert [m["side"]["code"] for m in of(sent, "state") if m.get("side")] == [SWAPPED]


async def test_a_second_look_follows_a_change_to_the_file_it_belongs_in(other_file):
    """The fast brain did nothing; the second look sees the change belongs to another file, and makes it there."""
    d, brain, sent, shown, hand_over = other_file
    brain.fast_script = [[]]
    brain.rethink_script = [[Elsewhere("Panel", "Their order belongs to Panel.")], [Edit("Swapped", [(PANEL, SWAPPED)])], [Done()]]
    d.on_typed("swap them")
    await hand_over()
    state = await shown()
    looks = [call for call in brain.calls if call[0] == "rethink"]
    assert [call[1].project for call in looks[:2]] == ["components/Card.jsx", PANEL_PATH]
    assert looks[1][1].code == PANEL
    assert state["side"] == {"path": PANEL_PATH, "before": PANEL, "code": SWAPPED}
    assert not of(sent, "cant") and not of(sent, "say")


async def test_a_second_look_that_cannot_get_the_other_file_says_where_the_change_belongs(other_file):
    d, brain, sent, shown, hand_over = other_file
    brain.fast_script = [[]]
    brain.rethink_script = [[Elsewhere("Link", "That is drawn by Link, which comes from a package.")]]
    d.on_typed("make this tighter")
    await hand_over(None, None)
    await d.wait_looked()
    await d.wait_idle()
    assert [m["text"] for m in of(sent, "say")] == ["That is drawn by Link, which comes from a package."]
    assert not of(sent, "cant")


async def test_a_try_in_another_file_that_was_not_right_is_taken_back(other_file):
    d, brain, sent, shown, hand_over = other_file
    brain.fast_script = [[Elsewhere("Panel", "x")], []]
    brain.rethink_script = [[Edit("Swapped", [(PANEL, SWAPPED)])], []]
    d.on_final("swap them")
    await hand_over()
    state = await shown()
    await d.wait_looked()
    last = of(sent, "state")[-1]
    assert (last["kind"], last["id"]) != ("edit", state["id"]) and last["kind"] == "jump"


async def test_a_second_try_in_another_file_starts_from_that_file_as_it_was(other_file):
    d, brain, sent, shown, hand_over = other_file
    other = PANEL.replace("<div>", "<section>").replace("</div>", "</section>")
    brain.fast_script = [[Elsewhere("Panel", "x")], []]
    brain.rethink_script = [[Edit("Section", [(PANEL, other)])], [Edit("Swapped", [(PANEL, SWAPPED)])], [Done()]]
    d.on_final("swap them")
    await hand_over()
    first = await shown([])
    second = await shown()
    assert second["replaces"] == first["id"] and second["since"] == first["since"]
    assert second["side"] == {"path": PANEL_PATH, "before": PANEL, "code": SWAPPED}


async def test_a_change_in_another_file_that_showed_nothing_is_judged_and_gone_over_there(other_file):
    """Made in the other file and measured as drawing nothing: the judge and the second look both work on that file."""
    d, brain, sent, shown, hand_over = other_file
    better = SWAPPED.replace("<div>", "<section>").replace("</div>", "</section>")
    brain.fast_script = [[Elsewhere("Panel", "x")], [Edit("Swapped", [(PANEL, SWAPPED)])]]
    brain.judge_script = [[Rethink("It was asked to swap them, and nothing in view changed.")]]
    brain.rethink_script = [[Edit("Section", [(SWAPPED, better)])], [Done()]]
    d.on_final("swap them")
    await hand_over()
    await d.wait_idle()
    (made,) = [m for m in of(sent, "state") if m.get("side")]
    d.on_result(made["id"], True)
    await d.on_seen(look([], id=made["id"]))
    state = await shown()
    judged = [call for call in brain.calls if call[0] == "judge"][0][1]
    assert (judged.project, judged.code) == (PANEL_PATH, SWAPPED)
    again = [call for call in brain.calls if call[0] == "rethink"][0][1]
    assert (again.project, again.code) == (PANEL_PATH, SWAPPED)
    assert state["side"] == {"path": PANEL_PATH, "before": SWAPPED, "code": better}
