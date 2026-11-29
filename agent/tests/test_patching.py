import pytest

from pablo.patching import PatchError, apply_edits

CODE = """export default function App() {
  return (
    <div className="p-4">
        <button className="rounded">Send</button>
    </div>
  );
}
"""


def test_exact_match_replaces_once():
    out = apply_edits(CODE, [(">Send<", ">Submit<")])
    assert ">Submit<" in out and ">Send<" not in out


def test_whitespace_drift_applies_and_keeps_file_indentation():
    search = '<button className="rounded">Send</button>'  # no indentation
    replace = '<button className="rounded-full">\n  Send\n</button>'
    out = apply_edits(CODE, [(search + "  ", replace)])
    assert '        <button className="rounded-full">\n          Send\n        </button>\n' in out


def test_multiline_search_with_wrong_indent():
    search = '<div className="p-4">\n<button className="rounded">Send</button>\n</div>'
    replace = '<div className="p-8">\n<button className="rounded">Send</button>\n</div>'
    out = apply_edits(CODE, [(search, replace)])
    assert '    <div className="p-8">\n' in out
    assert out.count("\n") == CODE.count("\n")


def test_ambiguous_search_raises():
    code = "<b>Send</b>\n<i>Send</i>\n"
    with pytest.raises(PatchError, match="2 times"):
        apply_edits(code, [("Send", "Go")])


def test_missing_search_raises_and_names_first_line():
    with pytest.raises(PatchError, match="Nope"):
        apply_edits(CODE, [("<span>Nope</span>\n<p/>", "x")])


def test_second_edit_failing_leaves_input_unchanged():
    original = CODE
    with pytest.raises(PatchError):
        apply_edits(CODE, [(">Send<", ">Go<"), ("missing text", "x")])
    assert CODE == original


def test_empty_search_raises():
    with pytest.raises(PatchError, match="empty"):
        apply_edits(CODE, [("  \n", "x")])


def test_deletion_with_empty_replace():
    out = apply_edits(CODE, [('        <button className="rounded">Send</button>\n', "")])
    assert "button" not in out


def test_edits_apply_in_sequence():
    out = apply_edits(CODE, [(">Send<", ">Submit<"), (">Submit<", ">Create<")])
    assert ">Create<" in out
