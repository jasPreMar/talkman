from pablo.ops import Edit, Escalate, OpParser, Replay, Rewrite, Say, Show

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
