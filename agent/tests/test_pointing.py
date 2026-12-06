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
    assert (rest.target, rest.here) == (BUTTON, True)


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
    assert len(got) == 1 and got[0].target == renamed


def test_messages_that_arrive_out_of_order_are_ignored():
    p = Pointing(Clock())
    p.update(BUTTON, None, seq=2)
    p.update(INPUT, None, seq=1)
    assert p.during(0)[0].target == BUTTON


def test_typed_words_get_what_the_pointer_was_on_when_they_were_sent():
    """The page sends it with the words. Where the pointer has been otherwise says nothing about them."""
    clock = Clock()
    p = Pointing(clock)
    p.update(INPUT, None)
    clock.now += 0.5
    assert p.pointed(None, typed=(BUTTON,)) == Pointed((Rest(BUTTON, here=True, typed=True),), None)
    # Typed with the pointer hidden, or over Pablo's own toolbar: nothing came with the words.
    assert not p.pointed(None)


def test_a_selection_goes_with_typed_and_spoken_words_alike():
    clock = Clock()
    p = Pointing(clock)
    p.update(INPUT, BUTTON)
    clock.now += 0.5
    assert p.pointed(None) == Pointed((), BUTTON)
    spoken = p.pointed(clock.now - 1.0)
    assert [r.target for r in spoken.rests] == [INPUT] and spoken.selected == BUTTON


def test_where_the_pointer_went_after_the_words_is_not_what_was_pointed_at():
    """The model may be asked well after the words, and the pointer has moved on by then."""
    clock = Clock()
    p = Pointing(clock)
    p.update(INPUT, None)  # pointing at the field
    clock.now += 2.0
    said_from, said_to = clock.now - 1.0, clock.now  # "make this tighter"
    clock.now += 1.5
    p.update(BUTTON, None)  # then on to something else, while Pablo was busy
    clock.now += 3.0
    got = p.during(said_from, said_to)
    assert [(r.target.tag, r.here) for r in got] == [("input", True)]


def test_a_pointer_that_was_put_away_before_the_words_is_not_pointing():
    """The page reports no element once the pointer is hidden for not moving, or is over the toolbar."""
    clock = Clock()
    p = Pointing(clock)
    p.update(BUTTON, None)
    clock.now += 4.0
    p.update(None, None)  # hidden
    clock.now += 2.0
    assert p.during(clock.now - 1.0, clock.now) == ()
    # Words that began while it was still showing keep it.
    assert [r.here for r in p.during(clock.now - 3.0, clock.now)] == [False]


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
        (Rest(INPUT, here=False), Rest(BUTTON, here=True)),
        None,
    )
    (block,) = render(pointed, CODE)
    assert block.startswith("<pointer>\n1. line 4") and "\n2. line 5" in block
    assert "then moved on" in block and "was on it as these words were said" in block
    typed = Pointed((Rest(BUTTON, here=True, typed=True),), None)
    assert "was on it when this was typed" in render(typed, CODE)[0]


def test_a_showing_pointer_is_never_played_down():
    """The page only reports a pointer that is showing. Nothing here may tell the model to doubt it."""
    from pablo.prompts import FAST_PROJECT, FAST_SYSTEM

    block = render(Pointed((Rest(BUTTON, here=True),), None), CODE)[0]
    for text in (block, FAST_SYSTEM, FAST_PROJECT):
        assert "has not moved" not in text and "may only be resting" not in text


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
    # Its text and most of its classes are on one line of the file: that is where it is written.
    text = describe(target, CODE)
    assert text.startswith('line 5 `<button className="rounded-full bg-black">Send</button>`: the <button> showing "Send"')
    assert "found by its text and class names" in text
    # Nothing in the file looks like it: the model is told how to look, and that it may be elsewhere.
    text = describe(parse_target({**raw, "text": "Pay", "cls": "btn-primary"}), CODE)
    assert text.startswith('the <button> showing "Pay" with class "btn-primary", inside <form>')
    assert "find it by its text and class names" in text and "line" not in text.split(".")[0]


def test_project_prompts_keep_the_file_and_never_rewrite_it():
    from pablo.prompts import FAST_PROJECT, FAST_SYSTEM, REPAIR_PROJECT, SLOW_PROJECT, _FOR_PROJECT

    for old, new in _FOR_PROJECT:
        if old in new:
            continue  # a line that gains something for a project, and stays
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


# -- which component draws an element, and where that is written ------------------------------

CARD = """import { Button } from "@/components/ui/button";
import Badge from "./Badge";

export function PriceCard({ plan }) {
  return (
    <div className="rounded-xl border p-6">
      <Badge>{plan.tag}</Badge>
      <h3 className="text-lg font-medium">{plan.name}</h3>
      <Button className="mt-4 w-full">Buy</Button>
    </div>
  );
}
"""


def _seen(**fields):
    return parse_target({"id": 1, "line": 0, "tag": "div", "text": "", "path": [], **fields})


def test_parse_target_reads_the_components_that_draw_an_element():
    target = _seen(tag="button", by=[{"name": "Button"}, {"name": "PriceCard"}, {"file": "/repo/src/Pricing.vue"}, "junk"])
    assert target.by == (("Button", ""), ("PriceCard", ""), ("", "/repo/src/Pricing.vue"))


def test_an_element_written_in_this_file_is_given_its_line():
    heading = _seen(tag="h3", text="Pro", cls="text-lg font-medium", by=[{"name": "PriceCard"}])
    text = describe(heading, CODE.replace(CODE, CARD))
    assert "line 8 `<h3 className=\"text-lg font-medium\">{plan.name}</h3>`" in text
    assert "another file" not in text


def test_an_element_drawn_by_a_component_this_file_only_uses_says_so():
    """The button's own classes are not in this file: `Button` writes them, in its own file."""
    button = _seen(tag="button", text="Buy", cls="inline-flex h-9 items-center rounded-md bg-black", by=[{"name": "Button"}, {"name": "PriceCard"}])
    text = describe(button, CARD)
    assert "written in the component `Button`, which `PriceCard` in this file uses at line 9" in text
    assert "written in another file" in text and '<elsewhere component="Button">' in text


def test_an_element_this_file_does_not_draw_at_all_names_who_does():
    footer = _seen(tag="p", text="Made in Oslo", cls="text-sm", by=[{"name": "Footer"}, {"name": "RootLayout"}])
    text = describe(footer, CARD)
    assert "does not seem to be part of what this file draws" in text and "`Footer`, which `RootLayout` uses" in text
    assert '<elsewhere component="Footer">' in text


def test_a_brain_that_can_open_other_files_is_told_to_make_the_change_there_and_never_to_hand_it_back():
    """It reads and writes the project itself: sending it away with a tag would leave the change unmade."""
    button = _seen(tag="button", text="Buy", cls="inline-flex h-9 items-center rounded-md bg-black", by=[{"name": "Button", "file": "components/ui/button.tsx"}, {"name": "PriceCard"}])
    footer = _seen(tag="p", text="Made in Oslo", cls="text-sm", by=[{"name": "Footer"}, {"name": "RootLayout"}])
    lost = _seen(tag="p", text="Nowhere", cls="text-sm")
    for target in (button, footer, lost):
        text = describe(target, CARD, reach=True)
        assert "elsewhere" not in text and "do not edit" not in text and "cannot change it" not in text
    text = describe(button, CARD, reach=True)
    assert "written in the component `Button`, which `PriceCard` in this file uses at line 9" in text
    assert "when the change belongs there, make it in that file" in text and "`components/ui/button.tsx`" in text
    assert "make it in that one's own file" in describe(footer, CARD, reach=True)
    assert "find that file and change it there" in describe(lost, CARD, reach=True)
    (block,) = render(Pointed((Rest(button, True),)), CARD, reach=True)
    assert "elsewhere" not in block and "make it in that file" in block


def test_an_element_known_by_its_looks_is_told_with_its_size_and_place():
    button = _seen(tag="button", text="Buy", cls="h-9", box=[10, 20, 84, 36], by=[{"name": "Button"}, {"name": "PriceCard"}])
    assert 'the <button> showing "Buy" with class "h-9", 84x36 at 10,20' in describe(button, CARD)


def test_a_line_is_only_given_when_one_line_plainly_matches():
    twice = "<p className=\"text-sm\">One</p>\n<p className=\"text-sm\">Two</p>\n"
    assert "line " not in describe(_seen(tag="p", text="Three", cls="text-sm"), twice).split(". ")[0]
    # The words on the line settle it.
    assert "line 2 " in describe(_seen(tag="p", text="Two", cls="text-sm"), twice)


def test_the_file_of_an_imported_component_is_read_from_the_import():
    from pablo.pointing import import_source

    assert import_source("Button", CARD) == "@/components/ui/button"
    assert import_source("Badge", CARD) == "./Badge"
    assert import_source("Icon", 'import Thing, { Star as Icon } from "../icons";') == "../icons"
    assert import_source("Chart", 'const Chart = dynamic(() => import("./Chart"), { ssr: false });') == "./Chart"
    assert import_source("PriceCard", CARD) == ""  # defined here, not imported


def test_only_a_project_is_told_about_other_files():
    """A design made from nothing is one file: nothing in it lives anywhere else."""
    from pablo.prompts import FAST_NEW, FAST_PROJECT, FAST_SYSTEM

    assert "<elsewhere" not in FAST_SYSTEM
    assert '<elsewhere component="Name">' in FAST_PROJECT and "<elsewhere" in FAST_NEW
    assert "by how it looks on the page" in FAST_PROJECT and "by how it looks on the page" not in FAST_SYSTEM


PAGE = """import { Dock } from "@/components/Dock";

export default function Page() {
  return (
    <main>
      <Dock mic={false} />
    </main>
  );
}
"""


def test_a_component_inside_the_one_this_file_uses_names_both():
    """The icon is drawn by `Type`, which `Dock` uses, which this file uses. Either may be where the change belongs."""
    icon = _seen(tag="svg", text="type icon", cls="lucide lucide-type", by=[{"name": "Type"}, {"name": "Dock"}, {"name": "Page"}, {"name": "Root"}])
    text = describe(icon, PAGE)
    assert "written in the component `Type`, which `Dock` uses, which `Page` in this file uses at line 6" in text
    assert "What this file gives `Dock` there" in text
    assert "What `Type` and `Dock` themselves are made of is written in other files" in text
    assert '<elsewhere component="Dock">' in text
    # Who uses this file's own component is said too: a change to where it sits belongs there.
    assert "`Page` is used by `Root`" in text


PROVIDER = """import { Button } from "./ui/button";

export function ProviderButton({ provider }) {
  return <Button className="provider">Continue with {provider}</Button>;
}
"""


def test_who_uses_the_component_is_said_so_an_arrangement_can_go_to_them():
    """Two buttons to swap are each a `ProviderButton`. Their order is written by whoever uses it."""
    button = _seen(tag="button", text="Continue with GitHub", cls="btn provider",
                   by=[{"name": "Button"}, {"name": "ProviderButton"}, {"name": "SignInPanel"}, {"name": "Page"}])
    text = describe(button, PROVIDER)
    assert "written in the component `Button`, which `ProviderButton` in this file uses at line 4" in text
    assert "`ProviderButton` is used by `SignInPanel`, which `Page` uses" in text
    # From a file that draws none of it, the whole way out is given.
    text = describe(button, "export default function Terms() {\n  return <p>Terms</p>;\n}\n")
    assert "written in the component `Button`, which `ProviderButton` uses, which `SignInPanel` uses, which `Page` uses" in text


def test_the_model_is_told_which_component_a_change_belongs_to():
    from pablo.prompts import FAST_PROJECT

    assert "belongs to the component it is written in" in FAST_PROJECT
    assert "belongs to the component that uses them" in FAST_PROJECT


def test_what_is_pointed_at_comes_with_where_it_is_in_the_page_and_its_size():
    from pablo.pointing import describe, parse_target

    target = parse_target({"id": 4, "line": 1, "tag": "button", "text": "Go", "src": "<button>Go</button>", "path": [], "key": "0/2/1", "box": [558.2, 382, 84, 36]})
    assert (target.key, target.box) == ("0/2/1", (558.2, 382.0, 84.0, 36.0))
    assert describe(target, "<button>Go</button>\n").endswith('the <button> showing "Go", 84x36 at 558.2,382')
    # A page that sends neither is still understood.
    plain = parse_target({"id": 4, "line": 1, "tag": "button", "text": "Go", "src": "<button>Go</button>", "path": []})
    assert (plain.key, plain.box) == ("", None)
