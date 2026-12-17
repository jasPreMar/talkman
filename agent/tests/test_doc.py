import pytest

from talkman.doc import Doc


def _doc(n: int) -> Doc:
    doc = Doc()
    for i in range(1, n + 1):
        doc.add(f"code{i}", f"Label {i}", f"cause {i}", "start" if i == 1 else "edit")
    return doc


def test_add_issues_sequential_ids_with_parents():
    doc = _doc(3)
    assert doc.order == ["s1", "s2", "s3"]
    assert [doc.states[i].parent for i in doc.order] == [None, "s1", "s2"]
    assert doc.head.id == "s3"


def test_jump_appends_a_copy_of_the_target():
    doc = _doc(3)
    j = doc.jump("s1", "the first one")
    assert (j.id, j.kind, j.code, j.label, j.parent) == ("s4", "jump", "code1", "Back to: Label 1", "s1")
    assert doc.head.id == "s4"
    again = doc.jump("s4", "that one")
    assert again.label == "Back to: Label 1"


def test_edit_after_scrubbing_back_keeps_everything():
    doc = _doc(5)
    doc.set_view("s2")
    assert doc.base.code == "code2"
    jump = doc.materialize("make it red")
    assert jump is not None and jump.kind == "jump" and jump.code == "code2"
    edit = doc.add("code2-red", "Red", "make it red")
    assert doc.order == ["s1", "s2", "s3", "s4", "s5", "s6", "s7"]
    assert (jump.id, edit.id, edit.parent) == ("s6", "s7", "s6")


def test_add_while_rewound_requires_materialize():
    doc = _doc(3)
    doc.set_view("s1")
    with pytest.raises(RuntimeError):
        doc.add("x", "x", "x")


def test_view_of_head_adds_nothing():
    doc = _doc(3)
    doc.set_view("s3")
    assert doc.materialize("x") is None
    doc.set_view("nope")
    assert doc.materialize("x") is None


def test_resolve_first_last_previous():
    doc = _doc(4)
    assert doc.resolve("first") == "s1"
    assert doc.resolve("last") == "s4"
    assert doc.resolve("previous") == "s3"
    with pytest.raises(KeyError):
        doc.resolve("s99")


def test_discard_relinks_children_and_head():
    doc = _doc(3)
    doc.discard("s2")
    assert doc.order == ["s1", "s3"]
    assert doc.states["s3"].parent == "s1"
    doc.discard("s3")
    assert doc.head.id == "s1"


def test_load_continues_numbering_and_restores_view():
    doc = Doc()
    doc.load(
        [
            {"id": "s1", "parent": None, "code": "a", "label": "A", "cause": "", "kind": "start"},
            {"id": "s7", "parent": "s1", "code": "b", "label": "B", "cause": "", "kind": "edit"},
        ],
        view="s1",
    )
    assert doc.base.id == "s1"
    doc.materialize("x")
    assert doc.add("c", "C", "x").id == "s9"
