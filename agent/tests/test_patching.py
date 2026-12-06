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


# -- line-addressed edits ---------------------------------------------------------

from pablo.patching import Numbered, number_lines  # noqa: E402

FILE = "a\n  <b class=\"x y\">Send</b>\nc\nd\n"


def test_number_lines_format():
    assert number_lines("a\nb\n") == "1| a\n2| b"


def test_sub_replaces_text_inside_one_line():
    doc = Numbered(FILE)
    doc.sub(2, "Send", "Submit")
    assert doc.text == FILE.replace("Send", "Submit")


def test_subs_on_the_same_line_chain_for_options():
    doc = Numbered(FILE)
    doc.sub(2, "Send", "Submit")
    doc.sub(2, "Submit", "Create")
    assert ">Create<" in doc.text


def test_sub_missing_text_names_the_line():
    with pytest.raises(PatchError, match=r'line 2 does not contain .*The line is'):
        Numbered(FILE).sub(2, "Nope", "x")


def test_sub_ambiguous_text_raises():
    with pytest.raises(PatchError, match="2 times"):
        Numbered("x x\n").sub(1, "x", "y")


def test_unknown_line_raises():
    with pytest.raises(PatchError, match="line 99"):
        Numbered(FILE).sub(99, "a", "b")


def test_numbers_keep_meaning_the_file_as_shown():
    doc = Numbered(FILE)
    doc.insert_after(1, "new1\nnew2")
    doc.sub(3, "c", "C")  # still the original line 3
    doc.replace_lines(2, 2, "  <i>one</i>\n  <i>two</i>")
    doc.sub(4, "d", "D")
    assert doc.text == "a\nnew1\nnew2\n  <i>one</i>\n  <i>two</i>\nC\nD\n"


def test_replace_with_same_number_of_lines_keeps_them_addressable():
    doc = Numbered(FILE)
    doc.replace_lines(2, 3, "  <b>Go</b>\nsea")
    doc.sub(3, "sea", "see")
    assert doc.text == "a\n  <b>Go</b>\nsee\nd\n"


def test_replace_with_empty_text_deletes_lines():
    doc = Numbered(FILE)
    doc.replace_lines(2, 3, "")
    assert doc.text == "a\nd\n"
    with pytest.raises(PatchError):
        doc.sub(2, "Send", "x")  # that line is gone


def test_insert_at_top():
    doc = Numbered(FILE)
    doc.insert_after(0, "first")
    assert doc.text.startswith("first\na\n")


def test_sub_on_a_miscounted_line_lands_on_the_neighbour_that_has_the_text():
    doc = Numbered("a = 1\nb = 2\nc = 3\nd = 4\n")
    doc.sub(3, "b = 2", "b = 20")  # the model said line 3, the text is on line 2
    assert doc.text == "a = 1\nb = 20\nc = 3\nd = 4\n"


def test_sub_on_a_miscounted_line_fails_when_neighbours_are_ambiguous_or_far():
    doc = Numbered("x = 1\ny\nx = 1\n\n\n\nz = 9\n")
    with pytest.raises(PatchError):
        doc.sub(2, "x = 1", "x = 2")  # lines 1 and 3 both have it
    with pytest.raises(PatchError):
        doc.sub(2, "z = 9", "z = 0")  # five lines away is not a miscount
    assert doc.text == "x = 1\ny\nx = 1\n\n\n\nz = 9\n"


ARROW = "export const A = () => (\n  <button onClick={() => go()}>Send</button>\n);\n"


def test_sub_reads_text_a_model_wrote_with_html_entities():
    """Models sometimes write `>` as `&gt;` inside a tag. The file has the plain character, so that is what is meant."""
    doc = Numbered(ARROW)
    doc.sub(2, "onClick={() =&gt; go()}&gt;Send", 'onClick={() =&gt; go()} title="Go"&gt;Send')
    assert doc.text == ARROW.replace(">Send", ' title="Go">Send')


def test_sub_leaves_entities_alone_where_the_file_has_them():
    file = "export const A = () => (\n  <p>a &gt; b</p>\n);\n"
    doc = Numbered(file)
    doc.sub(2, "a &gt; b", "a &lt; b")
    assert doc.text == file.replace("a &gt; b", "a &lt; b")
