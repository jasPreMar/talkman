"""A message is sent on purpose: typed, or said while the talk key was held and sent on letting go.
It is asked about once, whole, and it always gets an outcome."""

import asyncio

import pytest

from pablo.director import Director
from pablo.ops import Edit, Fine, Say
from pablo.pointing import Target
from pablo.turns import render
from tests.test_director import STARTER, FakeBrain, swap


@pytest.fixture
async def desk():
    brain = FakeBrain()
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    d = Director(brain, send, None, starter=STARTER)
    d.settle_s = 0.05
    d.fanout = 1
    d.try_wait_s = 0.5
    d.release_grace_s = 0.02
    d.release_wait_s = 0.2
    # Drawing an edit out of sight before it is shown is in test_check_first.py.
    d.check_first = False
    d.start()
    await d.on_hello([], None, can_try=True)
    await d.wait_idle()
    yield d, brain, sent
    await d.aclose()


def of(sent, kind):
    return [m for m in sent if m["t"] == kind]


async def settle(d):
    await asyncio.sleep(0.06)
    await d.wait_looked()


# -- holding the talk key -----------------------------------------------------------------


async def test_nothing_is_asked_while_the_talk_key_is_held(desk):
    d, brain, sent = desk
    d.on_talk(True)
    d.on_interim("make it")
    d.on_interim("make it say send")
    d.on_final("make it say send")
    await asyncio.sleep(0.1)
    await d.wait_idle()
    assert brain.calls == []


async def test_letting_go_sends_everything_said_as_one_message(desk):
    d, brain, sent = desk
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_talk(True)
    d.on_final("make it say send.")
    d.on_final("And nothing else.")
    d.on_talk(False)
    await settle(d)
    assert [c[0] for c in brain.calls] == ["fast"]
    assert brain.calls[0][1].new == "make it say send. And nothing else."
    assert of(sent, "state")[-1]["code"] == "<button>Send</button>\n"


async def test_letting_go_waits_for_the_last_words_to_be_heard(desk):
    d, brain, sent = desk
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_talk(True)
    d.on_interim("make it say")
    d.on_talk(False)
    await asyncio.sleep(0.05)
    assert brain.calls == []  # speech-to-text has not finished the phrase yet
    d.on_final("make it say send")
    await settle(d)
    assert brain.calls[0][1].new == "make it say send"


async def test_a_phrase_unfinished_at_letting_go_is_sent_the_moment_it_is_finished(desk):
    """Words were known to be on their way, and now they are in: there is nothing more to listen for."""
    d, brain, sent = desk
    brain.fast_script = [[swap("Go", "Send")]]
    d.release_grace_s = 2.0
    d.on_talk(True)
    d.on_interim("make it say")
    d.on_talk(False)
    await asyncio.sleep(0.03)
    d.on_final("make it say send")
    await settle(d)
    assert brain.calls and brain.calls[0][1].new == "make it say send"


async def test_with_nothing_unfinished_letting_go_still_listens_a_moment_for_words_on_their_way(desk):
    """Speech-to-text says nothing of the last second until a phrase is finished, so its silence is not the end."""
    d, brain, sent = desk
    brain.fast_script = [[swap("Go", "Send")]]
    d.release_grace_s = 0.15
    d.on_talk(True)
    d.on_final("make it say send.")
    d.on_talk(False)
    await asyncio.sleep(0.05)
    assert brain.calls == []
    d.on_final("And nothing else.")
    await asyncio.sleep(0.2)
    await d.wait_looked()
    assert brain.calls[0][1].new == "make it say send. And nothing else."


async def test_words_still_unfinished_long_after_letting_go_are_sent_as_they_stand(desk):
    d, brain, sent = desk
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_talk(True)
    d.on_interim("make it say send")
    d.on_talk(False)
    await asyncio.sleep(0.3)
    await d.wait_looked()
    assert brain.calls[0][1].new == "make it say send"


async def test_how_loud_the_microphone_was_before_letting_go_is_kept_for_finding_a_better_rule(tmp_path):
    """Nothing acts on it yet. With it on record, whether words were still being said at the
    moment of letting go can be told from sessions that happened, and the wait chosen by that."""
    from pablo.trace import Trace, load

    async def send(msg):
        pass

    d = Director(FakeBrain(), send, None, starter=STARTER, trace=Trace(tmp_path / "t.jsonl"))
    d.release_grace_s = 0.01
    d.start()
    await d.on_hello([], None, can_try=True)
    d.on_talk(True)
    d.on_talk(False, levels=[0, 0.25, 0.5])
    d.on_talk(True)
    d.on_talk(False, levels=["loud", {}])  # not what was agreed: left out, and the key still works
    d.on_talk(True)
    d.on_talk(False, levels=[0.1] * 500)
    await d.aclose()
    talks = [e for e in load(tmp_path / "t.jsonl") if e["e"] == "talk" and not e["on"]]
    assert [e.get("levels") for e in talks] == [[0, 0.25, 0.5], None, None]


async def test_holding_the_key_and_saying_nothing_sends_nothing(desk):
    d, brain, sent = desk
    d.on_talk(True)
    d.on_talk(False)
    await settle(d)
    assert brain.calls == [] and not of(sent, "cant")


async def test_what_was_pointed_at_while_the_key_was_held_goes_with_the_message(desk):
    d, brain, sent = desk
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_talk(True)
    d.on_point(Target(id=4, line=1, tag="button", text="Go", src="<button>Go</button>"), None, 1)
    d.on_final("make this say send")
    d.on_talk(False)
    await settle(d)
    assert [rest.target.text for rest in brain.calls[0][1].pointed.rests] == ["Go"]


async def test_with_the_key_up_words_are_heard_as_before(desk):
    """Listening all the time is still there for whoever turns it on."""
    d, brain, sent = desk
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_final("make it say send")
    await d.wait_idle()
    assert brain.calls[0][1].new == "make it say send"


# -- every message gets an outcome ----------------------------------------------------------


async def test_a_message_the_fast_brain_lets_pass_is_gone_over_and_not_met_with_silence(desk):
    d, brain, sent = desk
    brain.fast_script = [[]]
    brain.rethink_script = [[Say("There is nothing called a footer here to remove.")]]
    d.on_typed("remove the footer")
    await settle(d)
    kind, ctx, why, _ = brain.calls[-1]
    assert kind == "rethink" and ctx.new == "remove the footer" and "Nothing was done" in why
    assert of(sent, "say")[-1]["text"] == "There is nothing called a footer here to remove."
    assert not of(sent, "cant")


async def test_a_change_made_on_going_over_a_message_that_was_let_pass_is_shown(desk):
    d, brain, sent = desk
    brain.fast_script = [[]]
    brain.rethink_script = [[Edit("Send", [("Go", "Send")])], []]
    d.on_typed("make it say send")
    for _ in range(500):
        if of(sent, "try"):
            break
        await asyncio.sleep(0.001)
    from tests.test_seen import changed, look

    brain.rethink_script = [[__import__("pablo.ops", fromlist=["Done"]).Done()]]
    d.on_tried({"n": of(sent, "try")[-1]["n"], "ok": True, **look([changed(text="Send", words=["Go", "Send"])], id="try", since="base")})
    await settle(d)
    assert of(sent, "state")[-1]["code"] == "<button>Send</button>\n" and not of(sent, "cant")


async def test_when_nothing_comes_of_a_message_the_designer_is_told_and_offered_what_to_do(desk):
    d, brain, sent = desk
    brain.fast_script = [[]]
    brain.rethink_script = [[Fine()]]
    d.on_typed("make it pop")
    await settle(d)
    (cant,) = of(sent, "cant")
    assert cant["words"] == "make it pop" and cant["text"]
    assert [option["id"] for option in cant["options"]] == ["again", "harder"]
    assert "pablo: told the designer nothing was changed" in render(d.turns.recent())


async def test_a_change_that_could_not_be_made_is_told_once_with_what_to_do(desk):
    d, brain, sent = desk
    brain.fast_script = [[swap("Missing", "Send", "Send label")]]
    brain.retry_script = [[swap("Nope", "Still nope", "Send label")]]
    brain.rethink_script = [[Edit("Nope", [("not in the file", "x")])] for _ in range(4)]
    d.on_typed("make it say send")
    await settle(d)
    assert len(of(sent, "cant")) == 1
    assert "Tried 3 edits" in of(sent, "cant")[0]["text"]
    # No notice along the way that an edit "could not be made": what is told is how it ended.
    assert not of(sent, "drop")


async def test_words_heard_with_the_microphone_left_open_may_still_be_let_pass(desk):
    """Someone thinking aloud says a great deal that asks for nothing."""
    d, brain, sent = desk
    brain.fast_script = [[]]
    d.on_final("hmm i wonder about this")
    await settle(d)
    assert "rethink" not in [c[0] for c in brain.calls] and not of(sent, "cant")


async def test_where_nothing_can_be_gone_over_the_designer_is_told_straight_away(desk):
    d, brain, sent = desk
    d.can_try = False
    brain.fast_script = [[]]
    d.on_typed("make it pop")
    await settle(d)
    assert len(of(sent, "cant")) == 1 and "rethink" not in [c[0] for c in brain.calls]


async def test_a_message_that_was_answered_or_acted_on_needs_nothing_more(desk):
    d, brain, sent = desk
    brain.fast_script = [[Say("It says Go.")]]
    d.on_typed("what does it say")
    await settle(d)
    assert not of(sent, "cant") and "rethink" not in [c[0] for c in brain.calls]


# -- taking up what was offered ---------------------------------------------------------------


async def test_trying_again_sends_the_same_words_afresh(desk):
    d, brain, sent = desk
    brain.fast_script = [[]]
    brain.rethink_script = [[Fine()]]
    d.on_typed("make it say send")
    await settle(d)
    turn = of(sent, "cant")[0]["turn"]
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_again(turn, "again")
    await settle(d)
    assert brain.calls[-1][0] == "fast" and brain.calls[-1][1].new == "make it say send"
    assert of(sent, "state")[-1]["code"] == "<button>Send</button>\n"


async def test_thinking_harder_goes_straight_to_the_slower_model(desk):
    d, brain, sent = desk
    brain.fast_script = [[]]
    brain.rethink_script = [[Fine()]]
    d.on_typed("make it say send")
    await settle(d)
    turn = of(sent, "cant")[0]["turn"]
    brain.rethink_script = [[Say("It already says what it should.")]]
    before = len(brain.calls)
    d.on_again(turn, "harder")
    await settle(d)
    assert [c[0] for c in brain.calls[before:]] == ["rethink"]
    assert of(sent, "say")[-1]["text"] == "It already says what it should."


# -- what was pointed at is the target ---------------------------------------------------------


async def test_what_changed_outside_what_was_pointed_at_is_told_to_the_designer_and_kept(desk):
    from tests.test_seen import changed, look

    d, brain, sent = desk
    brain.fast_script = [[swap("Go", "Send")]]
    brain.judge_script = [[__import__("pablo.ops", fromlist=["Ok"]).Ok()]]
    button = Target(id=4, line=1, tag="button", text="Go", src="<button>Go</button>", key="0/1", box=(10.0, 20.0, 84.0, 36.0))
    d.on_typed("make this say send", button)
    await d.wait_idle()
    await d.on_seen(
        look(
            [
                changed(text="Send", key="0/1", within="0/1", words=["Go", "Send"]),
                changed(tag="h2", text="Pro", key="0/0", within="0/0", line=0, styles={"color": ["#000000", "#ff0000"]}),
            ]
        )
    )
    await d.wait_looked()
    told = of(sent, "effect")[-1]["text"]
    assert told == '<button> "Send": now shows "Send" (was "Go"). Outside what was pointed at: <h2> "Pro": color #000000 → #ff0000.'
    # The judge is given the same fact, and so is the next question.
    judging = next(call for call in brain.calls if call[0] == "judge")
    assert "Outside what was pointed at" in judging[2][0][2]
    assert "Outside what was pointed at" in render(d.turns.recent())


async def test_the_model_is_told_the_size_of_what_was_pointed_at(desk):
    from pablo.prompts import render_context

    d, brain, sent = desk
    brain.fast_script = [[]]
    brain.rethink_script = [[Say("ok")]]
    button = Target(id=4, line=1, tag="button", text="Go", src="<button>Go</button>", key="0/1", box=(10.0, 20.0, 84.0, 36.0))
    d.on_typed("make this as wide as the card", button)
    await settle(d)
    assert "84x36 at 10,20" in render_context(brain.calls[0][1], numbered=True)


async def test_a_change_measured_from_another_page_is_not_held_to_where_the_pointer_was(desk):
    # A place in the page means nothing in another page. The second step of an answer is
    # measured from the first, where what was pointed at may sit somewhere else by then.
    from tests.test_seen import changed, look

    d, brain, sent = desk
    brain.fast_script = [[swap("Go", "Send", "say send"), swap("Send", "Send it", "longer")]]
    button = Target(id=4, line=1, tag="button", text="Go", src="<button>Go</button>", key="0/1", box=(10.0, 20.0, 84.0, 36.0))
    d.on_typed("make this say send, then longer", button)
    await d.wait_idle()
    first, second = [m["id"] for m in of(sent, "state") if m["kind"] == "edit"]
    elsewhere = changed(tag="h2", text="Pro", key="0/0", within="0/0", line=0, styles={"color": ["#000000", "#ff0000"]})
    await d.on_seen(look([elsewhere], id=first, since=d.doc.states[first].parent))
    assert "Outside what was pointed at" in of(sent, "effect")[-1]["text"]
    await d.on_seen(look([elsewhere], id=second, since=first))
    assert "Outside what was pointed at" not in of(sent, "effect")[-1]["text"]
