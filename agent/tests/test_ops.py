from pablo.ops import Edit, Escalate, Insert, Lines, Malformed, OpParser, Patch, Replay, Rewrite, Say, Show, Sub

RESPONSE = """Sure.
<edit label="Label: Send">
<<<<<<< SEARCH
<button>Go</button>
=======
<button>Send</button>
>>>>>>> REPLACE
</edit>
<show id="s3"/>
<replay/>
<say>Done.</say>
<escalate>Add a second row with attachment icons</escalate>
"""


def _all(parser: OpParser, text: str, size: int | None = None):
    out = []
    if size is None:
        out += parser.feed(text)
    else:
        for i in range(0, len(text), size):
            out += parser.feed(text[i : i + size])
    return out + parser.close()


def test_whole_response_yields_ops_in_order():
    ops = _all(OpParser(), RESPONSE)
    assert ops == [
        Edit("Label: Send", [("<button>Go</button>", "<button>Send</button>")]),
        Show("s3"),
        Replay(),
        Say("Done."),
        Escalate("Add a second row with attachment icons"),
    ]


def test_char_by_char_yields_same_ops_as_they_complete():
    parser = OpParser()
    seen = []
    first_edit_at = None
    for i, ch in enumerate(RESPONSE):
        got = parser.feed(ch)
        if got and first_edit_at is None:
            first_edit_at = i
        seen += got
    assert seen == _all(OpParser(), RESPONSE)
    assert RESPONSE[: first_edit_at + 1].endswith("</edit>")


def test_cut_off_edit_is_dropped_and_earlier_ops_stand():
    text = '<show id="s1"/>\n<edit label="x">\n<<<<<<< SEARCH\na\n=======\nb\n'
    assert _all(OpParser(), text, size=7) == [Show("s1")]


def test_edit_with_two_blocks_is_one_edit():
    text = (
        '<edit label="two">\n<<<<<<< SEARCH\na\n=======\nb\n>>>>>>> REPLACE\n'
        "<<<<<<< SEARCH\nc\n=======\n>>>>>>> REPLACE\n</edit>"
    )
    assert _all(OpParser(), text) == [Edit("two", [("a", "b"), ("c", "")])]


def test_jsx_inside_blocks_parses_intact():
    search = '<div className="a">\n  {x < 3 && <Icon />}\n</div>'
    replace = '<div className="b">\n  {x < 3 && <Icon />}\n  <say/>\n</div>'
    text = f'<edit label="jsx">\n<<<<<<< SEARCH\n{search}\n=======\n{replace}\n>>>>>>> REPLACE\n</edit>'
    assert _all(OpParser(), text, size=5) == [Edit("jsx", [(search, replace)])]


def test_rewrite_strips_code_fence():
    text = '<rewrite label="New page">\n```tsx\nexport default function App() {}\n```\n</rewrite>'
    assert _all(OpParser(), text) == [Rewrite("New page", "export default function App() {}\n")]


def test_edit_without_blocks_is_dropped():
    assert _all(OpParser(), '<edit label="x">nothing here</edit><replay/>') == [Replay()]


def test_multiline_indented_block_preserved():
    text = '<edit label="i">\n<<<<<<< SEARCH\n    a\n      b\n=======\n    c\n>>>>>>> REPLACE\n</edit>'
    assert _all(OpParser(), text) == [Edit("i", [("    a\n      b", "    c")])]


# -- line-addressed operations ------------------------------------------------------


def test_sub_is_a_one_change_patch():
    text = '<sub line="12" label="Label: Submit">Send ==> Submit</sub>'
    assert _all(OpParser(), text, size=3) == [Patch("Label: Submit", [Sub(12, "Send", "Submit")])]


def test_sub_keeps_code_characters_and_allows_empty_replacement():
    text = '<sub line="4" label="No shadow"> shadow-sm ==> </sub><sub line="5" label="Arrow">() => x ==> () => y</sub>'
    assert _all(OpParser(), text) == [
        Patch("No shadow", [Sub(4, " shadow-sm", "")]),
        Patch("Arrow", [Sub(5, "() => x", "() => y")]),
    ]


def test_lines_and_insert_keep_indentation():
    text = (
        '<lines from="3" to="4" label="Icon only">\n      <ArrowUpIcon size={16} />\n</lines>\n'
        '<insert after="9" label="Hint">\n    <p>hi</p>\n    <p>there</p>\n</insert>\n'
        '<lines from="7" label="Gone"></lines>'
    )
    assert _all(OpParser(), text, size=7) == [
        Patch("Icon only", [Lines(3, 4, "      <ArrowUpIcon size={16} />")]),
        Patch("Hint", [Insert(9, "    <p>hi</p>\n    <p>there</p>")]),
        Patch("Gone", [Lines(7, 7, "")]),
    ]


def test_step_groups_changes_into_one_patch():
    text = '<step label="Rename">\n<sub line="2">Send ==> Go</sub>\n<sub line="9">Send ==> Go</sub>\n</step>'
    assert _all(OpParser(), text, size=4) == [Patch("Rename", [Sub(2, "Send", "Go"), Sub(9, "Send", "Go")])]


def test_unreadable_line_operations_are_reported_not_dropped():
    text = '<sub line="x" label="a">a ==> b</sub><sub line="3" label="b">text-sm">text-base</sub><replay/>'
    a, b, replay = _all(OpParser(), text)
    assert (a.label, b.label, replay) == ("a", "b", Replay())
    assert isinstance(a, Malformed) and "line numbers" in a.reason
    assert isinstance(b, Malformed) and "==>" in b.reason
    # The model is shown what it wrote, and told the way to replace whole lines.
    assert 'You wrote: `text-sm">text-base`' in b.reason and "<lines" in b.reason


def test_an_escaped_arrow_still_reads():
    text = '<sub line="3" label="Red">border-neutral-200 ==&gt; border-red-500</sub>'
    assert _all(OpParser(), text) == [Patch("Red", [Sub(3, "border-neutral-200", "border-red-500")])]


def test_a_step_with_an_unreadable_change_is_reported_whole():
    text = '<step label="Both"><sub line="2">a ==> b</sub><sub line="3">c">d</sub></step>'
    (op,) = _all(OpParser(), text)
    assert isinstance(op, Malformed) and op.label == "Both"


def test_cut_off_step_is_dropped():
    text = '<step label="Rename">\n<sub line="2">Send ==> Go</sub>\n<sub line="9">Se'
    assert _all(OpParser(), text, size=5) == []


def test_missing_label_is_left_empty_for_the_director_to_fill():
    assert _all(OpParser(), '<sub line="2">a ==> b</sub>') == [Patch("", [Sub(2, "a", "b")])]


def test_elsewhere_names_the_component_a_change_belongs_to():
    from pablo.ops import Elsewhere

    (op,) = OpParser().feed('<elsewhere component="Button">That is part of Button.</elsewhere>')
    assert op == Elsewhere("Button", "That is part of Button.")
    # Without a component there is nothing to open: it is only something said.
    (op,) = OpParser().feed("<elsewhere>That lives somewhere else.</elsewhere>")
    assert op == Say("That lives somewhere else.")


def test_elsewhere_with_nothing_inside_still_names_the_component():
    """Models close it in one tag when they have nothing to add. It names a component all the same."""
    (op,) = OpParser().feed('<elsewhere component="DecisionTrace"/>')
    assert op.component == "DecisionTrace" and op.text
