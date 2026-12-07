"""pi in the fast brain's place, run for real against a stand-in model.

The pi runner is the real one (Node, in agent/pi). The model is a small server
on this machine that plays a script of tool calls and words, so nothing here
costs anything. Skipped where Node or pi is not installed.
"""

import asyncio
import json

import pytest
from aiohttp import web

from pablo.director import BrainContext, Director
from pablo.ops import Patch, Say, Sub, Undo, Write, Wrote
from pablo.pi import MAX_CALLS, MAX_OTHER_CHARS, SYSTEM, PiBrain, Runner, also, render, split
from pablo.pointing import Pointed, Rest, parse_target
from pablo.turns import Deed, Turn
from tests.test_director import STARTER
from pablo.seen import parse as parse_look
from tests.test_seen import changed, look

pytestmark = pytest.mark.skipif(bool(Runner().missing()), reason=Runner().missing())

TOP = 'import { Panel } from "../components/Panel";\n\nexport default function Page() {\n  return <Panel />;\n}\n'
PANEL = "export function Panel() {\n  return <button>Go</button>;\n}\n"
SEND = PANEL.replace("Go", "Send")


def _chunk(**fields) -> bytes:
    body = {"id": "x", "object": "chat.completion.chunk", "created": 0, "model": "m", "choices": [], **fields}
    return f"data: {json.dumps(body)}\n\n".encode()


@pytest.fixture
async def model(unused_tcp_port):
    """A stand-in for the model service. `script` is its replies in order: `("edit", path,
    old, new)` is a call of pi's edit tool, a string is words. With the script used up it says "Done."."""
    seen: list[dict] = []
    script: list = []

    async def chat(request: web.Request) -> web.StreamResponse:
        seen.append(await request.json())
        reply = script.pop(0) if script else "Done."
        response = web.StreamResponse(headers={"Content-Type": "text/event-stream"})
        await response.prepare(request)
        if isinstance(reply, str):
            await response.write(_chunk(choices=[{"index": 0, "delta": {"role": "assistant", "content": reply}, "finish_reason": None}]))
            await response.write(_chunk(choices=[{"index": 0, "delta": {}, "finish_reason": "stop"}]))
        else:
            calls = reply if isinstance(reply, list) else [reply]
            for i, (_, path, old, new) in enumerate(calls):
                args = json.dumps({"path": path, "edits": [{"oldText": old, "newText": new}]})
                call = {"index": i, "id": f"call_{len(seen)}_{i}", "type": "function", "function": {"name": "edit", "arguments": args}}
                await response.write(_chunk(choices=[{"index": 0, "delta": {"role": "assistant", "content": None, "tool_calls": [call]}, "finish_reason": None}]))
            await response.write(_chunk(choices=[{"index": 0, "delta": {}, "finish_reason": "tool_calls"}]))
        await response.write(_chunk(usage={"prompt_tokens": 900, "completion_tokens": 30, "total_tokens": 930}))
        await response.write(b"data: [DONE]\n\n")
        return response

    async def models(request: web.Request) -> web.Response:
        return web.json_response({"object": "list", "data": []})

    app = web.Application()
    app.router.add_post("/v1/chat/completions", chat)
    app.router.add_get("/v1/models", models)
    serving = web.AppRunner(app)
    await serving.setup()
    await web.TCPSite(serving, "127.0.0.1", unused_tcp_port).start()
    yield f"http://127.0.0.1:{unused_tcp_port}/v1", seen, script
    await serving.cleanup()


class Inner:
    """The brain pi stands in front of: only what pi asks of it."""

    fast_model = "local:stand-in"
    budget = None

    def __init__(self):
        self.asked: list[str] = []
        self.used: list[tuple] = []

    async def fast(self, ctx):
        self.asked.append(ctx.new)
        yield Patch("Send", [Sub(1, "Go", "Send")])

    def use(self, brain, model, reasoning="keep"):
        self.used.append((brain, model))
        return True


@pytest.fixture
async def pi(model, tmp_path):
    url, seen, script = model
    (tmp_path / "app").mkdir()
    (tmp_path / "components").mkdir()
    (tmp_path / "app/page.tsx").write_text(TOP)
    (tmp_path / "components/Panel.tsx").write_text(PANEL)
    inner = Inner()
    brain = PiBrain(inner, on=True, connect=lambda name: (url, "no key", name.removeprefix("local:")))
    brain.root = str(tmp_path)
    yield brain, inner, seen, script, tmp_path
    await brain.runner.aclose()


def ctx(new: str, **over) -> BrainContext:
    return BrainContext(**{"code": TOP, "head_id": "s1", "states": [], "handled": "", "new": new, "project": "app/page.tsx", **over})


async def run(brain, context, page):
    """Play the director and the page: `page(write)` writes or refuses each file and says what was drawn."""
    ops = []
    async for op in brain.fast(context):
        ops.append(op)
        if isinstance(op, Write):
            op.answer(page(op))
    return ops


def writes(root, shows=True, text='"Go" became "Send".'):
    def page(op: Write) -> Wrote:
        (root / op.path).write_text(op.code)
        return Wrote(True, shows, text if shows else "Nothing in view changed.")

    return page


def tool_results(request: dict) -> list[str]:
    return [m["content"] if isinstance(m["content"], str) else json.dumps(m["content"]) for m in request["messages"] if m["role"] == "tool"]


async def test_a_change_in_another_file_is_handed_to_the_page_to_write(pi):
    brain, inner, seen, script, root = pi
    script += [("edit", "components/Panel.tsx", "Go", "Send")]
    on_disk: list[str] = []

    def page(op: Write) -> Wrote:
        on_disk.append((root / op.path).read_text())
        return writes(root)(op)

    ops = await run(brain, ctx("make the button say send"), page)
    (write,) = ops
    assert (write.path, write.before, write.code) == ("components/Panel.tsx", PANEL, SEND)
    # pi does not write: the file was as it had been until the page wrote it.
    assert on_disk == [PANEL]
    # The model is told what the page drew, and it is the model that says the change is done.
    assert len(seen) == 2 and inner.asked == []
    assert 'On screen: "Go" became "Send".' in tool_results(seen[1])[0]
    request = seen[0]
    assert request["model"] == "stand-in"
    assert {tool["function"]["name"] for tool in request["tools"]} == {"read", "grep", "find", "edit", "write"}
    assert "<new>make the button say send</new>" in json.dumps(request["messages"])


async def test_a_change_that_draws_nothing_is_told_to_the_model_which_goes_on(pi):
    brain, inner, seen, script, root = pi
    script += [("edit", "components/Panel.tsx", "<button>", '<button className="wide">'), ("edit", "app/page.tsx", "<Panel />", "<main><Panel /></main>")]
    drawn = iter([False, True])
    ops = await run(brain, ctx("make the button wide"), lambda op: writes(root, next(drawn))(op))
    assert [op.path for op in ops] == ["components/Panel.tsx", "app/page.tsx"]
    assert len(seen) == 3
    assert "Nothing in view changed." in tool_results(seen[1])[0]


async def test_a_change_the_page_could_not_draw_is_told_with_why_and_what_it_says_then_is_said(pi):
    brain, inner, seen, script, root = pi
    script += [("edit", "components/Panel.tsx", "Go", "{Send"), "It cannot be done without breaking the page."]
    ops = await run(brain, ctx("make the button say send"), lambda op: Wrote(False, False, "Unexpected token (2:21)"))
    assert isinstance(ops[0], Write) and ops[1:] == [Say("It cannot be done without breaking the page.")]
    told = tool_results(seen[1])[0]
    assert "Unexpected token (2:21)" in told and "put back" in told
    assert (root / "components/Panel.tsx").read_text() == PANEL


async def test_two_edits_asked_for_in_one_breath_both_land(pi):
    brain, inner, seen, script, root = pi
    script += [[("edit", "components/Panel.tsx", "Go", "Send"), ("edit", "app/page.tsx", "<Panel />", "<main><Panel /></main>")]]
    ops = await run(brain, ctx("say send, and wrap it in a main"), writes(root))
    assert sorted(op.path for op in ops) == ["app/page.tsx", "components/Panel.tsx"]
    assert len(seen) == 2


async def test_a_change_that_takes_two_replies_is_finished_after_its_first_part_shows(pi):
    brain, inner, seen, script, root = pi
    script += [("edit", "app/page.tsx", "<Panel />", "<main><Panel /></main>"), ("edit", "components/Panel.tsx", "Go", "Send")]
    ops = await run(brain, ctx("wrap it in a main, and make the button say send"), writes(root))
    # The first part showed on screen. That is not the end of what was asked.
    assert [op.path for op in ops] == ["app/page.tsx", "components/Panel.tsx"]
    assert (root / "components/Panel.tsx").read_text() == SEND
    assert len(seen) == 3


async def test_an_edit_that_fails_beside_one_that_shows_is_told_to_the_model_which_makes_it_again(pi):
    brain, inner, seen, script, root = pi
    script += [
        [("edit", "components/Panel.tsx", "Go", "Send"), ("edit", "app/page.tsx", "<Nope />", "<main><Panel /></main>")],
        ("edit", "app/page.tsx", "<Panel />", "<main><Panel /></main>"),
    ]
    ops = await run(brain, ctx("say send, and wrap it in a main"), writes(root))
    assert [op.path for op in ops] == ["components/Panel.tsx", "app/page.tsx"]
    assert "<main><Panel /></main>" in (root / "app/page.tsx").read_text()
    assert any("Could not find" in told or "not found" in told.lower() for told in tool_results(seen[1]))


async def test_a_model_that_never_stops_changing_things_is_stopped(pi):
    brain, inner, seen, script, root = pi
    script += [("edit", "components/Panel.tsx", *words) for words in [("Go", "Send"), ("Send", "Go")] * 20]
    ops = await run(brain, ctx("make the button say send"), writes(root))
    # The last request allowed is not acted on: the run is over when its reply comes.
    assert len(seen) == MAX_CALLS and len(ops) == MAX_CALLS - 1


async def test_words_that_ask_for_nothing_yet_come_to_nothing(pi):
    brain, inner, seen, script, root = pi
    script += ["wait"]
    assert await run(brain, ctx("make the"), writes(root)) == []
    assert len(seen) == 1


def asked(request: dict) -> list[str]:
    said = [m["content"] for m in request["messages"] if m["role"] == "user"]
    return [text if isinstance(text, str) else "".join(part.get("text", "") for part in text) for text in said]


async def test_words_sent_on_purpose_are_never_left_at_wait_and_a_question_is_answered(pi):
    brain, inner, seen, script, root = pi
    script += ["wait", "No. Nothing was changed for that."]
    ops = await run(brain, ctx("did you fix it?", sent=True), writes(root))
    assert ops == [Say("No. Nothing was changed for that.")]
    # The same run was sent on, with what came before still in it.
    assert len(seen) == 2 and len(asked(seen[1])) == 2 and "sent on purpose" in asked(seen[1])[-1]


async def test_words_sent_on_purpose_that_ask_for_nothing_get_no_speech_about_it(pi):
    brain, inner, seen, script, root = pi
    script += ["wait", "wait"]
    ops = await run(brain, ctx("Nice. Much better.", sent=True), writes(root))
    # Asked once more, since a question must never be left at wait. Still nothing: nothing is read out.
    assert ops == [] and len(seen) == 2
    assert "ask for nothing" in asked(seen[1])[-1]


def test_the_model_is_never_told_that_praise_must_be_answered():
    assert "Never reply wait to them" not in SYSTEM and "praise" in SYSTEM


async def test_a_reply_that_is_a_tag_and_not_a_change_is_sent_back_to_make_the_change(pi):
    brain, inner, seen, script, root = pi
    script += ['<elsewhere component="Panel"/>', ("edit", "components/Panel.tsx", "Go", "Send")]
    ops = await run(brain, ctx("make this wider"), writes(root))
    (write,) = ops
    assert isinstance(write, Write) and write.path == "components/Panel.tsx"
    assert len(seen) == 3


async def test_markup_the_designer_cannot_read_is_never_said_to_them(pi):
    brain, inner, seen, script, root = pi
    script += ['<elsewhere component="Panel"/>', '<elsewhere component="Panel">']
    ops = await run(brain, ctx("make this wider", sent=True), writes(root))
    (say,) = ops
    assert isinstance(say, Say) and "<" not in say.text and "elsewhere" not in say.text
    assert len(seen) == 2  # sent back once, not for ever


async def test_what_is_pointed_at_in_another_component_is_not_handed_back(pi):
    brain, inner, seen, script, root = pi
    button = parse_target({"id": 1, "line": 0, "tag": "button", "text": "Go", "path": [], "by": [{"name": "Panel"}, {"name": "Page"}]})
    text = render(ctx("make this wider", pointed=Pointed((Rest(button, True),))))
    assert "<pointer>" in text and "elsewhere" not in text and "make it in that file" in text


def in_panel() -> Pointed:
    """The pointer on a button that `Panel` draws, which the page's file only uses."""
    button = parse_target({"id": 1, "line": 0, "tag": "button", "text": "Go", "path": [], "by": [{"name": "Panel"}, {"name": "Page"}]})
    return Pointed((Rest(button, True),))


def made(path: str) -> Turn:
    """A turn of the conversation that changed the file at `path`."""
    return Turn("words", "acted", (Deed("changed", id="s2", label="a change", path=path),))


async def test_the_file_of_what_is_pointed_at_is_handed_over_so_the_first_request_can_be_the_change(pi):
    brain, inner, seen, script, root = pi
    context = ctx("make this say send", pointed=in_panel())
    assert also(context, str(root)) == [("components/Panel.tsx", PANEL)]
    text = render(context, str(root))
    assert f'<other path="components/Panel.tsx">\n{PANEL.rstrip()}\n</other>' in text
    assert text.index("<other") < text.index('<file path="app/page.tsx">')
    script += [("edit", "components/Panel.tsx", "Go", "Send")]
    await run(brain, context, writes(root))
    # The change was the answer to the first request: nothing had to be read first.
    assert '<other path="components/Panel.tsx">' in asked(seen[0])[0] and "On screen" in tool_results(seen[1])[0]


def test_the_files_the_conversation_has_changed_are_handed_over_the_latest_first(pi):
    brain, inner, seen, script, root = pi
    (root / "components/Card.tsx").write_text("export const Card = () => <p>Card</p>;\n")
    context = ctx("and bigger", turns=(made("components/Card.tsx"), made("components/Panel.tsx"), made("components/Panel.tsx")))
    assert [path for path, _ in also(context, str(root))] == ["components/Panel.tsx", "components/Card.tsx"]


def test_a_file_imported_by_the_projects_own_short_name_is_found(pi):
    brain, inner, seen, script, root = pi
    (root / "package.json").write_text("{}")
    code = TOP.replace("../components/Panel", "@/components/Panel")
    assert also(ctx("make this say send", code=code, pointed=in_panel()), str(root)) == [("components/Panel.tsx", PANEL)]


def test_only_a_few_files_of_the_project_and_of_a_size_worth_sending_are_handed_over(pi):
    brain, inner, seen, script, root = pi
    for name in "ABCDE":
        (root / f"components/{name}.tsx").write_text(f"export const {name} = 1;\n")
    (root / "components/Huge.tsx").write_text("x" * (MAX_OTHER_CHARS + 1))
    (root.parent / "secret.txt").write_text("not the project's")
    paths = ["components/A.tsx", "components/B.tsx", "components/C.tsx", "components/D.tsx", "components/Gone.tsx", "../secret.txt", "app/page.tsx", "components/Huge.tsx"]
    got = [path for path, _ in also(ctx("and bigger", turns=tuple(made(path) for path in paths)), str(root))]
    # The latest three there are to give: not the missing one, the one outside, the page's own file again, or the huge one.
    assert got == ["components/D.tsx", "components/C.tsx", "components/B.tsx"]
    assert also(ctx("and bigger", turns=(made("components/A.tsx"),)), "") == []


def test_the_sizes_of_what_is_on_screen_are_part_of_the_question():
    """A layout cannot be put right by someone who cannot see how large anything is."""
    text = render(ctx("make the padding even", screen=parse_look(look())))
    assert '<screen state="s2" view="1200x800"' in text and '<button> "Send" 84x36 at 10,20' in text
    assert text.index("<screen") < text.index("<file")
    assert "<screen" not in render(ctx("make the padding even"))


async def test_going_back_is_a_move_in_the_history_and_not_an_edit(pi):
    brain, inner, seen, script, root = pi
    script += ['<undo id="last"/>']
    assert await run(brain, ctx("no, undo that"), writes(root)) == [Undo("last")]


async def test_an_ask_that_is_dropped_stops_the_run(pi):
    brain, inner, seen, script, root = pi
    script += [("edit", "components/Panel.tsx", "<button>", '<button className="wide">'), ("edit", "app/page.tsx", "<Panel />", "<main><Panel /></main>")]
    stream = brain.fast(ctx("make the button wide"))
    first = await anext(stream)
    assert isinstance(first, Write)
    await stream.aclose()  # newer words came: the answer to the first write never does
    await asyncio.sleep(0.3)
    assert len(seen) == 1


async def test_a_model_service_that_refuses_is_a_failure_the_designer_is_told_of(pi):
    brain, inner, seen, script, root = pi
    brain._connect = lambda name: ("http://127.0.0.1:9/v1", "no key", "stand-in")
    with pytest.raises(RuntimeError):
        await run(brain, ctx("make the button say send"), writes(root))


async def test_a_design_made_from_nothing_or_pi_switched_off_goes_to_the_brain_pablo_has(pi):
    brain, inner, seen, script, root = pi
    await run(brain, ctx("make it say send", project=""), writes(root))
    brain.use("fast", "local:stand-in")
    await run(brain, ctx("and bigger"), writes(root))
    assert inner.asked == ["make it say send", "and bigger"] and seen == []
    assert not brain.own_loop
    # Choosing pi again is told to the inner brain as the model it is to ask.
    brain.use("fast", "pi:local:other")
    assert brain.on and inner.used[-1] == ("fast", "local:other")


def test_pi_is_chosen_as_a_model():
    assert split("pi:openai/some-model") == (True, "openai/some-model")
    assert split("openai/some-model") == (False, "openai/some-model")


def test_the_question_has_the_words_the_pointing_and_the_file_last():
    text = render(ctx("make this blue", sent=True, handled="hello"))
    assert text.index("<new>make this blue</new>") < text.index("<sent/>") < text.index('<file path="app/page.tsx">')
    assert text.rstrip().endswith("</file>")


async def test_said_to_the_director_a_change_in_another_file_is_on_screen_after_one_request(pi):
    """The whole path but the page: the designer's words in, a step of the history out."""
    brain, inner, seen, script, root = pi
    script += [("edit", "components/Panel.tsx", "Go", "Send")]
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    d = Director(brain, send, None, starter=STARTER)
    brain.doing = d.working
    d.fanout = 1
    d.start()
    await d.on_hello([{"id": "s1", "parent": None, "code": TOP, "label": "Start", "cause": "", "kind": "start"}], "s1", "app/page.tsx", True)
    d.on_typed("make the button say send")
    for _ in range(3000):
        steps = [m for m in sent if m["t"] == "state" and m["kind"] == "edit"]
        if steps:
            break
        await asyncio.sleep(0.005)
    (state,) = steps
    assert state["side"] == {"path": "components/Panel.tsx", "before": PANEL, "code": SEND} and state["code"] == TOP
    (root / "components/Panel.tsx").write_text(SEND)  # the page writes it
    d.on_result(state["id"], True)
    await d.on_seen(look([changed(text="Send", words=["Go", "Send"])], id=state["id"], since="s1"))
    await d.wait_idle()
    await asyncio.sleep(0.3)
    assert len(seen) == 2  # the change, and the model saying that was all of it
    assert [m for m in sent if m["t"] in ("say", "problem", "cant")] == []
    await d.aclose()


async def test_pi_is_started_ahead_of_the_first_words_when_it_will_be_used(pi):
    brain, inner, seen, script, root = pi
    assert brain.runner._proc is None
    await brain.ready()
    assert brain.runner._proc is not None and brain.runner._proc.returncode is None
    # Not where it has nothing to do: no project, or switched off.
    await brain.runner.aclose()
    brain.root = ""
    await brain.ready()
    assert brain.runner._proc is None
