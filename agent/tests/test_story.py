"""A story: a component shown with the data its story gives it. A change may belong to the
component, which is the design, or to the story's data, and neither is out of reach."""

import pytest

from pablo.director import Director
from pablo.ops import Data, Edit, OpParser
from pablo.pointing import Target
from pablo.prompts import render_context, systems
from tests.test_director import FakeBrain

CARD = "export function Card({ title }) {\n  return <h2>{title}</h2>;\n}\n"
STORY = "import { Card } from '../src/Card';\nexport default { component: Card };\nexport const Empty = { args: { title: 'No projects yet' } };\n"
STORY_FILE = "stories/Card.stories.tsx"
TITLE = Target(id=2, line=2, tag="h2", text="No projects yet", src="<h2>{title}</h2>", key="0", box=(0.0, 0.0, 200.0, 28.0))


@pytest.fixture
async def story():
    brain = FakeBrain()
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    d = Director(brain, send, None, starter="")
    d.settle_s = 0.05
    d.fanout = 1
    d.start()
    await d.on_hello([{"id": "s1", "parent": None, "code": CARD, "label": "Start", "cause": "", "kind": "start"}], None, project="src/Card.tsx")
    await d.wait_idle()

    async def say(words, *scripts, on=TITLE, written=((STORY_FILE, 3),)):
        brain.fast_script = [list(script) for script in scripts]
        d.on_typed(words, on, story=(STORY_FILE, STORY), written=written)
        await d.wait_idle()

    yield d, brain, sent, say
    await d.aclose()


def test_a_change_to_the_storys_data_is_read():
    assert OpParser().feed('<data>the title should read "Welcome back"</data>') == [Data('the title should read "Welcome back"')]
    assert OpParser().feed("<data>  </data>") == []


async def test_the_model_is_given_the_story_and_where_the_thing_pointed_at_is_written(story):
    d, brain, sent, say = story
    await say("change this to welcome back", [])
    ctx = brain.calls[0][1]
    assert ctx.story == (STORY_FILE, STORY) and ctx.written == ((STORY_FILE, 3),)
    question = render_context(ctx, numbered=True)
    assert f'<story path="{STORY_FILE}">' in question and "3| export const Empty = { args: { title: 'No projects yet' } };" in question
    assert f"<written>\n{STORY_FILE} line 3\n</written>" in question
    # And it is told what a story is, and how to change its data.
    assert "<data>" in systems(ctx).fast and "<data>" in systems(ctx).slow


async def test_without_a_story_nothing_of_one_is_said(story):
    d, brain, sent, say = story
    brain.fast_script = [[]]
    d.on_typed("make it bigger")
    await d.wait_idle()
    ctx = brain.calls[0][1]
    assert ctx.story is None and "<story" not in render_context(ctx, numbered=True) and "<data>" not in systems(ctx).fast


async def test_a_change_to_the_storys_data_is_made_in_the_storys_file_as_a_step_of_this_history(story):
    d, brain, sent, say = story
    await say(
        "change this to welcome back",
        [Data("the title should read Welcome back")],
        [Edit("Title reads Welcome back", [("No projects yet", "Welcome back")])],
    )
    # The story's file was put to the model as the file to change.
    kind, ctx = brain.calls[1]
    assert (kind, ctx.project, ctx.code, ctx.new) == ("fast", STORY_FILE, STORY, "change this to welcome back")
    state = [m for m in sent if m["t"] == "state"][-1]
    assert state["label"] == "Title reads Welcome back" and state["code"] == CARD
    assert state["side"] == {"path": STORY_FILE, "before": STORY, "code": STORY.replace("No projects yet", "Welcome back")}


async def test_a_change_to_data_where_there_is_no_story_comes_to_nothing_and_is_not_dropped(story):
    d, brain, sent, say = story
    d.can_try = False
    brain.fast_script = [[Data("the title should read Welcome back")]]
    d.on_typed("change this to welcome back")
    await d.wait_idle()
    await d.wait_looked()
    assert not [m for m in sent if m["t"] == "state" and m["kind"] != "start"]
    assert "there is no story" in "\n".join(deed.text for turn in d.turns.recent() for deed in turn.deeds)


async def test_each_step_carries_the_turn_that_made_it(story):
    """The page tells a change to data alone from one that went with a change to the code
    by which steps one message made."""
    d, brain, sent, say = story
    await say(
        "give it a subtitle",
        [Edit("Card takes a subtitle", [("{ title }", "{ title, subtitle }")]), Data("pass a subtitle")],
        [Edit("Story passes a subtitle", [("'No projects yet' }", "'No projects yet', subtitle: 'Start one' }")])],
    )
    await say("change this to welcome back", [Data("the title should read Welcome back")], [Edit("Title reads Welcome back", [("No projects yet", "Welcome back")])])
    steps = [m for m in sent if m["t"] == "state" and m["kind"] == "edit"]
    assert [("side" in m) for m in steps] == [False, True, True]
    assert steps[0]["turn"] == steps[1]["turn"] != steps[2]["turn"]


def test_a_session_picked_up_again_numbers_its_turns_past_the_saved_ones():
    """Or a new step would share a number with an old one, and be taken to have come of the same message."""
    from pablo.turns import Turns

    turns = Turns()
    turns.load([
        {"id": "s1", "kind": "start", "cause": "", "label": "Start"},
        {"id": "s2", "kind": "edit", "cause": "bigger", "label": "Bigger", "turn": 7},
    ])
    assert turns.upcoming == 8


# -- the version of a story's file to commit, when it cannot be made by a merge ------------------

ORIGINAL = "export const Empty = { args: { title: 'No projects yet' } };\n"
WITH_DATA = "export const Empty = { args: { title: 'Welcome back' } };\n"
WITH_BOTH = "export const Empty = { args: { title: 'Welcome back', subtitle: 'Start one' } };\n"
WANTED = "export const Empty = { args: { title: 'No projects yet', subtitle: 'Start one' } };\n"
ASKED = {"t": "reconcile", "n": 4, "path": STORY_FILE, "original": ORIGINAL, "steps": [{"before": WITH_DATA, "code": WITH_BOTH}]}


def _writes(reply):
    asked: list[tuple[str, str]] = []

    async def write(system, user):
        asked.append((system, user))
        if isinstance(reply, Exception):
            raise reply
        return reply

    return write, asked


async def test_the_slower_model_is_given_the_file_and_the_changes_to_make_on_it():
    from pablo.reconcile import answer

    write, asked = _writes(WANTED)
    assert await answer(ASKED, write) == {"t": "reconciled", "n": 4, "text": WANTED}
    system, user = asked[0]
    assert f'<file path="{STORY_FILE}">\n{ORIGINAL}</file>' in user
    assert f"<before>\n{WITH_DATA}</before>\n<after>\n{WITH_BOTH}</after>" in user
    assert "whole file" in system


async def test_a_file_in_a_code_fence_is_taken_out_of_it():
    from pablo.reconcile import answer

    write, _ = _writes(f"```tsx\n{WANTED}```")
    assert (await answer(ASKED, write))["text"] == WANTED


@pytest.mark.parametrize(
    "reply",
    [
        ORIGINAL,  # nothing was done
        "",  # nothing was written
        WANTED + "=======\n",  # a marker of the edit format was left in it
        RuntimeError("rate limit"),  # the model failed
    ],
)
async def test_an_answer_that_cannot_be_what_was_asked_for_is_no_answer(reply):
    from pablo.reconcile import answer

    write, _ = _writes(reply)
    assert await answer(ASKED, write) == {"t": "reconciled", "n": 4, "text": None}


async def test_a_request_that_is_not_whole_is_answered_with_nothing_and_no_model_is_asked():
    from pablo.reconcile import answer

    write, asked = _writes(WANTED)
    assert await answer({"t": "reconcile", "n": 5, "path": STORY_FILE, "original": ORIGINAL, "steps": []}, write) == {"t": "reconciled", "n": 5, "text": None}
    assert asked == []


# -- what a review of the branch found ------------------------------------------------------------


async def test_a_message_that_comes_without_the_story_is_asked_with_the_story_as_the_last_change_left_it(story):
    """Words said with the microphone left open, or a message tried again, come without it. The
    agent's own change to the story is not to be lost by starting the next from the old text."""
    d, brain, sent, say = story
    await say("change this to welcome back", [Data("title")], [Edit("Title reads Welcome back", [("No projects yet", "Welcome back")])])
    after_first = STORY.replace("No projects yet", "Welcome back")
    brain.fast_script = [[Data("export")], [Edit("Renamed", [("Empty", "Blank")])]]
    d.on_typed("call the story blank")
    await d.wait_idle()
    assert brain.calls[-2][1].story == (STORY_FILE, after_first)
    assert brain.calls[-1][1].code == after_first
    state = [m for m in sent if m["t"] == "state"][-1]
    assert state["side"] == {"path": STORY_FILE, "before": after_first, "code": after_first.replace("Empty", "Blank")}


async def test_two_changes_to_the_story_in_one_reply_are_made_one_on_top_of_the_other(story):
    d, brain, sent, say = story
    await say(
        "welcome back, and call it blank",
        [Data("title"), Data("export")],
        [Edit("Title reads Welcome back", [("No projects yet", "Welcome back")])],
        [Edit("Renamed", [("Empty", "Blank")])],
    )
    state = [m for m in sent if m["t"] == "state"][-1]
    assert state["side"]["code"] == STORY.replace("No projects yet", "Welcome back").replace("Empty", "Blank")


async def test_the_model_is_told_which_story_of_the_file_is_open(story):
    d, brain, sent, say = story
    brain.fast_script = [[]]
    d.on_typed("add three rows", story=(STORY_FILE, STORY, "Empty"))
    await d.wait_idle()
    assert f'<story path="{STORY_FILE}" name="Empty">' in render_context(brain.calls[-1][1], numbered=True)


async def test_the_slower_model_is_given_the_story_and_can_change_its_data(story):
    d, brain, sent, say = story
    brain.rethink_script = [[Data("the title should read Welcome back")]]
    brain.fast_script = [[Edit("Title reads Welcome back", [("No projects yet", "Welcome back")])]]
    d.on_typed("change this to welcome back", TITLE, slower=True, story=(STORY_FILE, STORY), written=((STORY_FILE, 3),))
    await d.wait_idle()
    await d.wait_looked()
    asked = next(call for call in brain.calls if call[0] == "rethink")[1]
    assert asked.story == (STORY_FILE, STORY) and "<data>" in systems(asked).rethink
    state = [m for m in sent if m["t"] == "state"][-1]
    assert state["side"]["code"] == STORY.replace("No projects yet", "Welcome back")
    assert not [m for m in sent if m["t"] == "cant"]


@pytest.mark.parametrize(
    "reply",
    [
        # The data change came over with it: words that are neither in the committed file nor added by the change.
        "export const Empty = { args: { title: 'Welcome back', subtitle: 'Start one' } };\n",
        # Something of the model's own.
        "export const Empty = { args: { title: 'No projects yet', subtitle: 'Start one', loud: true } };\n",
    ],
)
async def test_a_version_to_commit_that_holds_more_than_the_changes_asked_for_is_no_answer(reply):
    from pablo.reconcile import answer

    write, _ = _writes(reply)
    assert await answer(ASKED, write) == {"t": "reconciled", "n": 4, "text": None}
