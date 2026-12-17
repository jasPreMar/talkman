"""A message can be sent to the slower model on purpose. It is not asked of the fast brain first:
the slower model tries its edit out of sight, is shown what the page measured, and says when it is right."""

import asyncio

from talkman.director import ON_PURPOSE
from talkman.ops import Done, Edit, Say
from talkman.pointing import Target
from talkman.turns import render
from tests.test_check_first import SEND, edits, first, of  # noqa: F401
from tests.test_director import STARTER, swap
from tests.test_seen import changed, look

BUTTON = Target(id=4, line=1, tag="button", text="Go", src="<button>Go</button>", key="0", box=(10.0, 20.0, 84.0, 36.0))


async def settled(d):
    await asyncio.sleep(0.02)
    await d.wait_looked()
    await d.wait_idle()


async def test_a_typed_message_sent_to_the_slower_model_is_not_asked_of_the_fast_brain(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    brain.rethink_script = [[Edit("Send", [("Go", "Send")])], [Done()]]
    d.on_typed("make it say send", slower=True)
    await settled(d)
    assert "fast" not in brain.kinds()
    kind, ctx, trouble, tries = next(call for call in brain.calls if call[0] == "rethink")
    assert (ctx.new, ctx.code, trouble, tries) == ("make it say send", STARTER, ON_PURPOSE, [])
    assert [(m["label"], m["code"]) for m in edits(sent)] == [("Send", SEND)]
    assert render(d.turns.recent()).startswith("designer: make it say send\n")


async def test_it_takes_what_was_pointed_at_with_it(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    brain.rethink_script = [[Say("It is a button.")]]
    d.on_typed("what is this", BUTTON, slower=True)
    await settled(d)
    ctx = next(call for call in brain.calls if call[0] == "rethink")[1]
    assert [rest.target.line for rest in ctx.pointed.rests] == [1]
    assert of(sent, "say")[-1]["text"] == "It is a button."


async def test_what_is_said_with_the_talk_key_held_can_be_sent_to_the_slower_model(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    d.release_grace_s, d.release_wait_s = 0.02, 0.2
    brain.rethink_script = [[Edit("Send", [("Go", "Send")])], [Done()]]
    d.on_talk(True)
    d.on_final("make it say send")
    d.on_talk(False, slower=True)
    await asyncio.sleep(0.1)
    await settled(d)
    assert "fast" not in brain.kinds() and "rethink" in brain.kinds()
    assert [m["code"] for m in edits(sent)] == [SEND]


async def test_while_the_slower_model_works_on_it_the_designer_is_shown_that_it_is_building(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    brain.rethink_script = [[Say("Done thinking.")]]
    d.on_typed("rethink the layout", slower=True)
    await settled(d)
    shown = [(m["status"], m["detail"]) for m in of(sent, "activity")]
    assert ("building", "rethink the layout") in shown and not any(status == "checking" for status, _ in shown)
    assert shown[-1][0] == "idle"


async def test_when_nothing_comes_of_it_the_designer_is_told(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    brain.rethink_script = [[]]
    d.on_typed("make it sing", slower=True)
    await settled(d)
    assert of(sent, "cant") and edits(sent) == []


async def test_where_nothing_can_be_tried_it_is_asked_as_any_other_message(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    d.can_try = False
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_typed("make it say send", slower=True)
    await d.wait_idle()
    assert "fast" in brain.kinds() and [m["code"] for m in edits(sent)] == [SEND]


async def test_a_second_look_at_an_ordinary_message_is_given_what_was_pointed_at_too(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    canvas.append({"ok": True, **look([], id="try", since="base")})
    brain.fast_script = [[swap("<button>", "<button class='w'>", "Wide")]]
    brain.rethink_script = [[Say("It cannot be wider.")]]
    d.on_typed("make this wide", BUTTON)
    await settled(d)
    ctx = next(call for call in brain.calls if call[0] == "rethink")[1]
    assert [rest.target.line for rest in ctx.pointed.rests] == [1]
    assert changed  # the helpers above are shared with the other tests of the hidden canvas


async def test_thinking_harder_about_a_message_keeps_what_was_pointed_at_with_it(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    brain.fast_script = [[]]
    brain.rethink_script = [[], [Say("It is a button.")]]
    d.on_typed("what is this", BUTTON)
    await settled(d)
    d.on_again(of(sent, "cant")[-1]["turn"], "harder")
    await settled(d)
    ctx = [call for call in brain.calls if call[0] == "rethink"][-1][1]
    assert [rest.target.line for rest in ctx.pointed.rests] == [1]


# -- what it offers when it cannot do what was asked ------------------------------------------------


def test_an_offer_is_read_as_why_and_up_to_two_things_to_choose_from():
    from talkman.ops import Ask, OpParser

    read = OpParser().feed("<ask>\nThe button fills its row already.\n- Make the row wider\n- Shrink the label\n- A third\n</ask>")
    assert read == [Ask("The button fills its row already.", ("Make the row wider", "Shrink the label"))]
    assert OpParser().feed("<ask>Which one do you mean?</ask>") == [Ask("Which one do you mean?", ())]


async def test_what_the_slower_model_offers_is_put_on_the_card(first):  # noqa: F811
    from talkman.ops import Ask

    d, brain, sent, canvas, say = first
    brain.rethink_script = [[Ask("The button fills its row already.", ("Make the row wider", "Shrink the label"))]]
    d.on_typed("make this wider", BUTTON, slower=True)
    await settled(d)
    card = of(sent, "cant")[-1]
    assert card["text"] == "The button fills its row already."
    assert [(o["id"], o["label"]) for o in card["options"]] == [("offer0", "Make the row wider"), ("offer1", "Shrink the label")]
    assert edits(sent) == []
    assert 'talkman: said "The button fills its row already."' in render(d.turns.recent())


async def test_taking_an_offer_sends_it_to_the_slower_model_with_what_was_pointed_at(first):  # noqa: F811
    from talkman.ops import Ask

    d, brain, sent, canvas, say = first
    brain.rethink_script = [
        [Ask("The button fills its row already.", ("Make the row wider", "Shrink the label"))],
        [Edit("Send", [("Go", "Send")])],
        [Done()],
    ]
    d.on_typed("make this wider", BUTTON, slower=True)
    await settled(d)
    d.on_again(of(sent, "cant")[-1]["turn"], "offer1")
    await settled(d)
    kind, ctx, trouble, tries = [call for call in brain.calls if call[0] == "rethink"][1]
    assert (ctx.new, trouble) == ("Shrink the label", ON_PURPOSE)
    assert [rest.target.line for rest in ctx.pointed.rests] == [1]
    assert "fast" not in brain.kinds() and [m["code"] for m in edits(sent)] == [SEND]


async def test_with_nothing_offered_the_card_has_its_usual_two(first):  # noqa: F811
    from talkman.ops import Ask

    d, brain, sent, canvas, say = first
    brain.rethink_script = [[Ask("Which one do you mean?", ())]]
    d.on_typed("make it better", slower=True)
    await settled(d)
    card = of(sent, "cant")[-1]
    assert card["text"] == "Which one do you mean?" and [o["id"] for o in card["options"]] == ["again", "harder"]


# -- when it stops ---------------------------------------------------------------------------------


async def test_a_slower_model_that_does_not_answer_in_time_is_given_up_on_and_the_designer_told(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    d.look_budget_s = 0.1
    held = asyncio.Event()

    async def never(ctx, trouble, tries):
        brain.calls.append(("rethink", ctx, trouble, list(tries)))
        await held.wait()
        yield Done()

    brain.rethink = never
    d.on_typed("make it say send", slower=True)
    await asyncio.sleep(0.3)
    await settled(d)
    assert of(sent, "cant")[-1]["text"] == "That took too long, so I stopped. Nothing was changed."
    assert d.looked() and edits(sent) == []


# -- what it may look up before it tries anything --------------------------------------------------


async def sent_a(sent, kind):
    """Wait for the agent to ask the page for something, and give the message."""
    for _ in range(1000):
        asked = [m for m in sent if m["t"] == kind and not m.get("answered")]
        if asked:
            asked[-1]["answered"] = True
            return asked[-1]
        await asyncio.sleep(0.001)
    raise AssertionError(f"nothing of kind {kind} was asked of the page")


def test_looking_something_up_is_read():
    from talkman.ops import Measure, OpParser, Read

    assert OpParser().feed('<measure line="6"/>') == [Measure(6)]
    assert OpParser().feed('<read file="components/Button.jsx"/>') == [Read("components/Button.jsx")]
    assert OpParser().feed('<measure line="six"/><read file=""/>') == []


async def test_it_can_ask_the_page_to_measure_the_element_on_a_line(first):  # noqa: F811
    from talkman.ops import Measure
    from talkman.prompts import render_context

    d, brain, sent, canvas, say = first
    brain.rethink_script = [[Measure(1)], [Say("It is 84 wide.")]]
    d.on_typed("how wide is the button", slower=True)
    asked = await sent_a(sent, "measure")
    assert asked["line"] == 1
    d.on_measured(
        {
            "n": asked["n"],
            "elements": [
                {"tag": "button", "text": "Go", "line": 1, "box": [10, 20, 84, 36], "styles": {"padding-left": "16px", "color": "#ffffff"}}
            ],
        }
    )
    await settled(d)
    ctx = [call for call in brain.calls if call[0] == "rethink"][-1][1]
    assert ctx.found == (("measured line 1", '<button> "Go" 84x36 at 10,20. padding-left: 16px; color: #ffffff'),)
    assert '<found>\nmeasured line 1: <button> "Go" 84x36 at 10,20. padding-left: 16px; color: #ffffff\n</found>' in render_context(ctx)
    assert of(sent, "say")[-1]["text"] == "It is 84 wide."


async def test_looking_things_up_does_not_use_up_its_tries_and_has_a_limit_of_its_own(first):  # noqa: F811
    from talkman.ops import Measure

    d, brain, sent, canvas, say = first
    brain.rethink_script = [[Measure(1)], [Measure(1)], [Measure(1)], [Measure(1)], [Edit("Send", [("Go", "Send")])], [Done()]]
    d.on_typed("make it say send", slower=True)
    for _ in range(3):
        asked = await sent_a(sent, "measure")
        d.on_measured({"n": asked["n"], "elements": []})
    await settled(d)
    assert len(of(sent, "measure")) == 3
    ctx = [call for call in brain.calls if call[0] == "rethink"][-1][1]
    assert ctx.found[-1] == ("no more lookups", "You have looked up 3 things, which is all there is. Reply with an edit, <done/>, <ask> or <say>.")
    assert [m["code"] for m in edits(sent)] == [SEND]


async def test_a_page_that_does_not_answer_is_told_to_the_model_and_does_not_stop_it(first):  # noqa: F811
    from talkman.ops import Measure

    d, brain, sent, canvas, say = first
    d.file_wait_s = 0.05
    brain.rethink_script = [[Measure(1)], [Say("I could not measure it.")]]
    d.on_typed("how wide is the button", slower=True)
    await settled(d)
    ctx = [call for call in brain.calls if call[0] == "rethink"][-1][1]
    assert ctx.found == (("measured line 1", "The page did not answer."),)


async def test_on_a_project_it_can_read_another_file(first):  # noqa: F811
    from talkman.ops import Read

    d, brain, sent, canvas, say = first
    d.project, d.can_try = "app/page.jsx", False
    brain.rethink_script = [[Read("Button")], [Say("It has a size prop.")]]
    d.on_typed("what sizes does the button come in", slower=True)
    asked = await sent_a(sent, "need")
    assert (asked["from"], asked["read"]) == ("app/page.jsx", "Button")
    d.on_file(asked["n"], "components/Button.jsx", "export function Button({ size }) {\n  return <button />;\n}\n")
    await settled(d)
    ctx = [call for call in brain.calls if call[0] == "rethink"][-1][1]
    assert ctx.found == (("components/Button.jsx", "export function Button({ size }) {\n  return <button />;\n}"),)


async def test_a_file_that_is_not_there_is_answered_with_the_ones_that_are_near_it(first):  # noqa: F811
    from talkman.ops import Read

    d, brain, sent, canvas, say = first
    d.project, d.can_try = "app/page.jsx", False
    brain.rethink_script = [[Read("Buton")], [Say("No such file.")]]
    d.on_typed("what sizes does the button come in", slower=True)
    asked = await sent_a(sent, "need")
    d.on_file(asked["n"], None, None, ["components/Button.jsx", "components/ButtonGroup.jsx"])
    await settled(d)
    ctx = [call for call in brain.calls if call[0] == "rethink"][-1][1]
    assert ctx.found == (("read Buton", "There is no such file. Near it: components/Button.jsx, components/ButtonGroup.jsx"),)


async def test_a_design_made_from_nothing_has_no_other_file_to_read(first):  # noqa: F811
    from talkman.ops import Read

    d, brain, sent, canvas, say = first
    brain.rethink_script = [[Read("Button")], [Say("There is only this file.")]]
    d.on_typed("what sizes does the button come in", slower=True)
    await settled(d)
    assert not of(sent, "need")
    ctx = [call for call in brain.calls if call[0] == "rethink"][-1][1]
    assert ctx.found == (("read Button", "This design is one file, the one in <file>. There is no other to read."),)


# -- a message that was still being worked on when the next one came -------------------------------


def slow_first(brain, then):
    """Make the slower model take its time over the first thing it is asked, until `gate` is set."""
    gate = asyncio.Event()
    n = 0

    async def rethink(ctx, trouble, tries):
        nonlocal n
        n += 1
        mine = n
        brain.calls.append(("rethink", ctx, trouble, list(tries)))
        if mine == 1:
            await gate.wait()
        for op in then(mine):
            yield op

    brain.rethink = rethink
    return gate


async def test_a_message_overtaken_by_the_next_while_it_was_looked_at_again_is_told(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    gate = slow_first(brain, lambda n: [Say("Done thinking.")])
    brain.fast_script = [[], []]
    d.on_typed("make the switch a little bigger", BUTTON)
    await asyncio.sleep(0.1)  # the fast brain did nothing, and the slower model is on it
    d.on_typed("and make it blue")  # nothing done about this one either: its own second look takes over
    await asyncio.sleep(0.1)
    gate.set()
    await settled(d)
    cards = of(sent, "cant")
    assert cards and cards[0]["text"] == 'I stopped on "make the switch a little bigger" when you went on.'
    assert cards[0]["words"] == "make the switch a little bigger"
    # It stays on screen when the next message's own change arrives.
    assert cards[0]["keep"] is True
    assert [o["id"] for o in cards[0]["options"]] == ["again", "harder"]


async def test_a_message_whose_fix_arrived_after_the_design_moved_on_is_told(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    gate = slow_first(brain, lambda n: [Edit("Bigger", [("<button>", "<button class='big'>")])])
    brain.fast_script = [[], [swap("Go", "Send")]]
    d.on_typed("make the switch a little bigger")
    await asyncio.sleep(0.1)
    d.on_typed("make it say send")  # this one is done at once, and the design is another by now
    await asyncio.sleep(0.2)
    gate.set()
    await settled(d)
    assert [m["text"] for m in of(sent, "cant")] == ['I stopped on "make the switch a little bigger" when you went on.']
    assert [m["code"] for m in edits(sent)] == [SEND]


async def test_trying_a_stopped_message_again_brings_what_was_pointed_at(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    gate = slow_first(brain, lambda n: [Say("Done thinking.")])
    brain.fast_script = [[], [], [swap("Go", "Send")]]
    d.on_typed("make this say send", BUTTON)
    await asyncio.sleep(0.1)
    d.on_typed("and blue")
    await asyncio.sleep(0.1)
    gate.set()
    await settled(d)
    d.on_again(of(sent, "cant")[0]["turn"], "again")
    await d.wait_idle()
    ctx = [call for call in brain.calls if call[0] == "fast"][-1][1]
    assert ctx.new == "make this say send" and [rest.target.line for rest in ctx.pointed.rests] == [1]


async def test_words_heard_with_the_microphone_open_that_were_overtaken_are_let_go_quietly(first):  # noqa: F811
    d, brain, sent, canvas, say = first
    canvas.append({"ok": True, **look([], id="try", since="base")})
    gate = slow_first(brain, lambda n: [Say("Done thinking.")])
    brain.fast_script = [[swap("<button>", "<button class='w'>", "Wide")], [swap("Go", "Send")]]
    d.on_final("make it wide")  # not sent on purpose: held back, and looked at again
    await asyncio.sleep(0.2)
    d.on_final("make it say send")
    await asyncio.sleep(0.2)
    gate.set()
    await settled(d)
    assert not of(sent, "cant")
