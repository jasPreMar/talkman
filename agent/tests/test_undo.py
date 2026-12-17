"""Taking back one change and keeping what was done after it."""

from talkman.undo import take_back

BEFORE = """export default function App() {
  return (
    <div className="card">
      <h2 className="title">Pro</h2>
      <p className="price">$29</p>
      <button className="buy">Buy</button>
    </div>
  );
}
"""
# The change in question: a shadow on the card.
AFTER = BEFORE.replace('className="card"', 'className="card shadow"')


def test_a_change_is_taken_back_and_later_ones_are_kept():
    now = AFTER.replace("$29", "$39").replace('className="buy"', 'className="buy wide"')
    assert take_back(BEFORE, AFTER, now) == BEFORE.replace("$29", "$39").replace('className="buy"', 'className="buy wide"')


def test_taking_back_the_latest_change_gives_the_file_before_it():
    assert take_back(BEFORE, AFTER, AFTER) == BEFORE


def test_added_lines_are_taken_out_again():
    after = BEFORE.replace("      <p className=\"price\">$29</p>\n", "      <p className=\"price\">$29</p>\n      <small>per month</small>\n")
    now = after.replace("Pro", "Team")
    assert take_back(BEFORE, after, now) == BEFORE.replace("Pro", "Team")


def test_removed_lines_come_back():
    after = BEFORE.replace('      <button className="buy">Buy</button>\n', "")
    now = after.replace("Pro", "Team")
    assert take_back(BEFORE, after, now) == BEFORE.replace("Pro", "Team")


def test_lines_added_since_right_next_to_the_change_are_kept():
    now = AFTER.replace('      <h2 className="title">Pro</h2>\n', '      <span>New</span>\n      <h2 className="title">Pro</h2>\n')
    assert take_back(BEFORE, AFTER, now) == BEFORE.replace('      <h2 className="title">Pro</h2>\n', '      <span>New</span>\n      <h2 className="title">Pro</h2>\n')


def test_a_change_whose_lines_were_changed_again_since_cannot_be_taken_back_cleanly():
    now = AFTER.replace('className="card shadow"', 'className="card shadow rounded"')
    assert take_back(BEFORE, AFTER, now) is None


def test_a_change_made_in_several_places_is_taken_back_in_all_of_them():
    after = BEFORE.replace("title", "heading").replace('className="buy"', 'className="buy big"')
    now = after.replace("$29", "$39")
    assert take_back(BEFORE, after, now) == BEFORE.replace("$29", "$39")


def test_a_change_that_is_no_longer_in_the_file_leaves_it_as_it_is():
    """It was already taken back, by hand or by going back: there is nothing left to undo."""
    assert take_back(BEFORE, AFTER, BEFORE.replace("$29", "$39")) == BEFORE.replace("$29", "$39")


def test_a_change_that_changed_nothing_leaves_the_file_as_it_is():
    assert take_back(BEFORE, BEFORE, AFTER) == AFTER


# -- the edit loop ---------------------------------------------------------------------

import pytest  # noqa: E402

from talkman.director import Director  # noqa: E402
from talkman.ops import Edit, OpParser, Undo  # noqa: E402
from talkman.turns import render  # noqa: E402
from tests.test_director import FakeBrain  # noqa: E402

CARD = "<div>\n  <h2>Pro</h2>\n  <p>$29</p>\n  <button>Buy</button>\n</div>\n"


@pytest.fixture
async def made():
    """A card with three changes made to it, one after the other: s2 a shadow, s3 the price, s4 the button."""
    brain = FakeBrain()
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    d = Director(brain, send, None, starter=CARD)
    d.settle_s = 0.05
    d.fanout = 1
    d.start()
    await d.on_hello([], None)
    await d.wait_idle()

    async def say(words, *script):
        brain.fast_script = [list(script)]
        d.on_final(words)
        await d.wait_idle()

    await say("give it a shadow", Edit("Shadow", [("<div>", "<div class='shadow'>")]))
    await say("make it 39", Edit("Price 39", [("$29", "$39")]))
    await say("call it purchase", Edit("Purchase", [("Buy", "Purchase")]))
    yield d, brain, sent, say
    await d.aclose()


def states(sent):
    return [m for m in sent if m["t"] == "state"]


def test_an_undo_is_read():
    assert OpParser().feed('<undo id="s12"/>') == [Undo("s12")]


async def test_one_change_is_taken_back_and_the_ones_after_it_stay(made):
    d, brain, sent, say = made
    await say("lose the shadow", Undo("s2"))
    state = states(sent)[-1]
    assert state["code"] == "<div>\n  <h2>Pro</h2>\n  <p>$39</p>\n  <button>Purchase</button>\n</div>\n"
    assert (state["kind"], state["label"], state["parent"], state["cause"]) == ("edit", "Undid: Shadow", "s4", "lose the shadow")
    assert render(d.turns.recent()).endswith('designer: lose the shadow\ntalkman: made s5 "Undid: Shadow". On screen: not measured.')


async def test_taking_back_the_latest_change_can_be_asked_for_without_its_name(made):
    d, brain, sent, say = made
    await say("no undo that", Undo("last"))
    assert states(sent)[-1]["code"] == "<div class='shadow'>\n  <h2>Pro</h2>\n  <p>$39</p>\n  <button>Buy</button>\n</div>\n"
    assert states(sent)[-1]["label"] == "Undid: Purchase"


async def test_a_change_that_was_changed_again_since_goes_back_to_the_model_to_do_by_hand(made):
    d, brain, sent, say = made
    await say("a bigger shadow", Edit("Bigger shadow", [("class='shadow'", "class='shadow big'")]))
    brain.retry_script = [[Edit("Shadow removed", [(" class='shadow big'", "")])]]
    await say("lose the first shadow", Undo("s2"))
    kind, ctx, error = brain.calls[-1]
    assert kind == "retry" and 'state s2 "Shadow"' in error and "changed again since" in error
    assert states(sent)[-1]["label"] == "Shadow removed"


async def test_a_state_that_is_not_there_or_is_not_a_change_is_not_taken_back(made):
    d, brain, sent, say = made
    before = len(states(sent))
    await say("undo the gradient", Undo("s99"))
    await say("undo the start", Undo("s1"))
    assert len(states(sent)) == before
    text = render(d.turns.recent())
    assert "talkman: went to take back state s99, and there is no such state" in text
    assert "talkman: went to take back state s1, which is not a change" in text


async def test_a_change_that_is_no_longer_in_the_file_is_not_taken_back_twice(made):
    d, brain, sent, say = made
    await say("lose the shadow", Undo("s2"))
    before = len(states(sent))
    await say("lose the shadow", Undo("s2"))
    assert len(states(sent)) == before
    assert render(d.turns.recent()).endswith('talkman: went to take back state s2 "Shadow", and what it changed is no longer in the file')


async def test_taking_back_starts_from_what_the_designer_is_looking_at(made):
    d, brain, sent, say = made
    d.on_view("s3")  # scrubbed back to before the button was renamed
    await say("lose the shadow", Undo("s2"))
    assert states(sent)[-1]["code"] == "<div>\n  <h2>Pro</h2>\n  <p>$39</p>\n  <button>Buy</button>\n</div>\n"


def test_the_fast_brain_is_told_when_to_take_back_and_when_to_go_back():
    from talkman.prompts import FAST_PROJECT, FAST_SYSTEM

    for system in (FAST_SYSTEM, FAST_PROJECT):
        assert '<undo id="s12"/>' in system and '<show id="s12"/>' in system


# -- saying what changed in a file ---------------------------------------------------------


def test_what_changed_in_a_file_is_said_as_lines_taken_out_and_put_in():
    from talkman.undo import changed_lines

    after = BEFORE.replace('      <button className="buy">Buy</button>', '      <button className="buy" onClick={open}>Buy</button>')
    assert changed_lines(BEFORE, after) == 'took out `<button className="buy">Buy</button>`; put in `<button className="buy" onClick={open}>Buy</button>`'
    assert changed_lines(BEFORE, BEFORE) == ""


def test_a_long_change_is_cut_and_the_rest_counted():
    from talkman.undo import changed_lines

    after = BEFORE + "".join(f"// note {n}\n" for n in range(30))
    text = changed_lines(BEFORE, after, max_lines=4)
    assert text.count("put in") == 4 and text.endswith("and 26 more lines")


def test_the_lines_an_edit_left_changed_are_given_by_their_numbers_in_the_new_file():
    from talkman.undo import changed_at

    after = BEFORE.replace('className="card"', 'className="card shadow"').replace("      <p className=\"price\">$29</p>\n", "      <p className=\"price\">$29</p>\n      <small>per month</small>\n")
    assert changed_at(BEFORE, after) == {3, 6}
    assert changed_at(BEFORE, BEFORE) == set()
    # Lines taken out leave nothing of their own: the lines on either side of where they were stand for them.
    assert changed_at(BEFORE, BEFORE.replace('      <p className="price">$29</p>\n', "")) == {4, 5}
