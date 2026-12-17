"""What the page drew, as the page reports it, and how a change is described from that."""

import pytest

from talkman.director import Director
from talkman.seen import NOTHING, effect, parse
from talkman.trace import Trace, load
from tests.test_director import STARTER, FakeBrain, swap


def look(changes=(), **over):
    return {
        "id": "s2",
        "since": "s1",
        "first": False,
        "view": [1200, 800],
        "layout": "fit",
        "elements": [{"line": 3, "tag": "button", "text": "Send", "box": [10, 20, 84, 36]}],
        "changes": list(changes),
        "more": 0,
        "beyond": 0,
        **over,
    }


def changed(tag="button", text="Send", line=3, key="0", **what):
    return {"what": "changed", "key": key, "tag": tag, "line": line, "text": text, **what}


def said(changes, **over) -> str:
    return effect(parse(look(changes, **over))).text


# -- taking it in ------------------------------------------------------------


def test_a_look_is_read_from_the_page_s_message():
    got = parse(look([changed(box={"width": [240, 800]}, styles={"color": ["#000000", "#ffffff"]})]))
    assert (got.id, got.since, got.first, got.view, got.layout) == ("s2", "s1", False, (1200, 800), "fit")
    change = got.changes[0]
    assert (change.what, change.tag, change.text, change.line) == ("changed", "button", "Send", 3)
    assert change.box == {"width": (240.0, 800.0)}
    assert change.styles == {"color": ("#000000", "#ffffff")}
    assert got.elements[0]["tag"] == "button"


@pytest.mark.parametrize("raw", [None, "seen", [], {}, {"id": ""}, {"id": 7}])
def test_what_is_not_a_look_is_not_read(raw):
    assert parse(raw) is None


def test_parts_of_a_look_that_make_no_sense_are_left_out():
    got = parse(look(["nonsense", {"what": "exploded"}, changed(box={"width": ["wide", 3]}, styles="red")]))
    assert [(c.what, c.box, c.styles) for c in got.changes] == [("changed", {}, {})]


# -- saying what changed -----------------------------------------------------


def test_a_change_that_left_the_screen_as_it_was_is_said_to_have_changed_nothing():
    result = effect(parse(look([])))
    assert (result.changed, result.text) == (False, NOTHING)


def test_the_first_look_has_nothing_to_compare_with_and_says_nothing():
    assert effect(parse(look([], first=True, since=None))) is None


def test_a_change_is_described_by_the_element_and_what_was_measured():
    text = said([changed(styles={"font-size": ["15px", "16px"]}, box={"height": [52, 54]})])
    assert text == '<button> "Send": font-size 15px → 16px, height 52 → 54.'
    assert effect(parse(look([changed(box={"height": [52, 54]})]))).changed is True


def test_the_same_change_on_all_four_sides_is_said_once():
    sides = {f"padding-{side}": ["8px", "12px"] for side in ("top", "right", "bottom", "left")}
    assert said([changed(styles=sides)]) == '<button> "Send": padding 8px → 12px.'


def test_the_same_change_on_all_four_corners_is_said_once():
    corners = {f"border-{corner}-radius": ["8px", "24px"] for corner in ("top-left", "top-right", "bottom-right", "bottom-left")}
    assert said([changed(styles=corners)]) == '<button> "Send": border-radius 8px → 24px.'


def test_a_change_on_one_side_keeps_its_side():
    assert said([changed(styles={"padding-left": ["12px", "20px"]})]) == '<button> "Send": padding-left 12px → 20px.'


def test_a_move_is_said_as_a_direction_and_a_distance():
    assert said([changed(box={"left": [100, 88], "top": [40, 48]})]) == '<button> "Send": moved left 12, moved down 8.'


def test_what_an_element_now_shows_is_quoted():
    assert said([changed(text="Submit", words=["Send", "Submit"])]) == '<button> "Submit": now shows "Submit" (was "Send").'


def test_a_change_that_is_not_drawn_is_still_nothing_in_view_and_is_named():
    # A tooltip, a link's address, a name for screen readers: set, and nothing to see.
    result = effect(parse(look([changed(attrs={"title": ["", "Follow Alex"]})])))
    assert result.changed is False
    assert result.text == f'{NOTHING} Changed without showing: title on <button> "Send".'


def test_an_attribute_is_not_what_is_said_of_a_change_that_can_be_seen():
    text = said([changed(styles={"color": ["#000000", "#ffffff"]}, attrs={"title": ["", "Follow"]})])
    assert text == '<button> "Send": color #000000 → #ffffff.'


def test_something_that_can_no_longer_be_seen_is_said_with_the_reason():
    text = said([changed(tag="img", text="", hidden=["", "facing away or clipped"])])
    assert text == "<img> on line 3: can no longer be seen (facing away or clipped)."
    assert said([changed(tag="img", text="", hidden=["not displayed", ""])]) == "<img> on line 3: can be seen again."


def test_what_was_added_and_removed_is_named():
    text = said(
        [
            {"what": "added", "key": "0/1", "tag": "span", "line": 9, "text": "Talk"},
            {"what": "removed", "key": "0/0", "tag": "svg", "line": 8, "text": "arrow-up icon"},
        ]
    )
    assert text == 'Added <span> "Talk"; removed <svg> "arrow-up icon".'


def test_what_only_moved_or_resized_because_of_something_else_is_counted():
    text = said(
        [
            changed(styles={"padding-left": ["12px", "20px"]}, box={"width": [84, 92]}),
            changed(tag="div", text="", key="1", line=5, box={"left": [100, 108]}),
            changed(tag="p", text="", key="2", line=6, box={"left": [200, 208]}),
        ]
    )
    assert text == '<button> "Send": padding-left 12px → 20px, width 84 → 92; 2 other elements moved or resized.'


def test_when_only_sizes_and_places_changed_the_outermost_is_described():
    text = said(
        [
            changed(tag="div", text="", key="0", line=2, box={"width": [240, 800]}),
            changed(key="0/0", box={"left": [200, 760]}),
        ]
    )
    assert text == "<div> on line 2: width 240 → 800; 1 other element moved or resized."


def test_a_long_list_of_details_is_cut_and_the_rest_counted():
    styles = {name: ["a", "b"] for name in ("color", "cursor", "display", "float", "opacity")}
    assert said([changed(styles=styles)]) == '<button> "Send": color a → b, cursor a → b, display a → b and 2 more.'


def test_changes_the_page_did_not_list_are_counted_too():
    text = said([changed(styles={"color": ["#000000", "#ffffff"]})], more=4)
    assert text == '<button> "Send": color #000000 → #ffffff; 4 other elements changed.'


# -- the edit loop -----------------------------------------------------------


@pytest.fixture
async def seeing(tmp_path):
    brain = FakeBrain()
    sent: list[dict] = []
    path = tmp_path / "t.jsonl"

    async def send(msg):
        sent.append(msg)

    d = Director(brain, send, None, starter=STARTER, trace=Trace(path))
    d.settle_s = 0.05
    d.fanout = 1
    d.start()
    await d.on_hello([], None)
    await d.wait_idle()
    brain.fast_script = [[swap("Go", "Send")]]
    d.on_final("make it say send")
    await d.wait_idle()
    yield d, brain, sent, lambda kind: [e for e in load(path) if e["e"] == kind]
    await d.aclose()


async def test_what_the_page_drew_is_recorded_and_the_designer_is_told(seeing):
    d, brain, sent, events = seeing
    await d.on_seen(look([changed(text="Send", words=["Go", "Send"])]))
    told = [m for m in sent if m["t"] == "effect"]
    assert told == [{"t": "effect", "id": "s2", "changed": True, "text": '<button> "Send": now shows "Send" (was "Go").'}]
    seen = events("seen")
    assert (seen[0]["id"], seen[0]["since"], seen[0]["changed"], seen[0]["text"]) == ("s2", "s1", True, told[0]["text"])
    assert seen[0]["changes"][0]["words"] == ["Go", "Send"]
    assert d.screen.id == "s2"


async def test_a_change_that_did_nothing_on_screen_is_told_as_that(seeing):
    d, brain, sent, events = seeing
    await d.on_seen(look([]))
    told = [m for m in sent if m["t"] == "effect"]
    assert told == [{"t": "effect", "id": "s2", "changed": False, "text": f"{NOTHING} The code changed, so it may behave differently."}]


async def test_a_look_at_a_state_the_agent_does_not_know_is_ignored(seeing):
    d, brain, sent, events = seeing
    await d.on_seen(look([], id="s99"))
    await d.on_seen("nonsense")
    assert not [m for m in sent if m["t"] == "effect"] and not events("seen")


async def test_going_on_from_a_state_the_designer_scrubbed_to_is_not_reported_as_a_change(seeing):
    d, brain, sent, events = seeing
    d.on_view("s1")  # the designer scrubs back
    brain.fast_script = [[swap("Go", "Talk")]]
    d.on_final("make it say talk")
    await d.wait_idle()
    jump = next(m for m in sent if m["t"] == "state" and m["kind"] == "jump")
    # That state was already on screen when the designer spoke: nothing changing is no news.
    await d.on_seen(look([], id=jump["id"], since="s1"))
    assert not [m for m in sent if m["t"] == "effect"]
    assert events("seen")[-1]["id"] == jump["id"]


# -- what is on screen, as a model is given it ----------------------------------


def on_screen(elements, **over) -> str:
    from talkman.seen import screen

    return screen(parse(look([], elements=elements, **over)))


def test_what_is_on_screen_is_given_as_each_element_with_its_line_size_and_place():
    text = on_screen(
        [
            {"line": 2, "tag": "div", "text": "Alex Rivera Follow", "box": [440, 310, 320, 180]},
            {"line": 3, "tag": "h2", "text": "Alex Rivera", "box": [464, 334, 110.9, 33]},
        ]
    )
    assert text == (
        '<screen state="s2" view="1200x800" layout="fit">\n'
        '2| <div> "Alex Rivera Follow" 320x180 at 440,310\n'
        '3| <h2> "Alex Rivera" 110.9x33 at 464,334\n'
        "</screen>"
    )


def test_an_element_that_cannot_be_seen_is_given_with_the_reason():
    text = on_screen([{"line": 5, "tag": "img", "text": "", "box": [0, 0, 40, 40], "hidden": "covered by <div>"}])
    assert "5| <img> 40x40 at 0,0, cannot be seen: covered by <div>\n" in text


def test_an_element_whose_line_is_not_known_is_given_without_one():
    text = on_screen([{"line": 0, "tag": "button", "text": "Buy", "box": [10, 20, 84, 36]}], layout="")
    assert text == '<screen state="s2" view="1200x800">\n<button> "Buy" 84x36 at 10,20\n</screen>'


def test_long_words_are_cut_and_what_does_not_fit_is_counted():
    elements = [{"line": n + 1, "tag": "p", "text": "word " * 40, "box": [0, n * 20, 300, 20]} for n in range(90)]
    from talkman.seen import screen

    text = screen(parse(look([], elements=elements)), max_elements=10)
    lines = text.splitlines()
    assert len(lines) == 13 and lines[-2] == "and 80 more in view, not listed"
    assert all(len(line) < 80 for line in lines)
    short = screen(parse(look([], elements=elements)), max_chars=400)
    # The limit is on the elements listed: the lines around them come on top.
    assert len("\n".join(short.splitlines()[1:-2])) <= 400 and "more in view, not listed" in short


def test_what_the_page_sent_that_is_not_an_element_is_left_out():
    text = on_screen([{"tag": 7}, {"line": 1, "tag": "p", "text": "Hi", "box": [0, 0, "wide", 2]}, {"line": 2, "tag": "p", "text": "Hi", "box": [0, 0, 20, 10]}])
    assert text.splitlines()[1:-1] == ['2| <p> "Hi" 20x10 at 0,0']


def test_a_very_large_page_says_how_much_of_it_was_not_read():
    assert "\n240 elements further down the page were not read\n" in on_screen([], beyond=240)


# -- something new -------------------------------------------------------------------------


def added(**over):
    return {
        "what": "added",
        "key": "0/0",
        "tag": "div",
        "line": 3,
        "text": "Drop a file Browse",
        "holds": [{"tag": "svg", "text": "upload icon"}, {"tag": "p", "text": "Drop a file"}, {"tag": "button", "text": "Browse"}],
        **over,
    }


def test_something_new_is_described_with_what_it_holds():
    assert said([added()]) == 'Added <div> "Drop a file Browse" holding <svg> "upload icon", <p> "Drop a file", <button> "Browse".'


def test_what_a_new_thing_holds_is_cut_to_the_length_asked_for_and_the_rest_counted():
    holds = [{"tag": "p", "text": f"Line {n}"} for n in range(6)]
    assert said([added(holds=holds, more=4)]) == 'Added <div> "Drop a file Browse" holding <p> "Line 0", <p> "Line 1", <p> "Line 2" and 7 more.'
    full = effect(parse(look([added(holds=holds, more=4)])), 8, 10).text
    assert full.endswith('<p> "Line 5" and 4 more.')


def test_what_a_new_thing_holds_survives_being_recorded():
    change = parse(look([added(more=2)])).changes[0]
    assert change.to_dict()["holds"] == [["svg", "upload icon"], ["p", "Drop a file"], ["button", "Browse"]]
    assert change.to_dict()["more"] == 2
    # And is read back from a record, where it is kept as pairs.
    again = parse(look([{**added(), "holds": change.to_dict()["holds"]}])).changes[0]
    assert again.holds == change.holds


def test_the_parts_of_a_new_thing_that_have_no_words_are_counted():
    text = said([added(wordless=3)])
    assert text == 'Added <div> "Drop a file Browse" holding <svg> "upload icon", <p> "Drop a file", <button> "Browse", and 3 parts without words.'
    assert said([added(holds=[], wordless=2)]) == 'Added <div> "Drop a file Browse" holding 2 parts without words.'
    assert parse(look([added(wordless=3)])).changes[0].to_dict()["wordless"] == 3


def test_an_element_given_another_tag_is_said_to_be_that_and_not_gone():
    text = said([changed(tag="main", text="My tasks Add", was="div", attrs={"aria-label": ["", "Task list"]})])
    assert text == '<main> "My tasks Add": was a <div>.'
    assert parse(look([changed(tag="main", was="div")])).changes[0].to_dict()["was"] == "div"


# -- the element an edit was about ---------------------------------------------------------


def dot_made_bigger():
    """The dot on line 9 was made bigger. All the page can say of it is that its size changed,
    which is also all it can say of everything the change pushed aside."""
    return [
        changed(tag="div", text="Maya sent you a message", key="0", line=6, box={"height": [40, 42]}),
        changed(tag="span", text="Maya sent you a message", key="0/0", line=7, box={"width": [306, 304]}),
        changed(tag="span", text="", key="0/1", line=9, box={"width": [8, 10], "height": [8, 10]}),
        changed(tag="p", text="2 min ago", key="0/2", line=11, box={"left": [300, 302]}),
    ]


def test_without_knowing_what_was_edited_the_outermost_of_what_moved_is_described():
    assert said(dot_made_bigger()).startswith('<div> "Maya sent you a message": height 40 → 42; 3 other elements moved or resized')


def test_the_element_written_on_the_edited_line_is_the_one_described():
    text = effect(parse(look(dot_made_bigger())), edited={9}).text
    assert text == "<span> on line 9: width 8 → 10, height 8 → 10; 3 other elements moved or resized."


def test_an_edit_inside_an_opening_tag_that_runs_over_lines_belongs_to_that_element():
    # The class that changed is on line 10. The element it belongs to opens on line 9.
    text = effect(parse(look(dot_made_bigger())), edited={10}).text
    assert text.startswith("<span> on line 9: width 8 → 10, height 8 → 10;")


def test_what_else_changed_in_itself_is_still_spelled_out_after_what_was_edited():
    changes = dot_made_bigger() + [changed(tag="h1", text="Inbox", key="1", line=20, styles={"color": ["#000000", "#ff0000"]})]
    text = effect(parse(look(changes)), edited={9}).text
    assert text == '<span> on line 9: width 8 → 10, height 8 → 10; <h1> "Inbox": color #000000 → #ff0000; 3 other elements moved or resized.'


def test_an_edit_that_is_on_no_element_that_changed_leaves_the_description_as_it_was():
    assert effect(parse(look(dot_made_bigger())), edited={200}).text == said(dot_made_bigger())


async def test_the_designer_is_told_about_the_element_the_edit_was_made_to(seeing):
    d, brain, sent, events = seeing
    # The button is written on line 1, and line 1 is what the edit changed. All the page saw was sizes.
    await d.on_seen(
        look(
            [
                changed(tag="div", text="", key="0", line=0, box={"height": [40, 44]}),
                changed(text="Send", key="0/0", line=1, box={"width": [40, 52]}),
            ]
        )
    )
    told = [m for m in sent if m["t"] == "effect"][-1]
    assert told["text"] == '<button> "Send": width 40 → 52; 1 other element moved or resized.'
    assert events("seen")[-1]["edited"] == [1]


# -- what was pointed at ---------------------------------------------------------------------


def pointed_at_the_button():
    """The designer pointed at the button, which was at 0/1. The edit also changed the heading beside it."""
    return [
        changed(key="0/1", within="0/1", styles={"font-size": ["14px", "16px"]}),
        changed(tag="h2", text="Pro", key="0/0", within="0/0", line=2, styles={"margin-top": ["20px", "0px"]}),
        changed(tag="div", text="", key="0", within="0", line=1, box={"height": [120, 110]}),
    ]


def test_what_changed_outside_what_was_pointed_at_is_said_apart():
    told = effect(parse(look(pointed_at_the_button())), target=("0/1",))
    assert told.text == (
        '<button> "Send": font-size 14px → 16px; 1 other element moved or resized. '
        'Outside what was pointed at: <h2> "Pro": margin-top 20px → 0px.'
    )
    assert told.outside == '<h2> "Pro": margin-top 20px → 0px'


def test_what_is_inside_what_was_pointed_at_is_part_of_it():
    inside = [
        changed(tag="div", text="", key="0/1", within="0/1", line=3, styles={"padding-left": ["8px", "12px"]}),
        changed(tag="span", text="Go", key="0/1/0", within="0/1/0", line=4, styles={"color": ["#000000", "#ffffff"]}),
        {"what": "added", "key": "0/1/1", "tag": "svg", "line": 5, "text": "arrow icon", "within": "0/1"},
    ]
    told = effect(parse(look(inside)), target=("0/1",))
    assert told.outside == "" and "Outside" not in told.text


def test_what_only_moved_or_resized_is_never_outside_since_it_follows_from_the_change():
    told = effect(parse(look(pointed_at_the_button()[:1] + pointed_at_the_button()[2:])), target=("0/1",))
    assert told.outside == ""


def test_an_edit_made_to_something_else_is_outside_even_when_all_it_did_was_resize_it():
    # "Make this bigger", pointing at the button, and the edit was written on the heading's line.
    # A bigger font shows as a taller heading, which pushes the button down.
    grew = [
        changed(tag="h2", text="Pro", key="0/0", within="0/0", line=2, box={"height": [25.5, 33]}),
        changed(key="0/1", within="0/1", box={"top": [80, 87.5]}),
    ]
    told = effect(parse(look(grew)), edited={2}, target=("0/1",))
    assert told.text == (
        "What was pointed at did not change in itself; 1 other element moved or resized. "
        'Outside what was pointed at: <h2> "Pro": height 25.5 → 33.'
    )


def test_what_was_pointed_at_getting_another_size_is_said_though_the_edit_was_made_around_it():
    # "Make this wider", and the edit was to the row that holds it: the button did get wider.
    wider = [
        changed(tag="div", text="Send", key="0", within="0", line=1, box={"width": [320, 400]}),
        changed(key="0/1", within="0/1", box={"width": [84, 120]}),
    ]
    told = effect(parse(look(wider)), edited={1}, target=("0/1",))
    assert told.text == '<button> "Send": width 84 → 120. Outside what was pointed at: <div> "Send": width 320 → 400.'


def test_with_nothing_pointed_at_nothing_is_outside():
    assert effect(parse(look(pointed_at_the_button()))).outside == ""


def test_a_change_that_missed_what_was_pointed_at_altogether_says_so():
    missed = [changed(tag="h2", text="Pro", key="0/0", within="0/0", line=2, styles={"margin-top": ["20px", "0px"]})]
    told = effect(parse(look(missed)), target=("0/1",))
    assert told.text == 'What was pointed at did not change in itself. Outside what was pointed at: <h2> "Pro": margin-top 20px → 0px.'
