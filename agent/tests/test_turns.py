"""The conversation as it went: what was said, what was done about it, and what that did on screen."""

import pytest

from talkman.director import BrainContext, Director
from talkman.doc import State
from talkman.ops import Edit, Escalate, Say, Show
from talkman.prompts import FAST_PROJECT, FAST_SYSTEM, REPAIR_SYSTEM, SLOW_SYSTEM, render_context
from talkman.seen import NOTHING, Effect, parse
from talkman.turns import Turns, render
from tests.test_director import STARTER, FakeBrain, swap
from tests.test_seen import changed, look


def told(turns: Turns, **limits) -> str:
    return render(turns.recent(), **limits)


# -- keeping it ----------------------------------------------------------------


def test_a_turn_is_the_words_and_what_was_done_about_them():
    turns = Turns()
    turns.changed("s2", "Bigger name")
    turns.heard("make the name bigger", "acted")
    assert told(turns) == 'designer: make the name bigger\ntalkman: made s2 "Bigger name". On screen: not measured.'


def test_what_a_change_did_on_screen_is_put_with_it_when_the_page_reports():
    turns = Turns()
    turns.changed("s2", "Bigger name")
    turns.heard("make the name bigger", "acted")
    turns.seen("s2", Effect(True, '<h2> "Alex": font-size 17px → 22px.'))
    assert told(turns).endswith('talkman: made s2 "Bigger name". On screen: <h2> "Alex": font-size 17px → 22px.')


def test_a_change_that_showed_nothing_says_so_whatever_its_label_claims():
    turns = Turns()
    turns.changed("s2", "Tooltip added")
    turns.heard("give it a tooltip", "acted")
    turns.seen("s2", Effect(False, NOTHING))
    assert told(turns).endswith(f'talkman: made s2 "Tooltip added". On screen: {NOTHING}')


def test_a_report_for_a_state_that_is_not_in_the_record_is_let_go():
    turns = Turns()
    turns.seen("s9", Effect(True, "Something."))
    assert told(turns) == ""


def test_words_nothing_was_done_about_are_kept_with_the_reason():
    turns = Turns()
    turns.heard("hmm let me think", "nothing to do")
    turns.heard("make it wider", "answered, nothing done")
    turns.heard("and taller", "not asked again")
    assert told(turns) == (
        "designer: hmm let me think\n"
        "talkman: did nothing: judged there was nothing to do yet\n"
        "designer: make it wider\n"
        "talkman: tried, and nothing came of it\n"
        "designer: and taller\n"
        "talkman: did nothing"
    )


def test_what_talkman_said_is_part_of_the_turn():
    turns = Turns()
    turns.said("That is Inter, at 15 pixels.")
    turns.heard("what font is that", "acted")
    assert told(turns) == 'designer: what font is that\ntalkman: said "That is Inter, at 15 pixels."'


def test_an_edit_that_could_not_be_applied_is_kept_as_tried():
    turns = Turns()
    turns.failed("Wider card", "line 12 does not contain w-80")
    turns.heard("make the card wider", "answered, nothing done")
    assert told(turns) == (
        "designer: make the card wider\n"
        'talkman: tried "Wider card" and could not apply it: line 12 does not contain w-80'
    )


def test_an_edit_that_left_the_file_as_it_was_is_kept_as_that():
    turns = Turns()
    turns.nothing('"Blue button" changed nothing in the file')
    turns.heard("make it blue", "answered, nothing done")
    assert told(turns) == 'designer: make it blue\ntalkman: "Blue button" changed nothing in the file'


def test_going_back_is_kept_with_the_state_it_made():
    turns = Turns()
    turns.showed("s5", "Back to: Blue button")
    turns.heard("go back to the blue one", "acted")
    turns.seen("s5", Effect(True, '<button> "Go": background-color #ef4444 → #2563eb.'))
    assert told(turns) == (
        "designer: go back to the blue one\n"
        'talkman: showed an earlier state again as s5 "Back to: Blue button". '
        'On screen: <button> "Go": background-color #ef4444 → #2563eb.'
    )


def test_a_change_made_in_another_file_names_the_file():
    turns = Turns()
    turns.changed("s3", "Rounder button", path="src/components/Button.tsx")
    turns.heard("make the button rounder", "acted")
    assert 'made s3 "Rounder button" in src/components/Button.tsx.' in told(turns)


def test_more_of_the_same_step_takes_the_place_of_what_it_amends():
    turns = Turns()
    turns.changed("s2", "Pricing section")
    turns.seen("s2", Effect(True, "Added <section>."))
    turns.changed("s3", "Pricing section", replaces="s2")
    turns.heard("add pricing", "acted")
    assert told(turns) == 'designer: add pricing\ntalkman: made s3 "Pricing section". On screen: not measured.'


def test_a_state_that_did_not_draw_is_said_to_be_gone_and_its_repair_follows_it():
    turns = Turns()
    turns.changed("s2", "Menu added")
    turns.heard("add a menu", "acted")
    turns.heard("and make it blue", "nothing to do")
    turns.dropped("s2", "Unexpected token (12:4)")
    turns.changed("s3", "Menu added", after="s2")
    assert told(turns) == (
        "designer: add a menu\n"
        'talkman: made s2 "Menu added", which is gone: Unexpected token (12:4)\n'
        'talkman: made s3 "Menu added". On screen: not measured.\n'
        "designer: and make it blue\n"
        "talkman: did nothing: judged there was nothing to do yet"
    )


def test_the_rest_of_a_sentence_joins_its_beginning_when_nothing_was_done_in_between():
    turns = Turns()
    turns.heard("now make the corners", "nothing to do")
    turns.changed("s2", "Rounder corners")
    turns.heard("rounder", "acted", goes_on=True)
    assert told(turns).startswith("designer: now make the corners rounder\ntalkman: made s2")


def test_the_rest_of_a_sentence_that_was_already_acted_on_is_marked_as_going_on():
    turns = Turns()
    turns.changed("s2", "Blue")
    turns.heard("make it blue", "acted")
    turns.changed("s3", "Round")
    turns.heard("and round", "acted", goes_on=True)
    assert "designer, going on: and round\ntalkman: made s3" in told(turns)


def test_what_is_being_done_about_the_words_in_hand_is_shown_as_under_way():
    turns = Turns()
    turns.changed("s2", "Header")
    assert told(turns) == 'talkman, so far for the new words: made s2 "Header". On screen: not measured.'


def test_words_let_go_unasked_are_kept_as_that():
    turns = Turns()
    turns.heard("a long ramble", "cut")
    assert told(turns) == "designer: a long ramble\ntalkman: did not get to these words: too many were waiting"


# -- how much of it is told ------------------------------------------------------


def test_only_the_latest_turns_are_told_and_whole_turns_at_that():
    turns = Turns()
    for n in range(30):
        turns.changed(f"s{n + 2}", f"Step {n}")
        turns.heard(f"do thing {n}", "acted")
    text = told(turns, max_turns=3)
    assert text.count("designer:") == 3 and "do thing 29" in text and "do thing 26" not in text
    short = told(turns, max_chars=150)
    assert short.startswith("designer: ") and "do thing 29" in short and len(short) <= 150


def test_the_latest_turn_is_told_even_when_it_alone_is_long():
    turns = Turns()
    turns.heard("word " * 400, "nothing to do")
    text = told(turns, max_chars=200)
    assert text.startswith("designer: …") and "talkman: did nothing" in text


def test_the_record_does_not_grow_without_end():
    turns = Turns(keep=5)
    for n in range(20):
        turns.heard(f"words {n}", "nothing to do")
    assert len(turns.recent(100)) == 5


# -- picking it up again -----------------------------------------------------------


def test_the_record_is_made_again_from_saved_states():
    turns = Turns()
    turns.load(
        [
            {"id": "s1", "label": "Start", "cause": "", "kind": "start"},
            {"id": "s2", "label": "Blue", "cause": "make it blue", "kind": "edit", "effect": {"changed": True, "text": "Blue now."}},
            {"id": "s3", "label": "Round", "cause": "make it blue", "kind": "edit"},
            {"id": "s4", "label": "Back to: Blue", "cause": "no go back", "kind": "jump", "effect": {"changed": False, "text": NOTHING}},
        ]
    )
    assert told(turns) == (
        "designer: make it blue\n"
        'talkman: made s2 "Blue". On screen: Blue now.\n'
        'talkman: made s3 "Round". On screen: not measured.\n'
        "designer: no go back\n"
        f'talkman: showed an earlier state again as s4 "Back to: Blue". On screen: {NOTHING}'
    )


# -- the edit loop keeps it ------------------------------------------------------


@pytest.fixture
async def talk():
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
        """The designer says something, and the fast brain answers with `script`."""
        brain.fast_script = [list(script)]
        d.on_final(words)
        await d.wait_idle()

    def given() -> str:
        """The turns the model was given with its latest question."""
        return render(brain.calls[-1][1].turns)

    yield d, brain, sent, say, given
    await d.aclose()


async def test_the_next_question_is_given_what_was_said_and_done_before(talk):
    d, brain, sent, say, given = talk
    await say("make it say send", swap("Go", "Send"))
    await say("hmm")
    assert given() == 'designer: make it say send\ntalkman: made s2 "Send". On screen: not measured.'


async def test_the_next_question_is_given_what_the_page_measured(talk):
    d, brain, sent, say, given = talk
    await say("make it say send", swap("Go", "Send"))
    await d.on_seen(look([changed(text="Send", words=["Go", "Send"])]))
    await say("hmm")
    assert given().endswith('On screen: <button> "Send": now shows "Send" (was "Go").')


async def test_a_change_that_showed_nothing_is_given_as_that(talk):
    d, brain, sent, say, given = talk
    await say("give it a tooltip", swap("<button>", '<button title="Go">', "Tooltip added"))
    await d.on_seen(look([changed(attrs={"title": ["", "Go"]})]))
    await say("hmm")
    assert given().endswith(f'made s2 "Tooltip added". On screen: {NOTHING} Changed without showing: title on <button> "Send".')


async def test_words_nothing_was_done_about_are_given_too(talk):
    d, brain, sent, say, given = talk
    await say("i wonder about this")
    await say("make it say send", swap("Go", "Send"))
    await say("hmm")
    assert given().startswith("designer: i wonder about this\ntalkman: did nothing: judged there was nothing to do yet\n")


async def test_what_talkman_said_is_given(talk):
    d, brain, sent, say, given = talk
    await say("what does it say", Say("It says Go."))
    await say("hmm")
    assert given() == 'designer: what does it say\ntalkman: said "It says Go."'


async def test_an_edit_that_could_not_be_applied_is_given_as_tried(talk):
    d, brain, sent, say, given = talk
    brain.retry_script = [[swap("Nope", "Still nope", "Send label")]]
    await say("make it say send", swap("Missing", "Send", "Send label"))
    await say("hmm")
    assert given().startswith('designer: make it say send\ntalkman: tried "Send label" and could not apply it: ')


async def test_an_edit_that_left_the_file_as_it_was_is_given_as_that(talk):
    d, brain, sent, say, given = talk
    await say("make it say go", swap("Go", "Go", "Label: Go"))
    await say("hmm")
    assert given() == 'designer: make it say go\ntalkman: "Label: Go" changed nothing in the file'


async def test_going_back_is_given(talk):
    d, brain, sent, say, given = talk
    await say("make it say send", swap("Go", "Send"))
    await say("no go back", Show("previous"))
    await say("hmm")
    assert given().endswith('designer: no go back\ntalkman: showed an earlier state again as s3 "Back to: Start". On screen: not measured.')


async def test_a_state_that_did_not_draw_is_given_as_gone(talk):
    d, brain, sent, say, given = talk
    await say("make it say send", swap("Go", "Send"))
    d.on_result("s2", False, "Unexpected token (1:4)")
    await d.wait_idle()
    await say("hmm")
    assert given() == 'designer: make it say send\ntalkman: made s2 "Send", which is gone: Unexpected token (1:4)'


async def test_a_repair_is_given_with_the_state_it_stands_in_for(talk):
    d, brain, sent, say, given = talk
    await say("make it say send", swap("Go", "Send"))
    brain.repair_script = [[Edit("Send", [("Send", "Send!")])]]
    d.on_result("s2", False, "Unexpected token (1:4)")
    await d.wait_idle()
    await say("hmm")
    assert given() == (
        "designer: make it say send\n"
        'talkman: made s2 "Send", which is gone: Unexpected token (1:4)\n'
        'talkman: made s3 "Send". On screen: not measured.'
    )


async def test_the_builder_is_given_what_was_already_done_about_the_words_in_hand(talk):
    d, brain, sent, say, given = talk
    brain.slow_script = [[]]
    await say("make it say send and build a page around it", swap("Go", "Send"), Escalate("A page around the button."))
    assert brain.kinds() == ["fast", "slow"]
    assert given() == 'talkman, so far for the new words: made s2 "Send". On screen: not measured.'


async def test_the_rest_of_a_sentence_is_given_as_going_on(talk):
    d, brain, sent, say, given = talk
    brain.fast_script = [[swap("Go", "Send")], [], []]
    d.on_interim("make it say send")
    await d.wait_idle()
    d.on_final("make it say send and nothing else")
    await d.wait_idle()
    d.on_final("hmm")
    await d.wait_idle()
    assert given() == (
        "designer: make it say send\n"
        'talkman: made s2 "Send". On screen: not measured.\n'
        "designer, going on: and nothing else\n"
        "talkman: did nothing: judged there was nothing to do yet"
    )


# -- what is on screen ---------------------------------------------------------------


async def test_a_question_is_given_what_the_page_measured_for_the_state_on_screen(talk):
    d, brain, sent, say, given = talk
    await say("make it say send", swap("Go", "Send"))
    await d.on_seen(look([changed(text="Send", words=["Go", "Send"])]))
    await say("hmm")
    assert brain.calls[-1][1].screen.id == "s2"


async def test_a_measurement_of_another_state_is_not_given_as_what_is_on_screen(talk):
    d, brain, sent, say, given = talk
    await say("make it say send", swap("Go", "Send"))
    await d.on_seen(look([]))
    await say("make it say submit", swap("Send", "Submit"))
    # s3 is on screen now and the page has not reported on it yet.
    await say("hmm")
    assert brain.calls[-1][1].screen is None


async def test_a_state_the_designer_went_to_by_hand_is_measured_and_nothing_is_said_of_it(talk):
    d, brain, sent, say, given = talk
    await say("make it say send", swap("Go", "Send"))
    d.on_view("s1")
    await d.on_seen(look([changed(text="Go", words=["Send", "Go"])], id="s1", since="s2", hand=True))
    assert not [m for m in sent if m["t"] == "effect"]
    await say("hmm")
    assert brain.calls[-1][1].screen.id == "s1"
    # Nothing is said of what going there changed. That they went back from s2 is said.
    assert given() == (
        'designer: make it say send\n'
        'talkman: made s2 "Send", which the designer has since undone: it is not in the file or on screen now.'
    )


# -- picking a session up again ---------------------------------------------------------


async def test_a_session_picked_up_again_is_given_its_turns_from_the_saved_states():
    brain = FakeBrain()

    async def send(msg):
        pass

    d = Director(brain, send, None, starter=STARTER)
    d.settle_s = 0.05
    d.fanout = 1
    d.start()
    saved = [
        {"id": "s1", "parent": None, "code": STARTER, "label": "Start", "cause": "", "kind": "start"},
        {
            "id": "s2",
            "parent": "s1",
            "code": "<button>Send</button>\n",
            "label": "Send",
            "cause": "make it say send",
            "kind": "edit",
            "effect": {"changed": True, "text": 'Now shows "Send".'},
        },
    ]
    await d.on_hello(saved, "s2")
    d.on_final("hmm")
    await d.wait_idle()
    assert render(brain.calls[-1][1].turns) == 'designer: make it say send\ntalkman: made s2 "Send". On screen: Now shows "Send".'
    await d.aclose()


# -- what a model is given -------------------------------------------------------------


CODE = "<button>Go</button>\n"


def test_a_question_holds_the_turns_and_no_longer_the_words_alone():
    turns = Turns()
    turns.changed("s2", "Send")
    turns.heard("make it say send", "acted")
    text = render_context(BrainContext(CODE, "s2", [], "make it say send", "hmm", turns=turns.recent()))
    assert '<turns>\ndesigner: make it say send\ntalkman: made s2 "Send". On screen: not measured.\n</turns>' in text
    assert "<earlier>" not in text


def test_a_question_with_no_turns_yet_says_so():
    assert "<turns>\n</turns>" in render_context(BrainContext(CODE, "s1", [], "", "hmm"))


def test_words_given_without_turns_are_given_as_the_designer_s():
    text = render_context(BrainContext(CODE, "s1", [], "okay let's get started", "hmm"))
    assert "<turns>\ndesigner: okay let's get started\n</turns>" in text


def test_a_question_holds_what_is_on_screen_when_the_page_has_measured_it():
    seen = parse(look([], elements=[{"line": 1, "tag": "button", "text": "Go", "box": [558, 382, 84, 36]}]))
    text = render_context(BrainContext(CODE, "s2", [], "", "hmm", screen=seen))
    assert '<screen state="s2" view="1200x800" layout="fit">\n1| <button> "Go" 84x36 at 558,382\n</screen>' in text
    assert "<screen" not in render_context(BrainContext(CODE, "s2", [], "", "hmm"))


def test_the_states_are_listed_without_the_words_behind_them_which_the_turns_hold():
    states = [State("s1", None, CODE, "Start", "", "start"), State("s2", "s1", CODE, "Send", "make it say send", "edit")]
    text = render_context(BrainContext(CODE, "s2", states, "", "hmm"))
    assert "<states>\ns1: Start\ns2: Send  (on screen)\n</states>" in text


def test_every_set_of_instructions_explains_the_turns_and_the_screen():
    for system in (FAST_SYSTEM, SLOW_SYSTEM, REPAIR_SYSTEM, FAST_PROJECT):
        assert "<turns>" in system and "<screen>" in system
        assert "<earlier>" not in system
        assert "exactly what is on screen" not in system


# -- changes made in another file of the project ----------------------------------------


@pytest.fixture
async def elsewhere(talk):
    from tests.test_director import USES_BUTTON

    d, brain, sent, say, given = talk
    d.can_fetch = True
    d.project = "app/page.tsx"
    d.doc.head.code = USES_BUTTON
    return d, brain, sent, given


async def _in_panel(d, brain, sent, words, *reply):
    """The designer asks for something that belongs to Panel, and the model answers `reply` in Panel's file."""
    from talkman.ops import Elsewhere
    from tests.test_director import PANEL, _until

    sent.clear()
    brain.fast_script = [[Elsewhere("Panel", "That belongs to Panel.")], list(reply)]
    d.on_typed(words)
    need = await _until(sent, "need")
    d.on_file(need["n"], "components/Panel.tsx", PANEL)
    await d.wait_idle()


async def test_a_change_made_in_another_file_is_given_with_the_file(elsewhere):
    from tests.test_director import PANEL, SWAPPED

    d, brain, sent, given = elsewhere
    await _in_panel(d, brain, sent, "swap the two buttons", Edit("Buttons swapped", [(PANEL, SWAPPED)]))
    brain.fast_script = [[]]
    d.on_final("hmm")
    await d.wait_idle()
    assert given() == 'designer: swap the two buttons\ntalkman: made s2 "Buttons swapped" in components/Panel.tsx. On screen: not measured.'


async def test_an_edit_that_left_another_file_as_it_was_is_given_as_that(elsewhere):
    from tests.test_director import PANEL

    d, brain, sent, given = elsewhere
    await _in_panel(d, brain, sent, "swap the two buttons", Edit("Buttons swapped", [(PANEL, PANEL)]))
    brain.fast_script = [[]]
    d.on_final("hmm")
    await d.wait_idle()
    # The words were typed, so having come to nothing they are not left there: the designer is told.
    assert given() == (
        "designer: swap the two buttons\n"
        'talkman: "Buttons swapped" changed nothing in components/Panel.tsx\n'
        "talkman: told the designer nothing was changed"
    )
