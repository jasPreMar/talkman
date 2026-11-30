"""A brain can run on this machine: `local:<name>` goes to an OpenAI-compatible server."""

import json

import pytest
from aiohttp import web

from pablo.brains import InferenceBrain, LocalLLM, make_llm
from pablo.director import BrainContext
from pablo.ops import Patch, Sub


def test_local_prefix_picks_a_local_model(monkeypatch):
    monkeypatch.setenv("PABLO_LOCAL_URL", "http://localhost:9999/v1")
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
    monkeypatch.setenv("PABLO_LOCAL_URL", url)
    brain = InferenceBrain(fast_model="local:inkling-2-mini", slow_model="local:inkling-2-mini")
    ctx = BrainContext(code="<button>Go</button>\n", head_id="s1", states=[], handled="", new="make it say send")
    ops = [op async for op in brain.fast(ctx)]
    assert ops == [Patch("Send", [Sub(1, "Go", "Send")])]
    request = seen[0]
    assert request["model"] == "inkling-2-mini" and request["stream"] is True
    assert [m["role"] for m in request["messages"]] == ["system", "user"]
    assert "<new>make it say send</new>" in request["messages"][1]["content"]
