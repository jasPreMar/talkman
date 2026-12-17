"""Where a brain's calls go: LiveKit Inference, or `local:<name>` for an
OpenAI-compatible server on this machine. Only the first counts against the
project's per-minute limit."""

import json
import logging

import pytest
from aiohttp import web

from livekit.agents import APIError, inference

from talkman.brains import InferenceBrain, LocalLLM, make_llm, texts
from talkman.budget import Budget, Budgets, QuotaLog
from talkman.usage import Credits
from talkman.director import BrainContext
from talkman.ops import Patch, Sub


def test_local_prefix_picks_a_local_model(monkeypatch):
    monkeypatch.setenv("TALKMAN_LOCAL_URL", "http://localhost:9999/v1")
    model = make_llm("local:inkling-2-mini", None)
    assert isinstance(model, LocalLLM)
    assert (model.model, model.base_url) == ("inkling-2-mini", "http://localhost:9999/v1")


@pytest.fixture
async def server(unused_tcp_port):
    """A stand-in for LM Studio or llama-server that streams one fixed reply."""
    seen: list[dict] = []
    reply = ['<sub line="1" label="Send">', "Go ==> Send", "</sub>"]

    async def chat(request: web.Request) -> web.StreamResponse:
        seen.append(await request.json())
        response = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
        await response.prepare(request)
        for piece in reply:
            chunk = {"id": "x", "object": "chat.completion.chunk", "created": 0, "model": "m",
                     "choices": [{"index": 0, "delta": {"content": piece}, "finish_reason": None}]}
            await response.write(f"data: {json.dumps(chunk)}\n\n".encode())
        await response.write(b"data: [DONE]\n\n")
        return response

    app = web.Application()
    app.router.add_post("/v1/chat/completions", chat)
    runner = web.AppRunner(app)
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", unused_tcp_port).start()
    yield f"http://127.0.0.1:{unused_tcp_port}/v1", seen
    await runner.cleanup()


async def test_the_fast_brain_streams_operations_from_a_local_server(server, monkeypatch):
    url, seen = server
    monkeypatch.setenv("TALKMAN_LOCAL_URL", url)
    brain = InferenceBrain(fast_model="local:inkling-2-mini", slow_model="local:inkling-2-mini")
    ctx = BrainContext(code="<button>Go</button>\n", head_id="s1", states=[], handled="", new="make it say send")
    ops = [op async for op in brain.fast(ctx)]
    assert ops == [Patch("Send", [Sub(1, "Go", "Send")])]
    request = seen[0]
    assert request["model"] == "inkling-2-mini" and request["stream"] is True
    assert [m["role"] for m in request["messages"]] == ["system", "user"]
    assert "<new>make it say send</new>" in request["messages"][1]["content"]


def _chunk(**fields) -> bytes:
    body = {"id": "x", "object": "chat.completion.chunk", "created": 0, "model": "m", "choices": [], **fields}
    return f"data: {json.dumps(body)}\n\n".encode()


@pytest.fixture
async def gateway(unused_tcp_port):
    """A stand-in for LiveKit Inference: streams a reply in two pieces, then says what it used."""

    async def chat(request: web.Request) -> web.StreamResponse:
        response = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
        await response.prepare(request)
        for piece in ["<wait", "/>"]:
            await response.write(_chunk(choices=[{"index": 0, "delta": {"content": piece}, "finish_reason": None}]))
        await response.write(_chunk(usage={"prompt_tokens": 900, "completion_tokens": 30, "total_tokens": 930}))
        await response.write(b"data: [DONE]\n\n")
        return response

    app = web.Application()
    app.router.add_post("/v1/chat/completions", chat)
    runner = web.AppRunner(app)
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", unused_tcp_port).start()
    yield f"http://127.0.0.1:{unused_tcp_port}/v1"
    await runner.cleanup()


CTX = BrainContext(code="<button>Go</button>\n", head_id="s1", states=[], handled="", new="hmm")


async def test_a_call_through_livekit_inference_is_charged_what_the_service_reports(gateway, monkeypatch):
    monkeypatch.setenv("LIVEKIT_INFERENCE_URL", gateway)
    monkeypatch.setenv("LIVEKIT_API_KEY", "key")
    monkeypatch.setenv("LIVEKIT_API_SECRET", "s" * 32)
    budget = Budget(100_000)
    brain = InferenceBrain(fast_model="any/model", slow_model="any/model", budget=budget)
    assert [op async for op in brain.fast(CTX)] == []
    assert (budget.requests(), budget.used()) == (1, 930)


async def test_a_call_dropped_part_way_is_charged_for_what_was_sent_and_what_came_back(gateway):
    budget = Budget(100_000, chars_per_token=1.0)
    model = inference.LLM(model="any/model", base_url=gateway, api_key="key", api_secret="s" * 32)
    stream = texts(model, "s" * 400, "u" * 600, budget)
    first = await anext(stream)
    await stream.aclose()
    assert first == "<wait"
    assert (budget.requests(), budget.used()) == (1, 1_000 + len(first))


async def test_a_model_on_this_machine_is_not_charged(server, monkeypatch):
    url, _ = server
    monkeypatch.setenv("TALKMAN_LOCAL_URL", url)
    budget = Budget(100_000)
    brain = InferenceBrain(fast_model="local:inkling-2-mini", slow_model="local:inkling-2-mini", budget=budget)
    assert len([op async for op in brain.fast(CTX)]) == 1
    assert budget.requests() == 0


# What LiveKit Inference sent with a refusal on 2026-11-30, identifiers masked.
REFUSED = (
    "LLM token/min rate limit exceeded, category: MaxConcurrentGatewayLLMTpm, remaining_limit: 0, "
    "current_usage: 218232, session_id: masked, project_id: p_masked, status: QuotaStatusExceeded"
)
STAMPED = {"X-LiveKit-Inference-TPM-Limit": "200000", "X-LiveKit-Inference-TPM-Used": "218232"}


@pytest.fixture
async def moody(unused_tcp_port):
    """A stand-in for LiveKit Inference that answers each request as `plan` says:
    "refuse" (over the per-minute limit), "fail" (a server error), otherwise a reply."""
    plan: list[str] = []
    seen: list[dict] = []

    async def chat(request: web.Request) -> web.StreamResponse:
        seen.append(await request.json())
        mood = plan.pop(0) if plan else "ok"
        if mood == "refuse":
            return web.Response(status=429, text=REFUSED, headers=STAMPED)
        if mood == "fail":
            return web.Response(status=500, text="upstream unavailable")
        response = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
        await response.prepare(request)
        await response.write(_chunk(choices=[{"index": 0, "delta": {"content": "<wait/>"}, "finish_reason": None}]))
        await response.write(_chunk(usage={"prompt_tokens": 900, "completion_tokens": 30, "total_tokens": 930}))
        await response.write(b"data: [DONE]\n\n")
        return response

    app = web.Application()
    app.router.add_post("/v1/chat/completions", chat)
    runner = web.AppRunner(app)
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", unused_tcp_port).start()
    model = inference.LLM(
        model="any/model", base_url=f"http://127.0.0.1:{unused_tcp_port}/v1", api_key="key", api_secret="s" * 32
    )
    yield model, plan, seen
    await runner.cleanup()


async def test_a_request_the_service_refuses_is_not_sent_again(moody):
    model, plan, seen = moody
    plan += ["refuse", "refuse", "refuse", "refuse"]
    budget = Budget(600_000)
    with pytest.raises(APIError) as refusal:
        [text async for text in texts(model, "system words", "user words", budget)]
    assert len(seen) == 1  # sending it again would only add to a full minute
    # The error still says how full the minute is, which is what the budget goes by.
    assert budget.learn(str(refusal.value.__cause__ or refusal.value)) is True
    assert budget.used() == 218_232


async def test_a_request_that_fails_some_other_way_is_sent_again(moody):
    model, plan, seen = moody
    plan += ["fail"]
    budget = Budget(600_000)
    said = "".join([text async for text in texts(model, "system words", "user words", budget)])
    assert said == "<wait/>"
    assert len(seen) == 2
    assert budget.requests() == 2  # both were sent, so both count


async def test_the_limits_the_service_stamps_on_a_refusal_reach_the_budget(moody):
    model, plan, _ = moody
    plan += ["refuse"]
    budget = Budget(600_000)
    sdk_log = logging.getLogger("livekit.agents")
    listener = QuotaLog(budget)
    sdk_log.addHandler(listener)
    try:
        with pytest.raises(APIError):
            [text async for text in texts(model, "system words", "user words", budget)]
    finally:
        sdk_log.removeHandler(listener)
    assert (budget.limit, budget.used()) == (200_000, 218_232)


async def test_the_slower_model_can_be_asked_for_a_whole_reply(server, monkeypatch):
    """Work that is not an edit, such as writing a preview of a component, reads the reply as one text."""
    url, seen = server
    monkeypatch.setenv("TALKMAN_LOCAL_URL", url)
    brain = InferenceBrain(fast_model="local:fast", slow_model="local:slow")
    assert await brain.write("instructions", "the request") == '<sub line="1" label="Send">Go ==> Send</sub>'
    assert seen[0]["model"] == "slow"
    assert [m["content"] for m in seen[0]["messages"]] == ["instructions", "the request"]


# -- one count for each model, and changing model while a room is open -----------

# What the SDK says the service stamps on a reply. Not yet seen on one that went
# through: the project had no credits when this was written.
STAMPED_REPLY = {
    "X-LiveKit-Inference-TPM-Limit": "600000",
    "X-LiveKit-Inference-TPM-Used": "41200",
    "X-LiveKit-Inference-RPM-Limit": "100",
    "X-LiveKit-Inference-RPM-Used": "12",
    "X-LiveKit-Inference-Credits-Limit": "2500000",
    "X-LiveKit-Inference-Credits-Used": "625000",
}
# What LiveKit Inference sent on 2026-12-01 to a project with no credits left, identifiers masked.
NO_CREDITS = (
    '{"type":"inference_quota_exceeded","error":"LLM token credit quota exceeded, category: MaxGatewayCredits, '
    'remaining_limit: 0, current_usage: 0, session_id: masked, project_id: p_masked, status: QuotaStatusExceeded"}'
)


class Asked(list):
    """The model each request was for, with the effort each asked for beside it."""

    def __init__(self) -> None:
        super().__init__()
        self.efforts: list[str | None] = []


@pytest.fixture
async def service(unused_tcp_port_factory, monkeypatch):
    """A stand-in for LiveKit Inference that notes which model each request was for.
    `plan` says how to answer the next ones: "broke" (no credits), "stamped" (a reply
    with the service's own figures on it), otherwise a plain reply."""
    plan: list[str] = []
    asked = Asked()
    unused_tcp_port = unused_tcp_port_factory()

    async def chat(request: web.Request) -> web.StreamResponse:
        body = await request.json()
        asked.append(body["model"])
        asked.efforts.append(body.get("reasoning_effort"))
        mood = plan.pop(0) if plan else "ok"
        if mood == "broke":
            return web.Response(status=429, text=NO_CREDITS, headers={"X-Should-Retry": "false"})
        stamps = STAMPED_REPLY if mood == "stamped" else {}
        response = web.StreamResponse(headers={"Content-Type": "text/event-stream", **stamps})
        await response.prepare(request)
        await response.write(_chunk(choices=[{"index": 0, "delta": {"content": "<wait/>"}, "finish_reason": None}]))
        await response.write(_chunk(usage={"prompt_tokens": 900, "completion_tokens": 30, "total_tokens": 930}))
        await response.write(b"data: [DONE]\n\n")
        return response

    app = web.Application()
    app.router.add_post("/v1/chat/completions", chat)
    runner = web.AppRunner(app)
    await runner.setup()
    await web.TCPSite(runner, "127.0.0.1", unused_tcp_port).start()
    monkeypatch.setenv("LIVEKIT_INFERENCE_URL", f"http://127.0.0.1:{unused_tcp_port}/v1")
    monkeypatch.setenv("LIVEKIT_API_KEY", "key")
    monkeypatch.setenv("LIVEKIT_API_SECRET", "s" * 32)
    yield asked, plan
    await runner.cleanup()


async def test_each_brain_is_charged_to_its_own_model(service, tmp_path):
    budgets = Budgets(tmp_path)
    brain = InferenceBrain(fast_model="a/quick", slow_model="b/thinker", budgets=budgets)
    [op async for op in brain.fast(CTX)]
    assert (budgets.of("a/quick").requests(), budgets.of("b/thinker").requests()) == (1, 0)
    await brain.write("system", "user")
    assert budgets.of("b/thinker").requests() == 1
    # The edit loop paces itself by the fast brain's model.
    assert brain.budget.requests() == 1


async def test_a_brain_moved_to_another_model_asks_that_model_next(service, tmp_path):
    asked, _ = service
    budgets = Budgets(tmp_path)
    brain = InferenceBrain(fast_model="a/quick", slow_model="b/thinker", budgets=budgets)
    pace = brain.budget
    [op async for op in brain.fast(CTX)]
    assert brain.use("fast", "c/quicker") is True
    [op async for op in brain.fast(CTX)]
    [op async for op in brain.retry(CTX, "no match")]
    assert asked == ["a/quick", "c/quicker", "c/quicker"]
    assert (brain.fast_model, brain.slow_model) == ("c/quicker", "b/thinker")
    # The new model has a minute of its own, and the edit loop now goes by it.
    assert (budgets.of("a/quick").requests(), budgets.of("c/quicker").requests()) == (1, 2)
    assert pace.requests() == 2
    assert brain.use("fast", "c/quicker") is False  # already there


async def test_the_slow_brain_can_be_moved_to_a_model_on_this_machine(service, server, monkeypatch, tmp_path):
    asked, _ = service
    url, seen = server
    monkeypatch.setenv("TALKMAN_LOCAL_URL", url)
    brain = InferenceBrain(fast_model="a/quick", slow_model="b/thinker", budgets=Budgets(tmp_path))
    brain.use("slow", "local:inkling-2-mini")
    await brain.write("system", "user")
    assert asked == [] and seen[0]["model"] == "inkling-2-mini"


async def test_figures_the_service_stamps_on_a_reply_reach_the_budget_and_the_credits(service, tmp_path):
    _, plan = service
    plan += ["stamped", "stamped"]
    budgets = Budgets(tmp_path)
    credits = Credits(tmp_path / "credits.json")
    brain = InferenceBrain(fast_model="a/quick", slow_model="b/thinker", budgets=budgets, credits=credits)
    [op async for op in brain.fast(CTX)]
    budget = budgets.of("a/quick")
    assert (budget.limit, budget.request_limit, budget.confirmed) == (600_000, 100, True)
    # Its count already had this request in it, so only what came back is added to it.
    assert (budget.used(), budget.requests(), budget.heard()) == (41_200 + 30, 12, True)
    assert budgets.of("b/thinker").confirmed is False
    assert credits.used() == 25
    # A model changed to later is listened to as well.
    brain.use("slow", "c/deeper")
    await brain.write("system", "user")
    assert budgets.of("c/deeper").limit == 600_000


async def test_used_up_credits_are_noted_and_forgotten_once_a_request_goes_through(service, tmp_path):
    _, plan = service
    plan += ["broke"]
    credits = Credits(tmp_path / "credits.json")
    brain = InferenceBrain(fast_model="a/quick", slow_model="b/thinker", budgets=Budgets(tmp_path), credits=credits)
    with pytest.raises(APIError):
        [op async for op in brain.fast(CTX)]
    assert credits.out() is True
    [op async for op in brain.fast(CTX)]
    assert credits.out() is False


async def test_a_brain_can_be_asked_to_think_harder_or_left_to_itself_while_a_room_is_open(service, tmp_path):
    asked, _ = service
    brain = InferenceBrain(fast_model="a/quick", slow_model="openai/gpt-6.1-sol", budgets=Budgets(tmp_path))
    await brain.write("system", "user")
    assert brain.use("slow", "openai/gpt-6.1-sol", reasoning="high") is True
    await brain.write("system", "user")
    assert brain.use("slow", "openai/gpt-6.1-sol", reasoning="high") is False  # nothing to change
    assert brain.use("slow", "openai/gpt-6.1-sol", reasoning=None) is True
    await brain.write("system", "user")
    assert asked.efforts == [None, "high", None]
    # Moving to another model keeps the effort unless one is given.
    brain.use("slow", "openai/gpt-6.1-sol", reasoning="low")
    brain.use("slow", "openai/gpt-6-sol")
    await brain.write("system", "user")
    assert (asked[-1], asked.efforts[-1]) == ("openai/gpt-6-sol", "low")
