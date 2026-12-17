"""Comparing what a turn measurably did with what was asked, and saying so where a name does not."""

import asyncio

import pytest

from talkman.director import BrainContext, Director
from talkman.doc import State
from talkman.ops import Done, Edit, Fine, Ok, OpParser, Rethink
from talkman.prompts import JUDGE_SYSTEM, render_context, render_judging
from talkman.pointing import Target
from talkman.seen import NOTHING, Effect
from talkman.turns import WAITING, Turns, caveats, render
from tests.test_director import STARTER, FakeBrain, swap
from tests.test_seen import changed, look

# -- what is in doubt about a state ---------------------------------------------------


def test_a_doubt_about_a_state_is_kept_with_it_for_the_judge():
    turns = Turns()
    turns.changed("s2", "Grey price, features restored")
    n = turns.heard("grey price not features", "acted")
    turns.doubt("s2", "3 of its 4 changes changed nothing in the file")
    assert turns.trouble(n) == WAITING
    turns.seen("s2", Effect(True, '<span> "$29": color #101828 → #99a1af.'))
    # Something is on screen, so it is for the judge, who is shown the doubt.
    assert turns.trouble(n) is None
    assert render(turns.recent()).endswith(
        'On screen: <span> "$29": color #101828 → #99a1af. In doubt: 3 of its 4 changes changed nothing in the file'
    )


def test_what_a_turn_measured_is_kept_in_full_for_judging():
    turns = Turns()
    turns.changed("s2", "A")
    turns.changed("s3", "B")
    n = turns.heard("a or b", "acted")
    turns.seen("s2", Effect(True, "Short."), "Everything that changed for A.")
    turns.seen("s3", Effect(True, "Short."))
    assert turns.measured(n) == [("s2", "A", "Everything that changed for A."), ("s3", "B", "Short.")]


def test_states_whose_name_is_not_what_happened_are_marked():
    turns = Turns()
    turns.changed("s2", "Wider card")
    turns.changed("s3", "Tooltip")
    turns.changed("s4", "Grey price, features restored")
    turns.changed("s5", "Fine")
    turns.changed("s6", "A try")
    turns.heard("several things", "acted")
    # Drawing nothing is not being wrong: a tooltip draws nothing, and so does what a click does.
    turns.seen("s2", Effect(False, NOTHING))
    turns.seen("s3", Effect(False, f"{NOTHING} Changed without showing: title on <button>.", unseen=True))
    turns.doubt("s4", "the features were not restored")
    turns.seen("s5", Effect(True, "Changed."))
    turns.dropped("s6", "taken back, it did not do what was asked")
    assert caveats(turns.recent()) == {"s4": "in doubt: the features were not restored", "s6": "taken back"}


def test_the_list_of_states_says_where_a_name_is_not_what_happened():
    turns = Turns()
    turns.changed("s2", "Wider card")
    turns.heard("make it wider", "acted")
    turns.doubt("s2", "its width did not change")
    states = [State("s1", None, "x", "Start", "", "start"), State("s2", "s1", "x", "Wider card", "make it wider", "edit")]
    text = render_context(BrainContext("x", "s2", states, "", "hmm", turns=turns.recent()))
    assert "<states>\ns1: Start\ns2: Wider card  (in doubt: its width did not change)  (on screen)\n</states>" in text


# -- the judge's words ------------------------------------------------------------------


def test_ok_is_read():
    assert OpParser().feed("<ok/>") == [Ok()]


def test_the_judge_is_given_the_conversation_what_was_asked_and_what_was_measured():
    turns = Turns()
    turns.changed("s2", "Price bigger")
    n = turns.heard("make the price bigger", "acted")
    turns.seen("s2", Effect(True, "Short."), '<span> "$29": font-size 36px → 48px.')
    ctx = BrainContext("code", "s2", [], "", "make the price bigger", turns=turns.recent())
    text = render_judging(ctx, turns.measured(n))
    assert "<file>" not in text
    assert "<turns>\ndesigner: make the price bigger\n" in text
    assert "<asked>make the price bigger</asked>" in text
    assert '<measured>\ns2 "Price bigger": <span> "$29": font-size 36px → 48px.\n</measured>' in text
    for tag in ("<turns>", "<asked>", "<measured>", "<ok/>", "<rethink>"):
        assert tag in JUDGE_SYSTEM


# -- the edit loop ------------------------------------------------------------------------


@pytest.fixture
async def judged():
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

    async def say(words, *script, on=None):
        """The designer says something, or types it with the pointer on `on`."""
        brain.fast_script = [list(script)]
        if on is None:
            d.on_final(words)
        else:
            d.on_typed(words, on)
        await d.wait_idle()

    yield d, brain, sent, say
    await d.aclose()


SEND = [changed(text="Send", words=["Go", "Send"])]
# The designer pointed at the button, and the page measured a change to the heading beside it
# as well. That is a reason to ask whether the change is what was meant.
BUTTON = Target(id=4, line=1, tag="button", text="Go", src="<button>Go</button>", key="0/1", box=(10.0, 20.0, 84.0, 36.0))
BESIDE = [
    changed(text="Send", key="0/1", within="0/1", words=["Go", "Send"]),
    changed(tag="h2", text="Pro", key="0/0", within="0/0", line=0, styles={"color": ["#000000", "#ff0000"]}),
]
MEASURED = '<button> "Send": now shows "Send" (was "Go"). Outside what was pointed at: <h2> "Pro": color #000000 → #ff0000.'


async def test_a_change_with_nothing_measured_against_it_is_not_put_to_the_judge(judged):
    # Whether it is what was meant is the designer's to say. They are looking at it.
    d, brain, sent, say = judged
    await say("make it say send", swap("Go", "Send"))
    await d.on_seen(look(SEND))
    await d.wait_looked()
    assert brain.kinds() == ["fast"]


async def test_a_change_measured_outside_what_was_pointed_at_is_put_to_the_judge(judged):
    d, brain, sent, say = judged
    brain.judge_script = [[Ok()]]
    await say("make this say send", swap("Go", "Send"), on=BUTTON)
    await d.on_seen(look(BESIDE))
    await d.wait_looked()
    assert brain.kinds() == ["fast", "judge"]


def test_a_reason_to_ask_the_judge_is_something_the_page_measured():
    turns = Turns()
    turns.changed("s2", "Send")
    n = turns.heard("make it say send", "acted")
    assert turns.reason_to_judge(n) is None  # not measured yet
    turns.seen("s2", Effect(True, 'Now shows "Send".'))
    assert turns.reason_to_judge(n) is None
    turns.seen("s2", Effect(True, "x", outside='<h2> "Pro": color'))
    assert turns.reason_to_judge(n) == "it changed something outside what was pointed at"
    turns.seen("s2", Effect(False, NOTHING))
    assert turns.reason_to_judge(n) == "it drew nothing"
    turns.seen("s2", Effect(True, 'Now shows "Send".'))
    turns.doubt("s2", "1 of its 2 changes changed nothing in the file")
    assert turns.reason_to_judge(n) == "part of the edit changed nothing in the file"
    turns.doubt("s2", "")
    # Something that is not drawn was set, and the page could tell: there is nothing against it.
    turns.seen("s2", Effect(False, NOTHING + " Changed without showing: title.", unseen=True))
    assert turns.reason_to_judge(n) is None


async def test_a_turn_that_measured_a_change_is_put_to_the_judge(judged):
    d, brain, sent, say = judged
    brain.judge_script = [[Ok()]]
    await say("make it say send", swap("Go", "Send"), on=BUTTON)
    await d.on_seen(look(BESIDE))
    await d.wait_looked()
    kind, ctx, measured = brain.calls[-1]
    assert kind == "judge" and ctx.new == "make it say send"
    assert measured == [("s2", "Send", MEASURED)]
    assert "rethink" not in brain.kinds()


async def test_what_the_judge_finds_wrong_goes_to_a_second_look_and_is_kept_with_the_state(judged):
    d, brain, sent, say = judged
    brain.judge_script = [[Rethink("The label was asked to read Submit, and it reads Send.")]]
    brain.rethink_script = [[Fine()]]
    await say("make it say submit", swap("Go", "Send"), on=BUTTON)
    await d.on_seen(look(BESIDE))
    await d.wait_looked()
    kind, _, trouble, _ = brain.calls[-1]
    assert (kind, trouble) == ("rethink", "The label was asked to read Submit, and it reads Send.")
    assert caveats(d.turns.recent()) == {"s2": "in doubt: The label was asked to read Submit, and it reads Send."}


async def test_a_turn_is_judged_once_and_a_fix_is_not_judged(judged):
    d, brain, sent, say = judged
    brain.judge_script = [[Rethink("It reads Send, not Submit.")], [Rethink("Still wrong.")]]
    brain.rethink_script = [[Edit("Submit", [("Send", "Submit")])], [Done()]]
    await say("make it say submit", swap("Go", "Send"), on=BUTTON)
    await d.on_seen(look(BESIDE))
    for _ in range(500):
        asked = [m for m in sent if m["t"] == "try"]
        if asked:
            break
        await asyncio.sleep(0.001)
    d.on_tried({"n": asked[-1]["n"], "ok": True, **look([changed(text="Submit", words=["Send", "Submit"])], id="try", since="base")})
    await d.wait_looked()
    await d.on_seen(look([changed(text="Submit", words=["Send", "Submit"])], id="s3", since="s2"))
    await d.wait_looked()
    assert brain.kinds().count("judge") == 1 and brain.kinds().count("rethink") == 2


async def test_a_turn_in_trouble_goes_straight_to_a_second_look_without_the_judge(judged):
    d, brain, sent, say = judged
    brain.retry_script = [[swap("Nope", "Still nope", "Send label")]]
    brain.rethink_script = [[Fine()]]
    await say("make it say send", swap("Missing", "Send", "Send label"))
    await d.wait_looked()
    assert "judge" not in brain.kinds() and "rethink" in brain.kinds()


async def test_a_change_that_drew_nothing_is_judged_with_what_changed_in_the_file(judged):
    """What a click does draws nothing. The lines that changed are the evidence."""
    d, brain, sent, say = judged
    brain.judge_script = [[Ok()]]
    await say("make it submit the form", swap("<button>", '<button type="submit">', "Submits"))
    await d.on_seen(look([]))
    await d.wait_looked()
    assert brain.calls[-1][2] == [
        ("s2", "Submits", f'{NOTHING} In the file: took out `<button>Go</button>`; put in `<button type="submit">Go</button>`.')
    ]
    assert "rethink" not in brain.kinds()
    # The designer is told the code changed, so that drawing nothing is not taken for doing nothing.
    effect = [m for m in sent if m["t"] == "effect"][-1]
    assert (effect["changed"], effect["text"]) == (False, f"{NOTHING} The code changed, so it may behave differently.")


async def test_a_verdict_on_a_turn_that_has_been_overtaken_is_let_go(judged):
    d, brain, sent, say = judged
    gate = asyncio.Event()
    brain.judge_gate = gate
    brain.judge_script = [[Rethink("Wrong.")]]
    await say("make it say submit", swap("Go", "Send"), on=BUTTON)
    await d.on_seen(look(BESIDE))
    await say("and now something else")
    gate.set()
    await d.wait_looked()
    assert "rethink" not in brain.kinds()


async def test_nothing_is_judged_where_nothing_could_be_done_about_it(judged):
    d, brain, sent, say = judged
    d.can_try = False
    await say("make it say send", swap("Go", "Send"), on=BUTTON)
    await d.on_seen(look(BESIDE))
    await d.wait_looked()
    assert "judge" not in brain.kinds()


async def test_a_judge_that_fails_does_not_disturb_the_design(judged):
    d, brain, sent, say = judged
    brain.judge_script = [[RuntimeError("the model service is down")]]
    await say("make it say send", swap("Go", "Send"), on=BUTTON)
    await d.on_seen(look(BESIDE))
    await d.wait_looked()
    assert len([m for m in sent if m["t"] == "state"]) == 2 and "rethink" not in brain.kinds()


async def test_a_change_to_something_not_drawn_is_neither_judged_nor_looked_at_again(judged):
    """Nothing in view changed, and the page could tell that something did: a tooltip was set.
    Nothing is measured against it, so it stands, and the designer is told what was set."""
    d, brain, sent, say = judged
    await say("give it a tooltip", swap("<button>", '<button title="Go">', "Tooltip"))
    await d.on_seen(look([changed(attrs={"title": ["", "Go"]})]))
    await d.wait_looked()
    assert brain.kinds() == ["fast"]
    assert [m for m in sent if m["t"] == "effect"][-1]["text"].startswith(f"{NOTHING} Changed without showing: title on <button>")


async def test_done_said_before_anything_was_tried_means_what_is_on_screen_is_right(judged):
    d, brain, sent, say = judged
    brain.judge_script = [[Rethink("It is not wide.")]]
    brain.rethink_script = [[Done()]]
    await say("make it wide", swap("<button>", "<button class='w'>", "Wide"))
    await d.on_seen(look([]))
    await d.wait_looked()
    assert render(d.turns.recent()).endswith("talkman: looked again, and what is on screen does what was asked")
    assert not [m for m in sent if m["t"] == "drop"]


async def test_when_a_second_look_the_judge_set_off_gives_up_the_designer_is_not_told_it_failed(judged):
    """The change is on screen, and the designer did not say anything was wrong with it. The
    judge may have been mistaken: a notice that it "could not be made" would be the mistake."""
    d, brain, sent, say = judged
    brain.judge_script = [[Rethink("It reads Send, not Submit.")]]
    brain.rethink_script = [[Edit("Nope", [("not in the file", "x")])] for _ in range(4)]
    await say("make it say submit", swap("Go", "Send"), on=BUTTON)
    await d.on_seen(look(BESIDE))
    await d.wait_looked()
    assert brain.kinds().count("rethink") == 4
    assert not [m for m in sent if m["t"] == "drop"]
    assert "talkman: looked again and tried 3 edits out of sight; none did what was asked" in render(d.turns.recent())


async def test_when_the_designer_said_it_was_wrong_giving_up_is_said(judged):
    d, brain, sent, say = judged
    brain.judge_script = [[Ok()]]
    await say("make it say send", swap("Go", "Send"))
    await d.on_seen(look(SEND))
    await d.wait_looked()
    brain.rethink_script = [[Edit("Nope", [("not in the file", "x")])] for _ in range(4)]
    await say("no that is wrong", Rethink("The label should read Submit."))
    await d.wait_looked()
    assert [m["label"] for m in sent if m["t"] == "drop"] == ["No that is wrong"]


# -- what is certain and what is judged -------------------------------------------------------


def test_a_turn_that_left_something_on_screen_is_judged_whatever_else_it_tried():
    """One edit of a reply changed nothing and the next did the job. Whether the job was
    done is a question about what is on screen, not about the edit that did nothing."""
    turns = Turns()
    turns.nothing('"Button moved up" changed nothing in the file')
    turns.failed("Other try", "line 3 does not contain x")
    turns.changed("s2", "Button above text")
    n = turns.heard("move the button up", "acted")
    assert turns.trouble(n) == WAITING
    turns.seen("s2", Effect(True, "<button> moved up 40."))
    assert turns.trouble(n) is None and turns.measured(n)


def test_a_turn_that_left_nothing_on_screen_is_trouble_for_certain():
    turns = Turns()
    turns.nothing('"Button moved up" changed nothing in the file')
    n = turns.heard("move the button up", "answered, nothing done")
    assert turns.trouble(n) == '"Button moved up" changed nothing in the file'


async def test_a_reply_whose_first_edit_did_nothing_and_whose_second_did_the_job_goes_to_the_judge(judged):
    d, brain, sent, say = judged
    brain.judge_script = [[Ok()]]
    await say("make it say send", swap("Go", "Go", "Label kept"), swap("Go", "Send"), on=BUTTON)
    await d.on_seen(look(BESIDE))
    await d.wait_looked()
    assert brain.kinds() == ["fast", "judge"]
    # The judge is shown what was tried and did not take, with the rest of the turn.
    assert 'talkman: "Label kept" changed nothing in the file' in render(brain.calls[-1][1].turns)
