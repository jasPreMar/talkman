import asyncio

import pytest

from pablo.director import MAX_REPAIRS, Director
from pablo.ops import Edit, Escalate, Replay, Say, Show

STARTER = "<button>Go</button>\n"


class FakeBrain:
    def __init__(self):
        self.fast_script: list[list] = []
        self.slow_script: list[list] = []
        self.repair_script: list[list] = []
        self.calls: list[tuple] = []
        self.slow_gate: asyncio.Event | None = None

    async def _play(self, script):
        for op in script.pop(0) if script else []:
            yield op

    def fast(self, ctx):
        self.calls.append(("fast", ctx))
        return self._play(self.fast_script)

    async def slow(self, ctx, brief):
        self.calls.append(("slow", ctx, brief))
        if self.slow_gate:
            await self.slow_gate.wait()
        async for op in self._play(self.slow_script):
            yield op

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
    brain.repair_script = [[swap("Go", "Send")]]
    d.on_final("make it say send")
    await d.wait_idle()
    assert brain.kinds() == ["fast", "repair"]
    assert "could not be applied" in brain.calls[1][2]
    got = states(sent)[1:]
    assert [s["code"] for s in got] == ["<button>Send</button>\n"]


async def test_failed_patch_twice_is_dropped(rig):
    d, brain, sent, _ = rig
    brain.fast_script = [[swap("Nope", "Send")]]
    brain.repair_script = [[swap("Still nope", "Send")]]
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
