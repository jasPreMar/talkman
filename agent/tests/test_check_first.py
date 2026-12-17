"""An edit is drawn out of sight before the designer sees it. One that does not draw, or would
draw the same as what is on screen, is not shown: it is put right first, or the designer is told."""

import asyncio

import pytest

from talkman.director import Director
from talkman.ops import Done, Edit, Escalate, Rewrite, Say
from talkman.seen import NOTHING
from talkman.turns import render
from tests.test_director import STARTER, FakeBrain, swap
from tests.test_seen import changed, look

SEND = "<button>Send</button>\n"
SHOWS = {"ok": True, **look([changed(text="Send", words=["Go", "Send"])], id="try", since="base")}
SAME = {"ok": True, **look([], id="try", since="base")}
TOOLTIP = {"ok": True, **look([changed(attrs={"title": ["", "Send it"]})], id="try", since="base")}
BROKEN = {"ok": False, "error": "SyntaxError: Unexpected token (1:8)"}


@pytest.fixture
async def first():
    """A design made from nothing, on a page with a hidden canvas. `canvas` is what that canvas
    answers to each edit it is asked to draw, in turn; when it runs out, the edit shows something."""
    brain = FakeBrain()
    sent: list[dict] = []
    canvas: list[dict | None] = []
    d = Director(brain, None, None, starter=STARTER)

    async def send(msg):
        sent.append(msg)
        if msg["t"] == "try":
            answer = canvas.pop(0) if canvas else SHOWS
            if answer is not None:
                asyncio.get_running_loop().call_soon(d.on_tried, {"n": msg["n"], **answer})

    d._send = send
    d.settle_s = 0.05
    d.fanout = 1
    d.try_wait_s = 0.5
    d.check_wait_s = 0.1
    d.start()
    await d.on_hello([], None, can_try=True)
    await d.wait_idle()

    async def say(words, *script):
        brain.fast_script = [list(script)]
        d.on_typed(words)
        await d.wait_idle()
        await d.wait_looked()

    yield d, brain, sent, canvas, say
    await d.aclose()


def of(sent, kind):
    return [m for m in sent if m["t"] == kind]


def edits(sent):
    return [m for m in sent if m["t"] == "state" and m["kind"] != "start"]


async def test_an_edit_is_drawn_out_of_sight_before_it_is_shown(first):
    d, brain, sent, canvas, say = first
    await say("make it say send", swap("Go", "Send"))
    kinds = [m["t"] for m in sent if m["t"] in ("try", "state")]
    assert kinds == ["state", "try", "state"]  # the start, then the edit tried, then the edit shown
    asked = of(sent, "try")[0]
    assert (asked["base"], asked["code"]) == (STARTER, SEND)
    assert edits(sent)[0]["code"] == SEND


async def test_an_edit_that_would_draw_the_same_is_not_shown(first):
    d, brain, sent, canvas, say = first
    canvas.append(SAME)
    brain.rethink_script = [[Say("It already looks that way.")]]
    await say("make it wide", swap("<button>", "<button class='w'>", "Wide"))
    assert edits(sent) == []
    assert 'talkman: "Wide" was not shown: it would draw the same as what is on screen' in render(d.turns.recent())


async def test_an_edit_that_was_held_back_goes_to_a_second_look_as_its_first_try(first):
    d, brain, sent, canvas, say = first
    canvas.append(SAME)
    brain.rethink_script = [[Say("It already looks that way.")]]
    await say("make it wide", swap("<button>", "<button class='w'>", "Wide"))
    kind, ctx, trouble, tries = brain.calls[-1]
    assert (kind, ctx.new, ctx.code) == ("rethink", "make it wide", STARTER)
    assert trouble == '"Wide" was not shown: it would draw the same as what is on screen'
    assert [(t.label, t.text) for t in tries] == [
        ("Wide", f"{NOTHING} In the file: took out `<button>Go</button>`; put in `<button class='w'>Go</button>`.")
    ]


async def test_a_second_look_can_call_an_edit_that_draws_the_same_right_and_it_is_shown_then(first):
    # What a click does, what a field accepts: a change the page cannot measure may be all that was asked.
    d, brain, sent, canvas, say = first
    canvas.append(SAME)
    brain.rethink_script = [[Done()]]
    await say("make it wide", swap("<button>", "<button class='w'>", "Wide"))
    assert [(m["label"], m["code"]) for m in edits(sent)] == [("Wide", "<button class='w'>Go</button>\n")]
    # It was not drawn out of sight a second time to learn the same.
    assert len(of(sent, "try")) == 1


async def test_an_edit_that_changes_something_that_is_not_drawn_is_shown(first):
    d, brain, sent, canvas, say = first
    canvas.append(TOOLTIP)
    await say("add a tooltip", swap("<button>", "<button title='Send it'>", "Tooltip"))
    assert [m["label"] for m in edits(sent)] == ["Tooltip"]
    assert "rethink" not in brain.kinds()


async def test_an_edit_that_does_not_draw_is_repaired_out_of_sight(first):
    d, brain, sent, canvas, say = first
    canvas.extend([BROKEN, SHOWS])
    brain.repair_script = [[Edit("Fix", [("<button>Send</button", "<button>Send</button>")])]]
    await say("make it say send", swap("Go</button>", "Send</button", "Send"))
    # The repair was asked for with the file that broke and what the canvas said of it.
    kind, ctx, error = next(call for call in brain.calls if call[0] == "repair")
    assert ctx.code == "<button>Send</button\n" and "Unexpected token" in error
    # The broken file never reached the screen. What did is the repaired one, under the edit's own name.
    assert [(m["label"], m["code"]) for m in edits(sent)] == [("Send", SEND)]
    assert [m["code"] for m in of(sent, "try")] == ["<button>Send</button\n", SEND]
    assert any(m["t"] == "activity" and m["status"] == "fixing" for m in sent)
    assert not of(sent, "drop")


async def test_an_edit_that_cannot_be_made_to_draw_is_not_shown_and_is_looked_at_again(first):
    d, brain, sent, canvas, say = first
    canvas.extend([BROKEN, BROKEN, BROKEN])
    brain.repair_script = [
        [Edit("Fix", [("Send</button", "Send</butto")])],
        [Edit("Fix", [("Send</butto", "Send</butt")])],
    ]
    brain.rethink_script = [[Say("I could not make that draw.")]]
    await say("make it say send", swap("Go</button>", "Send</button", "Send"))
    assert edits(sent) == []
    kind, ctx, trouble, tries = brain.calls[-1]
    assert kind == "rethink" and ctx.code == STARTER
    assert trouble == '"Send" was not shown: it did not draw: SyntaxError: Unexpected token (1:8)'
    assert [(t.label, t.text) for t in tries] == [("Send", "did not draw: SyntaxError: Unexpected token (1:8)")]
    assert of(sent, "say")[-1]["text"] == "I could not make that draw."


async def test_a_page_that_does_not_answer_in_time_does_not_hold_an_edit_up(first):
    d, brain, sent, canvas, say = first
    canvas.append(None)
    await say("make it say send", swap("Go", "Send"))
    assert [m["code"] for m in edits(sent)] == [SEND]


async def test_a_hidden_canvas_that_fails_is_not_blamed_on_the_edit(first):
    d, brain, sent, canvas, say = first
    canvas.append({"ok": False, "broken": True, "error": "The hidden canvas did not say what it drew."})
    await say("make it say send", swap("Go", "Send"))
    assert [m["code"] for m in edits(sent)] == [SEND]
    assert "repair" not in brain.kinds()


async def test_what_the_slower_model_builds_is_drawn_out_of_sight_first_too(first):
    d, brain, sent, canvas, say = first
    brain.slow_script = [[Rewrite("Form", "<form><button>Send</button></form>\n")]]
    await say("build a form", Escalate("a form with a send button"))
    assert [m["code"] for m in of(sent, "try")] == ["<form><button>Send</button></form>\n"]
    assert [m["label"] for m in edits(sent)] == ["Form"]


async def test_each_step_of_an_answer_is_drawn_out_of_sight_from_the_step_before(first):
    d, brain, sent, canvas, say = first
    await say("send, or submit", swap("Go", "Send"), swap("Send", "Submit"))
    assert [(m["base"], m["code"]) for m in of(sent, "try")] == [
        (STARTER, SEND),
        (SEND, "<button>Submit</button>\n"),
    ]
    assert [m["label"] for m in edits(sent)] == ["Send", "Submit"]


async def test_where_the_page_has_no_hidden_canvas_an_edit_is_shown_straight_away(first):
    d, brain, sent, canvas, say = first
    d.can_try = False
    await say("make it say send", swap("Go", "Send"))
    assert not of(sent, "try") and [m["code"] for m in edits(sent)] == [SEND]


async def test_checking_first_can_be_switched_off(first):
    d, brain, sent, canvas, say = first
    d.check_first = False
    await say("make it say send", swap("Go", "Send"))
    assert not of(sent, "try") and [m["code"] for m in edits(sent)] == [SEND]


# -- a held edit is not thrown away for want of something better -----------------------------------


async def test_when_nothing_better_is_found_an_edit_that_draws_the_same_is_shown_after_all(first):
    # It may be right: the page cannot measure everything an edit does. That it draws the same
    # is not proof that it is wrong, so the designer gets it, and is told nothing they can see changed.
    d, brain, sent, canvas, say = first
    canvas.extend([SAME, SAME, SAME, SAME])
    brain.rethink_script = [[Edit(f"Try {n}", [("<button>", f"<button class='w{n}'>")])] for n in range(9)]
    await say("make it wide", swap("<button>", "<button class='w'>", "Wide"))
    assert [(m["label"], m["code"]) for m in edits(sent)] == [("Wide", "<button class='w'>Go</button>\n")]
    assert not of(sent, "cant") and not of(sent, "drop")
    assert "talkman: looked again and found nothing better" in render(d.turns.recent())


async def test_an_edit_that_did_not_draw_is_never_shown_for_want_of_something_better(first):
    d, brain, sent, canvas, say = first
    canvas.extend([BROKEN, SAME, SAME])
    brain.repair_script = [[]]
    brain.rethink_script = [[Edit(f"Try {n}", [("<button>", f"<button class='w{n}'>")])] for n in range(9)]
    await say("make it say send", swap("Go</button>", "Send</button", "Send"))
    assert edits(sent) == []
    assert of(sent, "cant")[-1]["text"].startswith("I couldn't do that.")


async def test_when_the_model_says_it_cannot_be_done_the_held_edit_stays_held(first):
    d, brain, sent, canvas, say = first
    canvas.append(SAME)
    brain.rethink_script = [[Say("A button cannot be wider than its card.")]]
    await say("make it wide", swap("<button>", "<button class='w'>", "Wide"))
    assert edits(sent) == [] and of(sent, "say")[-1]["text"] == "A button cannot be wider than its card."


# -- what an edit does that is not drawn as the page stands ---------------------------------------

HOVER = {
    "ok": True,
    **look(
        [{"what": "changed", "key": "~styles", "tag": "style", "line": 0, "text": "for other states", "attrs": {".btn:hover": ["", "sets #1"]}}],
        id="try",
        since="base",
    ),
}
CLICK = {"ok": True, **look([changed(attrs={"onClick": ["", "does #a"]})], id="try", since="base")}


async def test_an_edit_that_changes_how_something_looks_in_another_state_is_shown(first):
    d, brain, sent, canvas, say = first
    canvas.append(HOVER)
    await say("darker on hover", swap("<button>", "<button class='btn'>", "Hover"))
    assert [m["label"] for m in edits(sent)] == ["Hover"] and "rethink" not in brain.kinds()


async def test_an_edit_that_changes_what_a_click_does_is_shown(first):
    d, brain, sent, canvas, say = first
    canvas.append(CLICK)
    await say("make it save", swap("<button>", "<button onClick={save}>", "Saves"))
    assert [m["label"] for m in edits(sent)] == ["Saves"] and "rethink" not in brain.kinds()


def test_a_style_for_another_state_is_said_as_changed_without_showing():
    from talkman.seen import effect, parse

    told = effect(parse(look(HOVER["changes"])))
    assert told.text == 'Nothing in view changed. Changed without showing: .btn:hover on <style> "for other states".'
    assert told.unseen and not told.changed


# -- a marker of the edit format is never part of a design -----------------------------------------


def test_a_line_that_is_a_marker_of_the_edit_format_is_found_when_an_edit_brought_it():
    from talkman.patching import leftover

    assert leftover("<a/>\n", "<a/>\n=======\n<b/>\n") == "======="
    assert leftover("<a/>\n", "<a/>\n  <<<<<<< SEARCH\n") == "<<<<<<< SEARCH"
    assert leftover("<a/>\n", "<a/>\n>>>>>>> REPLACE\n") == ">>>>>>> REPLACE"
    # A line that was there before the edit is the designer's own, whatever it looks like.
    assert leftover("<a/>\n=======\n", "<b/>\n=======\n") is None
    assert leftover("<a/>\n", "<b a='======='/>\n") is None


async def test_an_edit_that_leaves_a_marker_in_the_file_is_not_shown_and_is_asked_for_again(first):
    d, brain, sent, canvas, say = first
    brain.retry_script = [[swap("Go", "Send")]]
    await say("make it say send", Edit("Send", [("Go", "Send\n=======\nGo")]))
    assert [m["code"] for m in edits(sent)] == [SEND]
    assert not any("=======" in m["code"] for m in of(sent, "try"))
    kind, ctx, error = next(call for call in brain.calls if call[0] == "retry")
    assert "left a line of `=======`" in error


async def test_a_try_that_leaves_a_marker_in_the_file_is_told_to_the_slower_model_and_not_drawn(first):
    d, brain, sent, canvas, say = first
    brain.rethink_script = [[Edit("Send", [("Go</button>", "Send</button>\n>>>>>>> REPLACE")])], [Say("I could not write that.")]]
    d.on_typed("make it say send", slower=True)
    await asyncio.sleep(0.05)
    await d.wait_looked()
    assert not of(sent, "try") and edits(sent) == []
    tries = [call for call in brain.calls if call[0] == "rethink"][-1][3]
    assert tries[0].text.startswith("could not be applied: it left a line of `>>>>>>> REPLACE`")


# -- a message sent on purpose is the whole message ------------------------------------------------


async def test_the_fast_brain_is_told_when_words_were_sent_on_purpose(first):
    from talkman.prompts import render_context

    d, brain, sent, canvas, say = first
    await say("should we keep it blue")
    ctx = next(call for call in brain.calls if call[0] == "fast")[1]
    assert ctx.sent and "<sent/>" in render_context(ctx, numbered=True)


async def test_words_heard_with_the_microphone_left_open_are_not_told_as_sent(first):
    from talkman.prompts import render_context

    d, brain, sent, canvas, say = first
    brain.fast_script = [[]]
    d.on_final("should we keep it blue")
    await d.wait_idle()
    ctx = next(call for call in brain.calls if call[0] == "fast")[1]
    assert not ctx.sent and "<sent/>" not in render_context(ctx, numbered=True)
