"""A file changed outside Pablo becomes a step of its own. The page makes the step; the
agent keeps the same step in its own history, under the page's id."""

from pablo.director import OUTSIDE_LABEL, Director

STARTER = "<button>Go</button>\n"
START = {"id": "s1", "parent": None, "code": "a", "label": "Start", "cause": "", "kind": "start"}


class QuietBrain:
    """No call is ever made in these tests."""


async def director():
    sent: list[dict] = []

    async def send(msg):
        sent.append(msg)

    d = Director(QuietBrain(), send, starter=STARTER)
    d.start()
    return d, sent


async def test_outside_appends_state():
    d, sent = await director()
    await d.on_hello([START], "s1")
    d.on_outside("o2", "s1", "new")
    head = d.doc.head
    assert head.id == "o2"
    assert head.kind == "outside"
    assert head.label == OUTSIDE_LABEL == "Changed outside Pablo"
    assert head.code == "new"
    assert head.parent == "s1"
    # The page made this step: sending it back would only be a copy.
    assert [m for m in sent if m["t"] == "state"] == []
    await d.aclose()


async def test_the_next_change_gets_a_new_id():
    d, _ = await director()
    await d.on_hello([START], "s1")
    d.on_outside("o2", "s1", "new")
    assert d.doc.add("newer", "B", "words").id == "s3"
    assert d.doc.head.parent == "o2"
    await d.aclose()


async def test_outside_before_hello_is_ignored():
    """The page's history, sent with hello, holds the step already."""
    d, sent = await director()
    d.on_outside("o2", "s1", "new")
    assert d.doc.empty
    assert sent == []
    await d.aclose()


async def test_outside_with_no_code_or_a_known_id_is_ignored():
    d, _ = await director()
    await d.on_hello([START], "s1")
    before = d.doc.head.code
    d.on_outside("o2", "s1", "")
    d.on_outside("s1", None, "new")
    assert d.doc.order == ["s1"]
    assert d.doc.head.code == before
    await d.aclose()


async def test_outside_while_looking_back_builds_on_what_is_shown():
    """The designer had gone back a step: the outside change lands on what they were looking at,
    and is what they look at now."""
    d, _ = await director()
    await d.on_hello([START, {"id": "s2", "parent": "s1", "code": "b", "label": "B", "cause": "", "kind": "edit"}], "s1")
    d.on_outside("o3", "s1", "new")
    assert d.doc.order == ["s1", "s2", "o3"]
    assert d.doc.head.parent == "s1"
    assert d.doc.base.id == "o3"
    await d.aclose()


async def test_an_unknown_parent_means_what_is_shown():
    d, _ = await director()
    await d.on_hello([START], "s1")
    d.on_outside("o2", "nowhere", "new")
    assert d.doc.head.parent == "s1"
    await d.aclose()
