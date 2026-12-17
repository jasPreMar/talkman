"""Undo and redo take the model along: it is told which changes the designer has gone back from,
so that what it believes is on screen is what the designer is looking at."""

import asyncio

import pytest

from talkman.director import Director
from talkman.doc import Doc
from talkman.ops import Ok, Rethink, Show
from talkman.prompts import render_context
from talkman.seen import Effect
from talkman.turns import Turns, caveats, render
from tests.test_director import STARTER, FakeBrain, swap
from tests.test_seen import changed, look

# -- which states are in the design as it stands ----------------------------------------------


def history() -> Doc:
    doc = Doc()
    doc.add("a", "Start", "", "start")
    doc.add("b", "Send", "say send")
    doc.add("c", "Blue", "make it blue")
    return doc


def test_every_state_stands_while_the_designer_is_at_the_latest():
    assert history().standing() == {"s1", "s2", "s3"}


def test_a_state_the_designer_went_back_from_does_not_stand_and_does_again_when_they_go_forward():
    doc = history()
    doc.set_view("s2")
    assert doc.standing() == {"s1", "s2"}
    doc.set_view("s3")
    assert doc.standing() == {"s1", "s2", "s3"}


def test_after_going_on_from_an_earlier_state_what_was_gone_back_from_stays_out():
    doc = history()
    doc.set_view("s2")
    doc.materialize("make it red")
    doc.add("d", "Red", "make it red")
    # s4 is the step back to s2, and s5 the change made from there. s3 is not part of this design.
    assert doc.standing() == {"s1", "s2", "s4", "s5"}


# -- how the record tells it -------------------------------------------------------------------


def test_a_change_that_was_undone_is_told_as_undone_with_what_it_had_done():
    turns = Turns()
    turns.changed("s2", "Blue")
    turns.heard("make it blue", "acted")
    turns.seen("s2", Effect(True, "color #000000 → #0000ff."))
    told = render(turns.recent(standing={"s1"}))
    assert told == (
        "designer: make it blue\n"
        'talkman: made s2 "Blue", which the designer has since undone: it is not in the file or on screen now.'
        " On screen then: color #000000 → #0000ff."
    )
    assert caveats(turns.recent(standing={"s1"})) == {"s2": "undone"}
    assert "undone" not in render(turns.recent(standing={"s1", "s2"}))


# -- the edit loop -----------------------------------------------------------------------------


@pytest.fixture
async def back():
    brain = FakeBrain()
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    d = Director(brain, send, None, starter=STARTER)
    d.settle_s = 0.05
    d.fanout = 1
    d.start()
    await d.on_hello([], None)
    await d.wait_idle()

    async def say(words, *script):
        brain.fast_script = [list(script)]
        d.on_typed(words)
        await d.wait_idle()

    def asked() -> str:
        """The latest question the fast brain was given, as it reads it."""
        ctx = next(call for call in reversed(brain.calls) if call[0] == "fast")[1]
        return render_context(ctx, numbered=True)

    yield d, brain, sent, say, asked
    await d.aclose()


async def two_changes(d, say):
    await say("make it say send", swap("Go", "Send"))
    await d.on_seen(look([changed(text="Send", words=["Go", "Send"])], id="s2", since="s1"))
    await say("make it say submit", swap("Send", "Submit"))
    await d.on_seen(look([changed(text="Submit", words=["Send", "Submit"])], id="s3", since="s2"))


async def test_after_an_undo_the_model_is_told_the_change_is_undone(back):
    d, brain, sent, say, asked = back
    await two_changes(d, say)
    d.on_view("s2")
    await say("hmm")
    question = asked()
    assert "<button>Send</button>" in question
    assert 's3: Submit  (undone)' in question and "s2: Send  (on screen)" in question
    assert 'talkman: made s3 "Submit", which the designer has since undone' in question
    assert 'talkman: made s2 "Send". On screen:' in question


async def test_after_an_undo_the_model_is_told_where_the_designer_is(back):
    d, brain, sent, say, asked = back
    await two_changes(d, say)
    d.on_view("s2")
    await say("hmm")
    assert asked().split("</turns>")[0].rstrip().endswith(
        'now: the designer has gone back to s2 "Send". That is what is in <file> and on screen.'
        " What was made after it is undone, and comes back if they go forward again."
    )


async def test_after_a_redo_the_model_is_told_the_change_is_back(back):
    d, brain, sent, say, asked = back
    await two_changes(d, say)
    d.on_view("s2")
    d.on_view("s3")
    await say("hmm")
    question = asked()
    assert "undone" not in question and "now: the designer" not in question
    assert "<button>Submit</button>" in question and "s3: Submit  (on screen)" in question


async def test_what_was_gone_back_from_stays_undone_after_the_designer_goes_on_from_there(back):
    d, brain, sent, say, asked = back
    await two_changes(d, say)
    d.on_view("s2")
    await say("make it say done", swap("Send", "Done"))
    await say("hmm")
    question = asked()
    assert 'talkman: made s3 "Submit", which the designer has since undone' in question
    assert "now: the designer" not in question
    assert "<button>Done</button>" in question


async def test_going_back_by_asking_marks_what_was_gone_back_from_too(back):
    d, brain, sent, say, asked = back
    await two_changes(d, say)
    await say("go back to send", Show("s2"))
    await say("hmm")
    assert 'talkman: made s3 "Submit", which the designer has since undone' in asked()


async def test_a_change_the_designer_undid_is_not_gone_over_again(back):
    # They have judged it. A fix landing on top of what they went back to would undo their undo.
    d, brain, sent, say, asked = back
    d.can_try = True
    d.check_first = False
    brain.judge_gate = asyncio.Event()
    brain.judge_script = [[Rethink("It was asked to say send and says something else.")]]
    # The page measured that it drew nothing, which is a reason to ask the judge about it.
    await say("make it say send", swap("<button>", "<button class='s'>", "Send"))
    await d.on_seen(look([], id="s2", since="s1"))
    d.on_view("s1")
    brain.judge_gate.set()
    await d.wait_looked()
    await d.wait_idle()
    assert "rethink" not in brain.kinds()
    assert [m["id"] for m in sent if m["t"] == "state"] == ["s1", "s2"]


async def test_a_change_the_designer_kept_is_still_judged_where_there_is_reason_to(back):
    d, brain, sent, say, asked = back
    d.can_try = True
    d.check_first = False
    brain.judge_script = [[Ok()]]
    await say("make it say send", swap("<button>", "<button class='s'>", "Send"))
    await d.on_seen(look([], id="s2", since="s1"))
    await d.wait_looked()
    assert "judge" in brain.kinds()
