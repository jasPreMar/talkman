"""The session record: what was heard, what each model was asked and answered,
and what the edit loop did with it, written as it happens."""

import asyncio
import json
import os

import pytest

from talkman.brains import InferenceBrain
from talkman.director import BrainContext, Director
from talkman.ops import Edit, Escalate, Show
from talkman.trace import KEEP, Trace, load, open_trace, render
from tests.test_brains import server  # noqa: F401 - a stand-in model server
from tests.test_director import STARTER, FakeBrain, swap


def test_each_event_is_one_line_numbered_in_order(tmp_path):
    trace = Trace(tmp_path / "t.jsonl", clock=lambda: 12.5)
    first = trace.event("heard", text="make it blue", how="final")
    second = trace.event("view", id="s2")
    assert (first, second) == (1, 2)
    assert load(tmp_path / "t.jsonl") == [
        {"n": 1, "at": 12.5, "e": "heard", "text": "make it blue", "how": "final"},
        {"n": 2, "at": 12.5, "e": "view", "id": "s2"},
    ]


def test_a_file_is_written_once_however_often_it_is_named(tmp_path):
    trace = Trace(tmp_path / "t.jsonl")
    a = trace.file("<button>Go</button>\n")
    b = trace.file("<button>Go</button>\n")
    c = trace.file("<button>Send</button>\n")
    assert a == b != c
    files = [e for e in load(tmp_path / "t.jsonl") if e["e"] == "file"]
    assert [(e["hash"], e["code"]) for e in files] == [(a, "<button>Go</button>\n"), (c, "<button>Send</button>\n")]


def test_a_trace_with_nowhere_to_write_still_numbers_its_events():
    trace = Trace(None)
    assert (trace.event("heard", text="x"), trace.event("heard", text="y")) == (1, 2)
    assert trace.file("code")


def test_a_room_gets_its_own_file_and_only_the_newest_are_kept(tmp_path):
    folder = tmp_path / "traces"
    folder.mkdir()
    for i in range(KEEP + 3):
        old = folder / f"20260101-0000{i:02d}-old.jsonl"
        old.write_text("")
        os.utime(old, (1000 + i, 1000 + i))
    trace = open_trace(tmp_path, "room one/two")
    trace.event("start")
    kept = sorted(p.name for p in folder.iterdir())
    assert len(kept) == KEEP
    assert "20260101-000000-old.jsonl" not in kept  # the oldest went
    assert trace.path.parent == folder and trace.path.name.endswith("-room-one-two.jsonl")
    assert load(trace.path)[0]["e"] == "start"


def test_recording_can_be_switched_off(tmp_path, monkeypatch):
    monkeypatch.setenv("TALKMAN_TRACE", "0")
    trace = open_trace(tmp_path, "room")
    trace.event("start")
    assert trace.path is None and not (tmp_path / "traces").exists()


# -- the edit loop -----------------------------------------------------------


@pytest.fixture
async def traced(tmp_path):
    brain = FakeBrain()
    path = tmp_path / "t.jsonl"

    async def send(msg):
        pass

    d = Director(brain, send, None, starter=STARTER, trace=Trace(path))
    d.settle_s = 0.05
    d.fanout = 1
    d.start()
    await d.on_hello([], None)
    await d.wait_idle()

    def events(kind=None):
        return [e for e in load(path) if kind is None or e["e"] == kind]

    yield d, brain, events
    await d.aclose()


async def test_words_are_recorded_as_they_are_heard_and_typed(traced):
    d, brain, events = traced
    d.on_interim("make it")
    d.on_final("make it blue")
    d.on_typed("bigger")
    await d.wait_idle()
    assert [(e["how"], e["text"]) for e in events("heard")] == [
        ("interim", "make it"),
        ("final", "make it blue"),
        ("typed", "bigger"),
    ]


async def test_a_state_sent_to_the_page_is_recorded_with_its_file_kept_once(traced):
    d, brain, events = traced
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_final("make it say send")
    await d.wait_idle()
    state = [e for e in events("sent") if e["t"] == "state"][-1]
    assert (state["id"], state["label"], state["kind"], state["cause"]) == ("s2", "Send", "edit", "make it say send")
    assert "code" not in state
    codes = {e["hash"]: e["code"] for e in events("file")}
    assert codes[state["file"]] == "<button>Send</button>\n"


async def test_words_acted_on_are_recorded_as_handled(traced):
    d, brain, events = traced
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_final("make it say send")
    await d.wait_idle()
    assert [(e["words"], e["why"]) for e in events("handled")] == [("make it say send", "acted")]


async def test_words_the_model_had_nothing_to_do_for_are_recorded(traced):
    d, brain, events = traced
    brain.fast_script = [[]]
    d.on_final("hmm let me think")
    await d.wait_idle()
    assert [(e["words"], e["why"]) for e in events("handled")] == [("hmm let me think", "nothing to do")]


async def test_words_answered_with_something_that_came_to_nothing_are_recorded(traced):
    d, brain, events = traced
    brain.fast_script = [[Show("s99")]]
    d.on_final("go back to the blue one")
    await d.wait_idle()
    assert [(e["words"], e["why"]) for e in events("handled")] == [("go back to the blue one", "answered, nothing done")]


async def test_words_let_go_without_asking_again_are_recorded(traced):
    # Asked while they were still arriving, the model had nothing to do. The finished
    # phrase is the same words, so it is not asked again.
    d, brain, events = traced
    brain.fast_script = [[]]
    d.on_interim("all three")
    await asyncio.sleep(0.1)
    await d.wait_idle()
    d.on_final("all three")
    await d.wait_idle()
    assert [(e["words"], e["why"]) for e in events("handled")] == [("all three", "not asked again")]


async def test_an_edit_that_changes_nothing_is_recorded(traced):
    d, brain, events = traced
    brain.fast_script = [[Edit("Same again", [("Go", "Go")])]]
    d.on_final("make it say go")
    await d.wait_idle()
    assert [(e["label"], e["why"]) for e in events("skip")] == [("Same again", "changed nothing")]


async def test_an_edit_that_does_not_fit_the_file_is_recorded(traced):
    d, brain, events = traced
    brain.fast_script = [[Escalate("build a form")]]
    brain.slow_script = [[swap("Go", "One"), Edit("Step two", [("NOT THERE", "x")]), swap("One", "Three")]]
    d.on_final("build a form")
    await d.wait_idle()
    failed = events("failed")
    assert [e["label"] for e in failed] == ["Step two"]
    assert "NOT THERE" in failed[0]["error"]


async def test_words_cut_for_being_too_many_are_recorded(traced):
    d, brain, events = traced
    brain.fast_script = [[]]
    d.on_final(" ".join(f"w{i}" for i in range(100)))
    await d.wait_idle()
    cut = events("cut")
    assert len(cut) == 1 and cut[0]["words"].split() == [f"w{i}" for i in range(10)]


async def test_undoing_what_was_done_on_misheard_words_is_recorded(traced):
    d, brain, events = traced
    brain.fast_script = [[swap("Go", "Send")], [swap("Go", "Centered")]]
    d.on_interim("And send")
    await d.wait_idle()
    d.on_final("And center everything.")
    await d.wait_idle()
    assert [(e["misheard"], e["states"]) for e in events("revert")] == [("And send", ["s2"])]


async def test_the_page_s_answers_are_recorded(traced):
    d, brain, events = traced
    d.on_result("s1", True)
    d.on_view("s1")
    assert [(e["id"], e["ok"]) for e in events("result")] == [("s1", True)]
    assert [e["id"] for e in events("view")] == ["s1"]


# -- the models --------------------------------------------------------------


def _ctx() -> BrainContext:
    return BrainContext(code="<button>Go</button>\n", head_id="s1", states=[], handled="hello", new="make it say send")


async def test_a_question_and_the_model_s_answer_are_recorded(server, monkeypatch, tmp_path):  # noqa: F811
    url, _ = server
    monkeypatch.setenv("TALKMAN_LOCAL_URL", url)
    trace = Trace(tmp_path / "t.jsonl")
    brain = InferenceBrain(fast_model="local:m", slow_model="local:m", trace=trace)
    [_ async for _ in brain.fast(_ctx())]
    events = load(tmp_path / "t.jsonl")
    ask = next(e for e in events if e["e"] == "ask")
    assert (ask["brain"], ask["model"], ask["new"], ask["turns"], ask["head"]) == (
        "fast",
        "local:m",
        "make it say send",
        "designer: hello",
        "s1",
    )
    codes = {e["hash"]: e["code"] for e in events if e["e"] == "file"}
    assert codes[ask["file"]] == "<button>Go</button>\n"
    assert "screen" not in ask
    reply = next(e for e in events if e["e"] == "reply")
    assert (reply["ask"], reply["text"], reply["ops"], reply["end"]) == (
        ask["n"],
        '<sub line="1" label="Send">Go ==> Send</sub>',
        1,
        "done",
    )


async def test_a_question_is_recorded_with_the_turns_and_the_screen_it_was_given(server, monkeypatch, tmp_path):  # noqa: F811
    from talkman.seen import parse
    from talkman.turns import Turns

    url, _ = server
    monkeypatch.setenv("TALKMAN_LOCAL_URL", url)
    trace = Trace(tmp_path / "t.jsonl")
    brain = InferenceBrain(fast_model="local:m", slow_model="local:m", trace=trace)
    turns = Turns()
    turns.changed("s2", "Send")
    turns.heard("make it say send", "acted")
    seen = parse({"id": "s2", "view": [1200, 800], "elements": [{"line": 1, "tag": "button", "text": "Send", "box": [0, 0, 84, 36]}]})
    ctx = BrainContext(code="<button>Send</button>\n", head_id="s2", states=[], handled="", new="hmm", turns=turns.recent(), screen=seen)
    [_ async for _ in brain.fast(ctx)]
    events = load(tmp_path / "t.jsonl")
    ask = next(e for e in events if e["e"] == "ask")
    assert ask["turns"] == 'designer: make it say send\ntalkman: made s2 "Send". On screen: not measured.'
    codes = {e["hash"]: e["code"] for e in events if e["e"] == "file"}
    assert '1| <button> "Send" 84x36 at 0,0' in codes[ask["screen"]]
    assert any("turns:" in line for line in render(events))


async def test_an_answer_nobody_waited_for_is_recorded_as_stopped(server, monkeypatch, tmp_path):  # noqa: F811
    url, _ = server
    monkeypatch.setenv("TALKMAN_LOCAL_URL", url)
    trace = Trace(tmp_path / "t.jsonl")
    brain = InferenceBrain(fast_model="local:m", slow_model="local:m", trace=trace)
    answer = brain.fast(_ctx())
    await answer.__anext__()
    await answer.aclose()
    reply = next(e for e in load(tmp_path / "t.jsonl") if e["e"] == "reply")
    assert reply["end"] == "stopped" and reply["ops"] == 1


# -- reading it --------------------------------------------------------------


def test_a_record_reads_as_a_timeline():
    lines = render(
        [
            {"n": 1, "at": 100.0, "e": "heard", "how": "final", "text": "make it blue"},
            {"n": 2, "at": 100.5, "e": "sent", "t": "state", "id": "s2", "label": "Blue", "kind": "edit"},
        ]
    )
    assert "0.00" in lines[0] and "make it blue" in lines[0]
    assert "0.50" in lines[1] and "s2" in lines[1] and "Blue" in lines[1]


def test_a_look_at_a_state_shown_by_hand_reads_as_that():
    lines = render([{"n": 1, "at": 1.0, "e": "seen", "id": "s3", "since": "s5", "text": "Nothing in view changed.", "hand": True}])
    assert "s3 since s5, shown by hand: Nothing in view changed." in lines[0]
