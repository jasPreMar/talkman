import asyncio
import logging

import pytest
from livekit.agents import APIStatusError

from pablo.budget import Budget
from pablo.director import MAX_REPAIRS, Director
from pablo.ops import Edit, Escalate, Insert, Lines, Patch, Replay, Say, Show, Sub

STARTER = "<button>Go</button>\n"


class FakeBrain:
    """Plays scripted operations. A gate holds a fast call silent until it is set.
    An exception in a script is raised when the call reaches it."""

    def __init__(self):
        self.fast_script: list[list] = []
        self.slow_script: list[list] = []
        self.retry_script: list[list] = []
        self.repair_script: list[list] = []
        self.fast_gates: list[asyncio.Event | None] = []
        self.calls: list[tuple] = []
        self.cancelled: list[str] = []
        self.slow_gate: asyncio.Event | None = None

    async def _play(self, script):
        for op in script.pop(0) if script else []:
            if isinstance(op, Exception):
                raise op
            yield op

    async def fast(self, ctx):
        self.calls.append(("fast", ctx))
        gate = self.fast_gates.pop(0) if self.fast_gates else None
        script = self.fast_script.pop(0) if self.fast_script else []
        try:
            if gate:
                await gate.wait()
            for op in script:
                if isinstance(op, Exception):
                    raise op
                yield op
        except (asyncio.CancelledError, GeneratorExit):
            self.cancelled.append(ctx.new)
            raise

    async def slow(self, ctx, brief):
        self.calls.append(("slow", ctx, brief))
        if self.slow_gate:
            await self.slow_gate.wait()
        async for op in self._play(self.slow_script):
            yield op

    def retry(self, ctx, error):
        self.calls.append(("retry", ctx, error))
        return self._play(self.retry_script)

    def repair(self, ctx, error):
        self.calls.append(("repair", ctx, error))
        return self._play(self.repair_script)

    def kinds(self):
        return [c[0] for c in self.calls]


@pytest.fixture
async def rig():
    brain = FakeBrain()
    sent: list[dict] = []
    spoken: list[str] = []

    async def send(msg):
        sent.append(msg)

    async def speak(text):
        spoken.append(text)

    d = Director(brain, send, speak, starter=STARTER)
    d.settle_s = 0.05
    d.fanout = 1  # tests that want racing copies turn it on
    d.start()
    await d.on_hello([], None)
    await d.wait_idle()
    yield d, brain, sent, spoken
    await d.aclose()


def states(sent):
    return [m for m in sent if m["t"] == "state"]


def swap(a, b, label=None):
    return Edit(label or b, [(a, b)])


async def test_hello_with_no_states_sends_ready_then_starter(rig):
    d, brain, sent, _ = rig
    assert sent[0] == {"t": "ready"}
    assert states(sent)[0]["kind"] == "start" and states(sent)[0]["code"] == STARTER
    await d.on_hello([], None)
    assert len(states(sent)) == 1  # a repeated hello does not restart


async def test_final_runs_one_call_and_each_edit_builds_on_the_last(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "Send"), swap("Send", "Submit"), swap("Submit", "Create")]]
    d.on_final("should it say send, submit, create?")
    await d.wait_idle()
    got = states(sent)[1:]
    assert [s["label"] for s in got] == ["Send", "Submit", "Create"]
    assert got[-1]["code"] == "<button>Create</button>\n"
    assert [s["parent"] for s in got] == ["s1", "s2", "s3"]
    assert all(s["cause"] == "should it say send, submit, create?" for s in got)
    assert brain.kinds() == ["fast"]
    statuses = [m["status"] for m in sent if m["t"] == "activity"]
    assert statuses == ["thinking", "idle"]


async def test_show_sends_a_jump_and_first_resolves(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "Send"), swap("Send", "Submit")], [Show("s2")], [Show("first")]]
    d.on_final("send or submit")
    await d.wait_idle()
    d.on_final("send i guess")
    await d.wait_idle()
    jump = states(sent)[-1]
    assert (jump["kind"], jump["code"], jump["label"]) == ("jump", "<button>Send</button>\n", "Back to: Send")
    d.on_final("how it started")
    await d.wait_idle()
    assert states(sent)[-1]["code"] == STARTER


async def test_replay_and_say(rig):
    d, brain, sent, spoken = rig
    brain.fast_script = [[Replay(), Say("Here it is.")]]
    d.on_final("play it back")
    await d.wait_idle()
    assert {"t": "replay"} in sent
    assert {"t": "say", "text": "Here it is."} in sent
    assert spoken == ["Here it is."]


async def test_failed_patch_sends_nothing_and_asks_for_a_reissue(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Nope", "Send"), swap("Send", "Later")]]
    brain.retry_script = [[swap("Go", "Send")]]
    d.on_final("make it say send")
    await d.wait_idle()
    assert brain.kinds() == ["fast", "retry"]  # the retry stays on the fast brain
    assert "could not be applied" in brain.calls[1][2]
    got = states(sent)[1:]
    assert [s["code"] for s in got] == ["<button>Send</button>\n"]


async def test_failed_patch_twice_is_dropped(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Nope", "Send")]]
    brain.retry_script = [[swap("Still nope", "Send")]]
    d.on_final("make it say send")
    await d.wait_idle()
    assert len(states(sent)) == 1
    assert [m for m in sent if m["t"] == "drop"]


async def test_escalate_runs_slow_brain_and_serializes_writers(rig):
    d, brain, sent, _ = rig
    brain.slow_gate = asyncio.Event()
    brain.fast_script = [[Escalate("add a toolbar")], [swap("Go", "Send")]]
    brain.slow_script = [[swap("<button>", "<nav/>\n<button>", "Toolbar")]]
    d.on_final("add a toolbar with icons")
    await asyncio.sleep(0.02)
    d.on_final("and make it say send")
    await asyncio.sleep(0.02)
    assert brain.kinds() == ["fast", "slow"]  # second writer has not started
    assert any(m.get("status") == "building" for m in sent)
    brain.slow_gate.set()
    await d.wait_idle()
    assert brain.kinds() == ["fast", "slow", "fast"]
    assert states(sent)[-1]["code"] == "<nav/>\n<button>Send</button>\n"
    assert brain.calls[1][2] == "add a toolbar"


async def test_render_failure_of_head_is_repaired(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "{broken")]]
    brain.repair_script = [[swap("{broken", "Fixed")]]
    d.on_final("break it")
    await d.wait_idle()
    bad = states(sent)[-1]
    d.on_result(bad["id"], False, "SyntaxError: unexpected token")
    await d.wait_idle()
    fixed = states(sent)[-1]
    assert fixed["kind"] == "repair" and fixed["code"] == "<button>Fixed</button>\n"
    assert fixed["parent"] == "s1" and fixed["label"] == bad["label"]
    assert "SyntaxError" in brain.calls[-1][2]
    assert brain.calls[-1][1].code == "<button>{broken</button>\n"
    assert bad["id"] not in d.doc.states


async def test_render_failure_gives_up_after_max_repairs(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "bad0")]]
    brain.repair_script = [[swap(f"bad{i}", f"bad{i + 1}")] for i in range(MAX_REPAIRS + 2)]
    d.on_final("break it")
    await d.wait_idle()
    for _ in range(MAX_REPAIRS + 1):
        d.on_result(states(sent)[-1]["id"], False, "boom")
        await d.wait_idle()
    assert brain.kinds().count("repair") == MAX_REPAIRS
    assert [m for m in sent if m["t"] == "drop"]
    assert d.doc.head.id == "s1"


async def test_render_failure_of_superseded_state_is_only_discarded(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "A"), swap("A", "B")]]
    d.on_final("a then b")
    await d.wait_idle()
    d.on_result("s2", False, "boom")
    await d.wait_idle()
    assert brain.kinds() == ["fast"]
    assert d.doc.order == ["s1", "s3"]


async def test_interim_waits_for_two_words_or_settle(rig):
    d, brain, sent, _ = rig
    d.min_new_words = 2
    brain.fast_script = [[], [swap("Go", "Send")]]
    d.on_interim("send")
    await asyncio.sleep(0.01)
    assert brain.kinds() == []  # one word, not settled yet
    await asyncio.sleep(0.08)
    assert brain.kinds() == ["fast"]  # settled
    d.on_interim("send it now")
    await d.wait_idle()
    assert brain.kinds() == ["fast", "fast"]  # two new words, no waiting
    assert brain.calls[-1][1].new == "send it now"


async def test_handled_words_are_not_sent_again(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "Send")], [swap("Send", "Submit")]]
    d.on_interim("should it say send")
    await d.wait_idle()
    d.on_interim("should it say send submit maybe")
    await d.wait_idle()
    assert brain.calls[-1][1].new == "submit maybe"
    assert brain.calls[-1][1].handled == "should it say send"
    d.on_final("Should it say send, submit maybe?")
    await d.wait_idle()
    assert brain.kinds() == ["fast", "fast"]  # the final adds nothing new


async def test_no_op_final_is_marked_handled_and_not_retried(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[], [swap("Go", "Send")]]
    d.on_final("okay let's get started")
    await d.wait_idle()
    d.on_final("make it say send")
    await d.wait_idle()
    assert brain.calls[-1][1].new == "make it say send"
    assert brain.calls[-1][1].handled == "okay let's get started"


async def test_edit_after_view_change_builds_on_the_viewed_state(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "A"), swap("A", "B")], [swap("Go", "Red")]]
    d.on_final("a then b")
    await d.wait_idle()
    d.on_view("s1")
    d.on_final("make it red")
    await d.wait_idle()
    assert brain.calls[-1][1].code == STARTER
    tail = states(sent)[-2:]
    assert [s["kind"] for s in tail] == ["jump", "edit"]
    assert tail[1]["code"] == "<button>Red</button>\n"
    assert d.doc.order == ["s1", "s2", "s3", "s4", "s5"]


async def test_typed_text_triggers_immediately(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "Typed")]]
    d.on_typed("make it say typed")
    await d.wait_idle()
    assert states(sent)[-1]["code"] == "<button>Typed</button>\n"


async def test_hello_with_states_loads_them(rig):
    brain = FakeBrain()
    sent = []

    async def send(msg):
        sent.append(msg)

    d = Director(brain, send, starter=STARTER)
    d.start()
    await d.on_hello(
        [
            {"id": "s1", "parent": None, "code": "a", "label": "Start", "cause": "", "kind": "start"},
            {"id": "s2", "parent": "s1", "code": "b", "label": "B", "cause": "", "kind": "edit"},
        ],
        "s2",
    )
    assert states(sent) == []
    assert d.doc.head.code == "b"
    await d.aclose()


# -- racing ---------------------------------------------------------------------


async def test_one_new_word_is_enough_to_act(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "Submit")]]
    d.on_interim("submit")
    await d.wait_idle()
    assert states(sent)[-1]["code"] == "<button>Submit</button>\n"


async def test_newer_words_do_not_wait_for_a_silent_call(rig):
    d, brain, sent, _ = rig
    gate = asyncio.Event()
    brain.fast_gates = [gate, None]
    brain.fast_script = [[], [swap("Go", "Blue")]]
    d.on_interim("make the")
    await asyncio.sleep(0.01)
    d.on_interim("make the button blue")
    await asyncio.sleep(0.02)
    assert states(sent)[-1]["code"] == "<button>Blue</button>\n"  # while the first call is still silent
    assert brain.cancelled == ["make the"]
    gate.set()
    await d.wait_idle()
    assert brain.kinds() == ["fast", "fast"]


async def test_first_answer_wins_and_the_unseen_words_get_their_own_call(rig):
    d, brain, sent, _ = rig
    older, newer = asyncio.Event(), asyncio.Event()
    brain.fast_gates = [older, newer]
    brain.fast_script = [[swap("Go", "Blue")], [swap("Go", "Never")], [swap("Blue", "Blue and round")]]
    d.on_interim("make it blue")
    await asyncio.sleep(0.01)
    d.on_interim("make it blue and round")
    await asyncio.sleep(0.01)
    older.set()
    await d.wait_idle()
    assert brain.cancelled == ["make it blue and round"]
    assert brain.calls[2][1].new == "and round"
    assert brain.calls[2][1].handled == "make it blue"
    assert brain.calls[2][1].sentence == "make it blue and round"
    assert states(sent)[-1]["code"] == "<button>Blue and round</button>\n"
    assert len(states(sent)) == 3


async def test_two_copies_race_and_only_the_first_answer_is_applied(rig):
    d, brain, sent, _ = rig
    d.fanout = 2
    gate = asyncio.Event()
    brain.fast_gates = [gate, None]
    brain.fast_script = [[swap("Go", "Slow")], [swap("Go", "Fast")]]
    d.on_final("make it fast")
    await asyncio.sleep(0.03)
    assert states(sent)[-1]["code"] == "<button>Fast</button>\n"
    assert brain.kinds() == ["fast", "fast"]
    assert brain.calls[0][1].new == brain.calls[1][1].new
    assert brain.cancelled == ["make it fast"]  # the silent copy
    gate.set()
    await d.wait_idle()
    assert len(states(sent)) == 2  # the slow copy's edit never applied


async def test_a_twin_still_gets_to_answer_after_the_other_found_nothing(rig):
    d, brain, sent, _ = rig
    d.fanout = 2
    first, second = asyncio.Event(), asyncio.Event()
    brain.fast_gates = [first, second]
    brain.fast_script = [[], [swap("Go", "Rounder")]]
    d.on_final("make it rounder")
    await asyncio.sleep(0.01)
    first.set()
    await asyncio.sleep(0.01)
    assert len(states(sent)) == 1 and d.transcript.has_new()  # not settled yet
    second.set()
    await d.wait_idle()
    assert states(sent)[-1]["code"] == "<button>Rounder</button>\n"
    assert brain.cancelled == []


async def test_words_are_settled_once_both_copies_find_nothing(rig):
    d, brain, sent, _ = rig
    d.fanout = 2
    brain.fast_script = [[], []]
    d.on_final("hmm let me think")
    await d.wait_idle()
    assert brain.kinds() == ["fast", "fast"]
    assert len(states(sent)) == 1
    assert not d.transcript.has_new()


async def test_at_most_two_sets_of_words_in_flight(rig):
    d, brain, sent, _ = rig
    gates = [asyncio.Event() for _ in range(3)]
    brain.fast_gates = list(gates)
    for text in ("a", "a b", "a b c"):
        d.on_interim(text)
        await asyncio.sleep(0.01)
    assert brain.cancelled == ["a"]  # the oldest made room for the newest
    for gate in gates:
        gate.set()
    await d.wait_idle()


async def test_view_change_restarts_calls_against_the_viewed_state(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "A")]]
    d.on_final("make it a")
    await d.wait_idle()
    gate = asyncio.Event()
    brain.fast_gates = [gate]
    brain.fast_script = [[swap("A", "Stale")], [swap("Go", "Red")]]
    d.on_interim("make it red")
    await asyncio.sleep(0.01)
    d.on_view("s1")
    await d.wait_idle()
    assert brain.cancelled == ["make it red"]
    assert brain.calls[-1][1].code == STARTER
    assert states(sent)[-1]["code"] == "<button>Red</button>\n"


# -- line-addressed patches ------------------------------------------------------

PAGE = "<main>\n  <h1>Title</h1>\n  <button>Go</button>\n</main>\n"


@pytest.fixture
async def page_rig():
    brain = FakeBrain()
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    d = Director(brain, send, starter=PAGE)
    d.fanout = 1
    d.start()
    await d.on_hello([], None)
    await d.wait_idle()
    yield d, brain, sent
    await d.aclose()


async def test_line_numbers_refer_to_the_file_as_shown_for_the_whole_reply(page_rig):
    d, brain, sent = page_rig
    brain.fast_script = [
        [
            Patch("Subtitle", [Insert(2, "  <p>Sub</p>")]),
            Patch("Label: Send", [Sub(3, "Go", "Send")]),
            Patch("Label: Submit", [Sub(3, "Send", "Submit")]),
            Patch("Bigger title", [Lines(2, 2, '  <h1 class="big">Title</h1>')]),
        ]
    ]
    d.on_final("add a subtitle, then send or submit, and a bigger title")
    await d.wait_idle()
    got = states(sent)[1:]
    assert [s["label"] for s in got] == ["Subtitle", "Label: Send", "Label: Submit", "Bigger title"]
    assert got[-1]["code"] == '<main>\n  <h1 class="big">Title</h1>\n  <p>Sub</p>\n  <button>Submit</button>\n</main>\n'


async def test_a_failed_line_patch_is_reissued_and_never_half_applied(page_rig):
    d, brain, sent = page_rig
    brain.fast_script = [[Patch("Both", [Sub(3, "Go", "Send"), Sub(2, "Nope", "x")])]]
    brain.retry_script = [[Patch("Both", [Sub(3, "Go", "Send")])]]
    d.on_final("rename it")
    await d.wait_idle()
    assert brain.kinds() == ["fast", "retry"]
    assert "line 2 does not contain" in brain.calls[1][2]
    assert [s["code"] for s in states(sent)[1:]] == [PAGE.replace("Go", "Send")]


async def test_line_patch_against_a_file_that_changed_is_reissued(page_rig):
    d, brain, sent = page_rig
    brain.fast_script = [[Patch("One", [Sub(3, "Go", "One")])]]
    d.on_final("call it one")
    await d.wait_idle()
    # This reply goes back first, so its line numbers no longer describe the file on screen.
    brain.fast_script = [[Show("s1"), Patch("Two", [Sub(3, "One", "Two")])]]
    brain.retry_script = [[Patch("Two", [Sub(3, "Go", "Two")])]]
    d.on_final("go back and call it two")
    await d.wait_idle()
    assert brain.kinds() == ["fast", "fast", "retry"]
    assert "stale" in brain.calls[-1][2]
    assert states(sent)[-1]["code"] == PAGE.replace("Go", "Two")


# -- failures of the model service ---------------------------------------------------


class FailingBrain(FakeBrain):
    async def fast(self, ctx):
        self.calls.append(("fast", ctx))
        raise RuntimeError("Error code: 429, LLM token credit quota exceeded")
        yield  # pragma: no cover


async def test_model_failure_is_reported_once_and_the_loop_keeps_running():
    brain = FailingBrain()
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    d = Director(brain, send, starter=STARTER)
    d.fanout = 2
    d.start()
    await d.on_hello([], None)
    d.on_final("make it blue")
    await d.wait_idle()
    d.on_final("make it red")
    await d.wait_idle()
    problems = [m for m in sent if m["t"] == "problem"]
    assert len(problems) == 1 and "quota is used up" in problems[0]["text"]
    assert brain.kinds() == ["fast"] * 4
    assert sent[-1] == {"t": "activity", "status": "idle", "detail": ""}
    await d.aclose()


# -- one instruction, one state ----------------------------------------------------------


async def test_consecutive_patches_with_the_same_label_amend_one_state(page_rig):
    d, brain, sent = page_rig
    brain.fast_script = [
        [
            Patch("Green", [Sub(2, "Title", "Green title")]),
            Patch("Green", [Sub(3, "Go", "Green go")]),
            Patch("Bigger", [Sub(2, "<h1>", '<h1 class="big">')]),
        ]
    ]
    d.on_final("make it green and bigger")
    await d.wait_idle()
    got = states(sent)[1:]
    assert [(s["label"], s.get("replaces")) for s in got] == [("Green", None), ("Green", "s2"), ("Bigger", None)]
    assert d.doc.order == ["s1", "s3", "s4"]
    assert d.doc.states["s3"].parent == "s1"
    assert "Green title" in got[1]["code"] and "Green go" in got[1]["code"]


async def test_a_patch_without_a_label_is_named_after_the_words(page_rig):
    d, brain, sent = page_rig
    brain.fast_script = [[Patch("", [Sub(3, "Go", "Send")])]]
    d.on_final("And center everything.")
    await d.wait_idle()
    assert states(sent)[-1]["label"] == "And center everything"


# -- mishearings ---------------------------------------------------------------------------


async def test_state_made_from_misheard_words_is_reverted_and_the_real_words_asked(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "Send")], [swap("Go", "Centered")]]
    d.on_interim("And send")
    await d.wait_idle()
    assert states(sent)[-1]["code"] == "<button>Send</button>\n"
    d.on_final("And center everything.")
    await d.wait_idle()
    got = states(sent)
    assert [s["kind"] for s in got] == ["start", "edit", "jump", "edit"]
    assert got[2]["code"] == STARTER
    assert brain.calls[-1][1].new == "And center everything."
    assert brain.calls[-1][1].code == STARTER
    assert got[3]["code"] == "<button>Centered</button>\n"
    assert d.doc.order == ["s1", "s2", "s3", "s4"]  # nothing is deleted from the recording


async def test_words_confirmed_by_the_final_are_not_reverted(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "Blue")]]
    d.on_interim("make it blue")
    await d.wait_idle()
    d.on_final("Make it blue.")
    await d.wait_idle()
    assert [s["kind"] for s in states(sent)] == ["start", "edit"]
    assert brain.kinds() == ["fast"]


async def test_mishearing_with_nothing_done_just_asks_again(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[], [swap("Go", "Centered")]]
    d.on_interim("And send")
    await d.wait_idle()
    d.on_interim("And center everything")
    await d.wait_idle()
    assert [s["kind"] for s in states(sent)] == ["start", "edit"]
    assert brain.calls[-1][1].new == "And center everything"


async def test_an_old_mishearing_does_not_revert_later_work(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Go", "Blue")], [swap("Blue", "Blue!")], [swap("Blue!", "Red")]]
    d.on_interim("make it blue")
    await d.wait_idle()
    d.on_final("Make it blue.")  # confirmed
    d.on_final("And louder.")
    await d.wait_idle()
    d.on_interim("now read")
    await d.wait_idle()
    d.on_final("Now red.")  # "read" was a mishearing, but nothing was built on it yet... except Red
    await d.wait_idle()
    kinds = [s["kind"] for s in states(sent)]
    assert kinds.count("jump") <= 1
    assert "<button>Blue!</button>\n" in [s["code"] for s in states(sent)]  # confirmed work survives


# -- finishing a sentence that was already acted on -----------------------------------------


async def test_tail_of_an_acted_sentence_takes_the_first_answer(rig):
    d, brain, sent, _ = rig
    d.fanout = 2
    brain.fast_script = [[swap("Go", "Shadow")], [swap("Go", "Never")]]
    d.on_interim("give it a soft")
    await d.wait_idle()
    first, second = asyncio.Event(), asyncio.Event()
    brain.fast_gates = [first, second]
    brain.fast_script = [[], [swap("Shadow", "Shadow twice")]]
    d.on_final("Give it a soft shadow.")
    await asyncio.sleep(0.01)
    first.set()
    await d.wait_idle()
    assert brain.calls[-1][1].sentence == "Give it a soft shadow."
    assert states(sent)[-1]["code"] == "<button>Shadow</button>\n"  # not applied twice
    assert brain.cancelled[-1] == "shadow."


# -- pointing -----------------------------------------------------------------------------


def _target(id, line, tag, text=""):
    from pablo.pointing import Target

    return Target(id=id, line=line, tag=tag, text=text)


async def test_spoken_words_carry_what_the_pointer_was_on(rig):
    d, brain, sent, _ = rig
    d.on_point(_target(1, 1, "button", "Go"), None, 1)
    d.on_final("make this bigger")
    await d.wait_idle()
    pointed = brain.calls[0][1].pointed
    assert [r.target.tag for r in pointed.rests] == ["button"] and pointed.rests[0].here
    assert pointed.selected is None


async def test_typed_words_carry_only_the_selection(rig):
    d, brain, sent, _ = rig
    d.on_point(_target(1, 1, "button", "Go"), _target(2, 1, "span"), 1)
    d.on_typed("make this bigger")
    await d.wait_idle()
    pointed = brain.calls[0][1].pointed
    assert pointed.rests == () and pointed.selected.tag == "span"


async def test_nothing_pointed_at_leaves_the_context_empty(rig):
    d, brain, sent, _ = rig
    d.on_final("make the button bigger")
    await d.wait_idle()
    assert not brain.calls[0][1].pointed


async def test_the_pointer_goes_with_the_words_to_the_builder_and_to_a_retry(rig):
    d, brain, sent, _ = rig
    d.on_point(_target(1, 1, "button", "Go"), None, 1)
    brain.fast_script = [[Escalate("Add a menu here")], [swap("Missing", "X")]]
    brain.slow_script = [[swap("Go", "Menu")]]
    d.on_final("add a menu here")
    await d.wait_idle()
    assert brain.kinds() == ["fast", "slow"]
    assert brain.calls[1][1].pointed.rests[0].target.tag == "button"
    d.on_final("and make this red")
    await d.wait_idle()
    assert brain.kinds() == ["fast", "slow", "fast", "retry"]
    assert brain.calls[3][1].pointed.rests[0].target.tag == "button"


async def test_an_unreadable_operation_is_asked_for_again(rig):
    from pablo.ops import Malformed

    d, brain, sent, _ = rig
    brain.fast_script = [[Malformed("Send", 'a <sub> needs " ==> "')]]
    brain.retry_script = [[swap("Go", "Send")]]
    d.on_final("make it say send")
    await d.wait_idle()
    assert brain.kinds() == ["fast", "retry"]
    assert "==>" in brain.calls[1][2]
    assert states(sent)[-1]["code"] == "<button>Send</button>\n"


async def test_a_rate_limit_is_not_reported_as_used_up_credits():
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    d = Director(FakeBrain(), send, starter=STARTER)
    err = RuntimeError(
        "LLM token/min rate limit exceeded, category: MaxConcurrentGatewayLLMTpm, status: QuotaStatusExceeded"
    )
    await d._problem(err)
    text = sent[-1]["text"]
    assert "rate limited" in text and "clears within a minute" in text and "credit" not in text


async def test_a_saved_session_with_nothing_designed_starts_from_the_current_starter():
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    brain = FakeBrain()
    d = Director(brain, send, starter=STARTER)
    d.settle_s = 0.05
    d.fanout = 1
    d.start()
    old = {"id": "s1", "parent": None, "code": "<old starter/>\n", "label": "Start", "cause": "", "kind": "start"}
    await d.on_hello([old], "s1")
    d.on_typed("a button")
    await d.wait_idle()
    assert brain.calls[0][1].code == STARTER
    await d.aclose()


async def test_a_project_file_keeps_its_own_content_and_is_named_to_the_brains():
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    brain = FakeBrain()
    d = Director(brain, send, starter=STARTER)
    d.settle_s = 0.05
    d.fanout = 1
    d.start()
    real = {"id": "s1", "parent": None, "code": "export function Dock() {}\n", "label": "Start", "cause": "", "kind": "start"}
    await d.on_hello([real], "s1", "web/src/components/Dock.tsx")
    d.on_typed("make it wider")
    await d.wait_idle()
    ctx = brain.calls[0][1]
    assert ctx.code == "export function Dock() {}\n"  # not swapped for the empty starter
    assert ctx.project == "web/src/components/Dock.tsx"
    await d.aclose()


# -- slowing down near the model service's per-minute limit ------------------

def refusal() -> Exception:
    """What the SDK raises when the service turns a request away, built the way
    the SDK builds it, with the body the service sent on 2026-11-30."""
    body = (
        "LLM token/min rate limit exceeded, category: MaxConcurrentGatewayLLMTpm, remaining_limit: 0, "
        "current_usage: 218232, session_id: masked, project_id: p_masked, status: QuotaStatusExceeded"
    )
    return APIStatusError("Error code: 429", status_code=429, request_id=None, body=body, retryable=True)


class Clock:
    def __init__(self, at: float = 1_000.0) -> None:
        self.at = at

    def __call__(self) -> float:
        return self.at

    def tick(self, seconds: float) -> None:
        self.at += seconds


def with_budget(d: Director, used: int) -> Clock:
    """Give the director a limit of 1,000 tokens a minute, `used` of them already sent."""
    clock = Clock()
    d.budget = Budget(1_000, requests=1_000_000, clock=clock, chars_per_token=1.0)
    for _ in range(used // 10):
        d.budget.spend(10)
    return clock


def said(sent):
    return [m["text"] for m in sent if m["t"] == "say"]


async def test_past_half_the_limit_a_question_is_asked_once_instead_of_raced(rig):
    d, brain, sent, _ = rig
    d.fanout = 2
    with_budget(d, 500)
    gates = [asyncio.Event(), asyncio.Event()]
    brain.fast_gates = list(gates)
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_final("make it say send")
    await asyncio.sleep(0.02)  # long enough for every copy to have been asked
    assert brain.kinds() == ["fast"]
    for gate in gates:
        gate.set()
    await d.wait_idle()
    assert states(sent)[-1]["code"] == "<button>Send</button>\n"


async def test_past_three_quarters_only_the_end_of_a_phrase_is_acted_on(rig):
    d, brain, sent, _ = rig
    with_budget(d, 750)
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_interim("make it say")
    await asyncio.sleep(0.08)  # long enough for the words to settle
    await d.wait_idle()
    assert brain.kinds() == []
    d.on_final("make it say send")
    await d.wait_idle()
    assert brain.kinds() == ["fast"]
    assert states(sent)[-1]["code"] == "<button>Send</button>\n"


async def test_typed_words_are_acted_on_past_three_quarters(rig):
    d, brain, sent, _ = rig
    with_budget(d, 750)
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_typed("make it say send")
    await d.wait_idle()
    assert states(sent)[-1]["code"] == "<button>Send</button>\n"


async def test_at_the_limit_it_says_it_is_waiting_then_asks_once_there_is_room(rig):
    d, brain, sent, _ = rig
    d.hold_check_s = 0.01
    clock = with_budget(d, 950)
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_final("make it say send")
    await asyncio.sleep(0.03)
    await d.wait_idle()
    assert brain.kinds() == []
    assert len(said(sent)) == 1 and "per-minute limit" in said(sent)[0]
    assert not [m for m in sent if m["t"] == "problem"]  # waiting is not a failure
    clock.tick(61)
    await asyncio.sleep(0.05)
    await d.wait_idle()
    assert [c[1].new for c in brain.calls] == ["make it say send"]
    assert states(sent)[-1]["code"] == "<button>Send</button>\n"
    assert len(said(sent)) == 1  # said once, not every time it looked


async def test_a_refused_call_is_asked_again_once_there_is_room(rig):
    d, brain, sent, _ = rig
    d.hold_check_s = 0.01
    clock = with_budget(d, 0)
    brain.fast_script = [[refusal()], [swap("Go", "Send")]]
    d.on_final("make it say send")
    await asyncio.sleep(0.03)
    await d.wait_idle()
    assert brain.kinds() == ["fast"]
    assert d.budget.used() == 218_232  # what the service said it had counted
    assert len(said(sent)) == 1 and "per-minute limit" in said(sent)[0]
    assert not [m for m in sent if m["t"] == "problem"]
    clock.tick(61)
    await asyncio.sleep(0.05)
    await d.wait_idle()
    assert [c[1].new for c in brain.calls] == ["make it say send", "make it say send"]
    assert states(sent)[-1]["code"] == "<button>Send</button>\n"


async def test_a_refusal_after_part_of_the_work_landed_is_reported_and_not_repeated(rig):
    d, brain, sent, _ = rig
    d.hold_check_s = 0.01
    clock = with_budget(d, 0)
    brain.fast_script = [[swap("Go", "Send"), refusal()]]
    d.on_final("make it say send and add a second button")
    await asyncio.sleep(0.03)
    await d.wait_idle()
    assert states(sent)[-1]["code"] == "<button>Send</button>\n"
    assert "rate limited" in [m for m in sent if m["t"] == "problem"][0]["text"]
    clock.tick(61)
    await asyncio.sleep(0.05)
    await d.wait_idle()
    assert brain.kinds() == ["fast"]  # doing the first part twice would be worse


async def test_the_log_says_when_the_level_changes(rig, caplog):
    d, brain, sent, _ = rig
    caplog.set_level(logging.INFO, logger="pablo.director")
    with_budget(d, 500)
    d.on_final("make it say send")
    await d.wait_idle()
    assert any("eased" in r.getMessage() and "500 of 1000" in r.getMessage() for r in caplog.records)
