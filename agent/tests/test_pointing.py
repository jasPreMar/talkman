from pablo.director import BrainContext
from pablo.pointing import Pointed, Pointing, Rest, Target, describe, locate, parse_target, render
from pablo.prompts import render_context

CODE = """export default function App() {
  return (
    <form className="flex gap-2">
      <input placeholder="Message" />
      <button className="rounded-full bg-black">Send</button>
    </form>
  );
}
"""

BUTTON = Target(id=7, line=5, tag="button", text="Send", src='<button className="rounded-full bg-black">Send</button>',
                path=((3, "form", "Send"),))
INPUT = Target(id=4, line=4, tag="input", text="Message", src='<input placeholder="Message" />',
               path=((3, "form", ""),))


class Clock:
    def __init__(self):
        self.now = 100.0

    def __call__(self):
        return self.now


# -- messages from the browser ----------------------------------------------------------


def test_parse_target_reads_the_browsers_description():
    raw = {
        "id": 7,
        "line": 5,
        "tag": "BUTTON",
        "text": "  Send\n now ",
        "src": '<button className="x">',
        "path": [{"line": 3, "tag": "form", "text": "Message Send"}, {"line": 2, "tag": "main"}],
        "nth": 2,
        "of": 3,
    }
    path = ((3, "form", "Message Send"), (2, "main", ""))
    assert parse_target(raw) == Target(7, 5, "button", "Send now", '<button className="x">', path, 2, 3)


def test_parse_target_rejects_what_it_cannot_use():
    assert parse_target(None) is None
    assert parse_target({"tag": "div"}) is None
    assert parse_target({"line": "x", "tag": "div"}) is None
    assert parse_target({"line": -1, "tag": "div"}) is None
    assert parse_target({"line": 0, "tag": "div"}) is not None  # no line: known only by how it looks
    assert parse_target({"line": 3, "tag": "div><script"}) is None


def test_parse_target_caps_long_text():
    target = parse_target({"line": 1, "tag": "p", "text": "word " * 100, "src": "x" * 500})
    assert len(target.text) <= 80 and len(target.src) <= 200


# -- where the pointer rested -------------------------------------------------------------


def test_the_element_under_the_pointer_is_what_was_pointed_at():
    clock = Clock()
    p = Pointing(clock)
    p.update(BUTTON, None)
    clock.now += 0.4
    (rest,) = p.during(clock.now - 1.0)
    assert (rest.target, rest.here, rest.parked, round(rest.seconds, 2)) == (BUTTON, True, False, 0.4)


def test_rests_come_back_in_order_and_passing_through_does_not_count():
    clock = Clock()
    p = Pointing(clock)
    p.update(INPUT, None)
    clock.now += 0.8
    crossed = Target(id=9, line=3, tag="form")
    p.update(crossed, None)  # crossed on the way to the button
    clock.now += 0.05
    p.update(BUTTON, None)
    clock.now += 0.3
    got = p.during(clock.now - 2.0)
    assert [(r.target.tag, r.here) for r in got] == [("input", False), ("button", True)]


def test_what_was_left_before_the_words_began_is_not_included():
    clock = Clock()
    p = Pointing(clock)
    p.update(INPUT, None)
    clock.now += 1.0
    p.update(BUTTON, None)
    clock.now += 5.0
    got = p.during(clock.now - 1.0)
    assert [r.target.tag for r in got] == ["button"]
    assert got[0].parked  # it had been there well before the words


def test_pointer_off_the_design_points_at_nothing():
    clock = Clock()
    p = Pointing(clock)
    p.update(BUTTON, None)
    clock.now += 1.0
    p.update(None, None)
    clock.now += 3.0
    assert p.during(clock.now - 1.0) == ()
    assert not p.pointed(clock.now - 1.0)


def test_the_same_element_described_afresh_is_one_rest():
    clock = Clock()
    p = Pointing(clock)
    p.update(BUTTON, None)
    clock.now += 0.5
    renamed = Target(id=7, line=6, tag="button", text="Submit", src="<button>Submit</button>")
    p.update(renamed, None)  # an edit moved its line and changed its text
    clock.now += 0.1
    got = p.during(clock.now - 2.0)
    assert len(got) == 1 and got[0].target == renamed and got[0].seconds > 0.5


def test_messages_that_arrive_out_of_order_are_ignored():
    p = Pointing(Clock())
    p.update(BUTTON, None, seq=2)
    p.update(INPUT, None, seq=1)
    assert p.during(0)[0].target == BUTTON


def test_typed_words_only_get_the_selection():
    clock = Clock()
    p = Pointing(clock)
    p.update(INPUT, BUTTON)
    clock.now += 0.5
    assert p.pointed(None) == Pointed((), BUTTON)
    spoken = p.pointed(clock.now - 1.0)
    assert [r.target for r in spoken.rests] == [INPUT] and spoken.selected == BUTTON


def test_pointing_at_the_selection_is_not_listed_twice():
    clock = Clock()
    p = Pointing(clock)
    p.update(BUTTON, BUTTON)
    clock.now += 0.5
    assert p.pointed(clock.now - 1.0) == Pointed((), BUTTON)


# -- where it is written now ---------------------------------------------------------------


def test_locate_trusts_a_line_that_still_matches():
    assert locate(BUTTON, CODE) == 5


def test_locate_follows_a_line_that_an_edit_moved():
    shifted = CODE.replace("    <form", "    <h1>Hi</h1>\n    <form")
    assert locate(BUTTON, shifted) == 6


def test_locate_picks_the_nearest_of_identical_lines():
    code = "<li>a</li>\n<p/>\n<li>a</li>\n<li>a</li>\n"
    assert locate(Target(id=1, line=4, tag="li", src="<li>a</li>"), code + "\n") == 4
    assert locate(Target(id=1, line=2, tag="li", src="<li>a</li>"), code) in (1, 3)


def test_locate_stays_put_when_the_element_itself_was_just_edited():
    edited = CODE.replace("bg-black", "bg-blue-600")
    assert locate(BUTTON, edited) == 5
    assert "bg-blue-600" in describe(BUTTON, edited)  # the line as it is now, not as it was


def test_locate_gives_up_when_the_element_is_gone():
    gone = CODE.replace('      <button className="rounded-full bg-black">Send</button>\n', "")
    assert locate(BUTTON, gone) is None
    assert "not in this version" in describe(BUTTON, gone)


# -- what the brains read --------------------------------------------------------------------


def test_describe_names_the_line_the_element_and_where_it_sits():
    text = describe(BUTTON, CODE)
    assert text.startswith('line 5 `<button className="rounded-full bg-black">Send</button>`: the <button> showing "Send"')
    assert "inside <form> (line 3)" in text  # the button has words of its own
    icon = Target(id=8, line=5, tag="svg", text="arrow-up icon", path=((3, "form", "Send"),))
    assert 'inside <form> showing "Send" (line 3)' in describe(icon, CODE)


def test_describe_says_which_words_the_pointer_is_on():
    select = Target(id=3, line=4, tag="div", text="Team Design Engineering", under="Design")
    assert 'with the pointer right on the words "Design"' in describe(select, CODE)
    same = Target(id=3, line=4, tag="span", text="Design", under="Design")
    assert "pointer right on" not in describe(same, CODE)


def test_describe_says_when_a_loop_draws_several():
    card = Target(id=2, line=9, tag="li", text="Pro", src="<li>{plan.name}</li>", nth=2, of=3)
    code = "\n" * 8 + "<li>{plan.name}</li>\n"
    text = describe(card, code)
    assert "Line 9 is drawn 3 times" in text and "this is number 2" in text
    assert "Editing line 9 would change all 3" in text


def test_render_distinguishes_arriving_from_resting_and_numbers_several():
    pointed = Pointed(
        (Rest(INPUT, here=False), Rest(BUTTON, here=True, parked=False, seconds=0.4)),
        None,
    )
    (block,) = render(pointed, CODE)
    assert block.startswith("<pointer>\n1. line 4") and "\n2. line 5" in block
    assert "then moved on" in block and "moved there as these words were said" in block
    parked = Pointed((Rest(BUTTON, here=True, parked=True, seconds=12.2),), None)
    assert "has not moved for 12 seconds" in render(parked, CODE)[0]


def test_context_carries_selection_and_pointer_after_the_words():
    ctx = BrainContext(
        code=CODE,
        head_id="s1",
        states=[],
        handled="",
        new="make this blue",
        pointed=Pointed((Rest(INPUT, here=True),), BUTTON),
    )
    text = render_context(ctx, numbered=True)
    assert text.index("<new>") < text.index("<selected>line 5") < text.index("<pointer>\nline 4")
    assert "<pointer>" not in render_context(BrainContext(CODE, "s1", [], "", "make it blue"))


# -- an element of a page Pablo did not build ---------------------------------------------------


def test_an_element_without_a_line_is_described_by_how_it_looks():
    raw = {"id": 3, "line": 0, "tag": "button", "text": "Send", "cls": "rounded-full bg-black px-3", "path": [{"line": 0, "tag": "form"}]}
    target = parse_target(raw)
    assert target is not None and target.cls == "rounded-full bg-black px-3"
    text = describe(target, CODE)
    assert text.startswith('the <button> showing "Send" with class "rounded-full bg-black px-3", inside <form>')
    assert "find it by its text and class names" in text and "line" not in text.split(".")[0]


def test_project_prompts_keep_the_file_and_never_rewrite_it():
    from pablo.prompts import FAST_PROJECT, FAST_SYSTEM, REPAIR_PROJECT, SLOW_PROJECT, _FOR_PROJECT

    for old, _ in _FOR_PROJECT:
        assert old not in FAST_PROJECT + SLOW_PROJECT + REPAIR_PROJECT, old[:50]
    for system in (FAST_PROJECT, SLOW_PROJECT, REPAIR_PROJECT):
        assert "from the designer's own project" in system and "single React file" not in system
    assert "<rewrite" not in FAST_PROJECT and "<rewrite" not in SLOW_PROJECT and "<rewrite" not in REPAIR_PROJECT
    assert "<rewrite" in FAST_SYSTEM  # the design made from nothing still starts with one


def test_context_names_the_project_file():
    ctx = BrainContext(code=CODE, head_id="s1", states=[], handled="", new="x", project="web/src/Dock.tsx")
    assert '<file path="web/src/Dock.tsx">' in render_context(ctx, numbered=True)
    assert "<file>\n" in render_context(BrainContext(CODE, "s1", [], "", "x"))


def test_a_new_empty_project_file_is_written_whole_and_named_after_itself():
    """A component the designer just created has nothing in it: there is nothing to edit yet."""
    from pablo.prompts import FAST_NEW, FAST_PROJECT, FAST_SYSTEM, REPAIR_NEW, SLOW_NEW, systems

    for prompt in (FAST_NEW, SLOW_NEW, REPAIR_NEW):
        assert "<rewrite" in prompt
        assert "designer's own project" in prompt
        assert "named after the file" in prompt
    empty = BrainContext(code="\n", head_id="s1", states=[], handled="", new="a price card", project="src/components/PriceCard.tsx")
    written = BrainContext(code="export function A() {}\n", head_id="s1", states=[], handled="", new="x", project="src/A.tsx")
    scratch = BrainContext(code="", head_id="s1", states=[], handled="", new="x")
    assert systems(empty).fast is FAST_NEW
    assert systems(written).fast is FAST_PROJECT
    assert systems(scratch).fast is FAST_SYSTEM
