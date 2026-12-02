"""Scoring a session from its record: what each request came to, and how a set of them adds up."""

from pablo.measure import Turn, grade, score, summarise


def ev(at, e, **fields):
    return {"at": 1000.0 + at, "e": e, **fields}


def seen(at, id, since, changes, **over):
    return ev(at, "seen", id=id, since=since, first=False, view=[1200, 800], layout="fit", changes=changes, more=0, beyond=0, elements=[], **over)


WIDER = [{"what": "changed", "key": "0", "tag": "div", "line": 3, "text": "Pro", "box": {"width": [320, 384]}}]
BOLD = [{"what": "changed", "key": "0/0", "tag": "h2", "line": 4, "text": "Pro", "styles": {"font-weight": ["500", "600"]}}]

RECORD = [
    ev(0.0, "hello", states=1),
    # A change that went well and was judged right.
    ev(1.0, "heard", how="typed", text="make the card wider"),
    ev(1.0, "ask", brain="fast", model="quick"),
    ev(1.0, "ask", brain="fast", model="quick"),
    ev(1.9, "sent", t="state", id="s2", kind="edit", label="Card wider", cause="make the card wider"),
    ev(1.9, "handled", words="make the card wider", why="acted"),
    seen(2.1, "s2", "s1", WIDER),
    ev(2.1, "ask", brain="judge", model="strong"),
    ev(2.6, "judged", turn=1, ok=True),
    # A change that showed nothing, was looked at again and put right.
    ev(10.0, "heard", how="typed", text="make the name bold"),
    ev(10.0, "ask", brain="fast", model="quick"),
    ev(10.5, "sent", t="state", id="s3", kind="edit", label="Bold name", cause="make the name bold"),
    ev(10.5, "handled", words="make the name bold", why="acted"),
    seen(10.7, "s3", "s2", []),
    ev(10.7, "trouble", turn=2, why='"Bold name" was made, and the page measured: Nothing in view changed.'),
    ev(10.7, "ask", brain="rethink", model="strong"),
    ev(12.0, "tried", turn=2, label="Name semibold", ok=True, text="x"),
    ev(12.0, "ask", brain="rethink", model="strong"),
    ev(13.0, "sent", t="state", id="s4", kind="edit", label="Name semibold", cause="make the name bold"),
    ev(13.0, "looked", turn=2, outcome="fixed", tries=1),
    seen(13.2, "s4", "s3", BOLD),
    # A question, answered in words.
    ev(20.0, "heard", how="typed", text="what font is that"),
    ev(20.0, "ask", brain="fast", model="quick"),
    ev(20.4, "sent", t="say", text="It is Inter."),
    ev(20.4, "handled", words="what font is that", why="acted"),
    # Words nothing was done about.
    ev(30.0, "heard", how="typed", text="make it pop"),
    ev(30.0, "ask", brain="fast", model="quick"),
    ev(30.6, "handled", words="make it pop", why="nothing to do"),
    # A refusal by the model service.
    ev(40.0, "heard", how="typed", text="add a footer"),
    ev(40.2, "error", where="fast call", error="rate limited"),
]


def test_a_record_is_read_as_one_turn_for_each_request():
    turns = score(RECORD)
    assert [t.words for t in turns] == ["make the card wider", "make the name bold", "what font is that", "make it pop", "add a footer"]


def test_a_turn_holds_what_was_made_how_long_it_took_and_what_was_measured():
    wider = score(RECORD)[0]
    assert (wider.outcome, wider.first_s, wider.judged) == ("acted", 0.9, True)
    assert wider.asks == {"fast": 2, "judge": 1}
    assert [(s.id, s.label, s.second, s.changed) for s in wider.states] == [("s2", "Card wider", False, True)]
    assert wider.states[0].measured == '<div> "Pro": width 320 → 384.'


def test_what_a_second_look_made_is_kept_apart_from_the_first_attempt():
    bold = score(RECORD)[1]
    assert (bold.trouble != "", bold.looked, bold.tries) == (True, "fixed", 1)
    assert [(s.id, s.second, s.changed) for s in bold.states] == [("s3", False, False), ("s4", True, True)]
    assert bold.first_s == 0.5 and bold.settled_s == 3.2


def test_what_was_said_and_what_failed_are_kept():
    _, _, question, nothing, refused = score(RECORD)
    assert question.said == ["It is Inter."] and question.first_s == 0.4
    assert (nothing.outcome, nothing.states, nothing.said) == ("nothing to do", [], [])
    assert refused.errors == ["rate limited"]


def test_a_turn_is_graded_by_what_the_referee_said_of_it():
    wider, bold, question, nothing, refused = score(RECORD)
    wider.referee_first = wider.referee_final = True
    bold.referee_first, bold.referee_final = False, True
    assert grade(wider) == "right first time"
    assert grade(bold) == "put right"
    assert grade(question) == "answered"
    assert grade(nothing) == "nothing done"
    assert grade(refused) == "failed"
    bold.referee_final = False
    assert grade(bold) == "wrong"
    wider.referee_final = None
    assert grade(wider) == "not measured"


def test_a_set_of_turns_adds_up():
    turns = score(RECORD)
    turns[0].referee_first = turns[0].referee_final = True
    turns[1].referee_first, turns[1].referee_final = False, True
    total = summarise(turns)
    assert total["turns"] == 5
    assert total["grades"] == {"right first time": 1, "put right": 1, "answered": 1, "nothing done": 1, "failed": 1}
    assert total["first_s_median"] == 0.5
    assert total["second_looks"] == {"fixed": 1}
    assert total["calls_per_turn"] == {"fast": 1.0, "judge": 0.2, "rethink": 0.4}
    # The judge saw one turn, and agreed with the referee about it.
    assert total["judge"] == {"seen": 1, "agreed": 1, "missed": 0, "false_alarms": 0}


def test_the_judge_is_marked_against_the_referee():
    turn = Turn(words="x", judged=True)
    turn.referee_first = False
    assert summarise([turn])["judge"] == {"seen": 1, "agreed": 0, "missed": 1, "false_alarms": 0}
    turn.judged, turn.referee_first = False, True
    assert summarise([turn])["judge"] == {"seen": 1, "agreed": 0, "missed": 0, "false_alarms": 1}


def test_a_scenario_is_a_subject_and_a_kind_for_each_later_request():
    import random

    from pablo.measure import KINDS, LATER_KINDS, SUBJECTS, plan

    subject, kinds = plan(random.Random(7), 6)
    assert subject in SUBJECTS and len(kinds) == 5 and len(set(kinds)) == 5
    # The first request after the design has nothing earlier to follow on from or take back.
    assert kinds[0] in KINDS and all(kind in KINDS + LATER_KINDS for kind in kinds)
    assert plan(random.Random(7), 6) == (subject, kinds)


def test_a_request_counts_as_dealt_with_only_once_what_it_set_off_has_ended(monkeypatch):
    import pablo.measure as measure

    now = 1100.0
    monkeypatch.setattr(measure.time, "time", lambda: now)
    heard = ev(1.0, "heard", how="typed", text="go")
    handled = ev(2.0, "handled", words="go", why="acted")
    assert not measure._settled([heard], "go")
    assert measure._settled([heard, handled], "go")
    # Still building, still being judged, or a second look still under way.
    assert not measure._settled([heard, handled, ev(2.0, "sent", t="activity", status="building")], "go")
    assert not measure._settled([heard, handled, ev(2.1, "ask", brain="judge")], "go")
    assert measure._settled([heard, handled, ev(2.1, "ask", brain="judge"), ev(2.5, "judged", ok=True)], "go")
    assert not measure._settled([heard, handled, ev(2.1, "trouble", why="x")], "go")
    assert measure._settled([heard, handled, ev(2.1, "trouble", why="x"), ev(5.0, "looked", outcome="fixed")], "go")
    # And not while things are still happening.
    now = 1003.0
    assert not measure._settled([heard, handled], "go")


def test_the_design_as_it_stands_is_read_from_the_record():
    from pablo.measure import _latest_code

    events = [
        ev(0, "file", hash="aa", code="<a/>"),
        ev(1, "sent", t="state", id="s1", file="aa"),
        ev(2, "file", hash="bb", code="<b/>"),
        ev(3, "sent", t="state", id="s2", file="bb"),
        ev(4, "sent", t="effect", id="s2"),
    ]
    assert _latest_code(events) == "<b/>" and _latest_code([]) == ""


def test_a_port_something_is_listening_on_is_told_from_a_free_one():
    import socket

    from pablo.measure import in_use

    with socket.socket() as listening:
        listening.bind(("127.0.0.1", 0))
        listening.listen()
        port = listening.getsockname()[1]
        assert in_use(port)
    assert not in_use(port)


def test_a_record_is_scored_knowing_which_lines_each_state_changed():
    """So that a turn is marked on the element the edit was made to, not on what it pushed aside."""
    changes = [
        {"what": "changed", "key": "0", "tag": "div", "line": 1, "text": "", "box": {"height": [40, 42]}},
        {"what": "changed", "key": "0/0", "tag": "span", "line": 2, "text": "", "box": {"width": [8, 10]}},
    ]
    record = [
        ev(0, "file", hash="aa", code="<div>\n<span class='a'/>\n</div>\n"),
        ev(0, "sent", t="state", id="s1", kind="start", parent=None, file="aa"),
        ev(1, "heard", how="typed", text="make the dot bigger"),
        ev(2, "file", hash="bb", code="<div>\n<span class='b'/>\n</div>\n"),
        ev(2, "sent", t="state", id="s2", kind="edit", parent="s1", label="Bigger dot", cause="make the dot bigger", file="bb"),
        seen(3, "s2", "s1", changes),
    ]
    assert score(record)[0].states[0].measured == "<span> on line 2: width 8 → 10; 1 other element moved or resized."


async def test_a_run_can_be_marked_again_from_its_saved_records(tmp_path, monkeypatch):
    """When what Pablo reports gets better, old runs are worth reading again: no new sessions, only the referee."""
    import json

    import pablo.measure as measure

    traces = tmp_path / "pair-0" / "traces"
    traces.mkdir(parents=True)
    (traces / "20260101-000000-pablo-aaaa.jsonl").write_text("\n".join(json.dumps({"n": i, **e}) for i, e in enumerate(RECORD)) + "\n")
    (traces / "20260101-000001-pablo-bbbb.jsonl").write_text(json.dumps({"n": 0, **ev(0, "hello", states=0)}) + "\n")
    old = {"seed": 7, "pairs": {"quick + strong": {"summary": {}, "turns": [{"kind": f"kind {n}"} for n in range(5)]}}}
    (tmp_path / "results.json").write_text(json.dumps(old))

    async def passes(model, before, turn, states):
        return (True, "") if any(state.measured for state in states) else (None, "")

    monkeypatch.setattr(measure, "referee", passes)
    results = await measure.remark(tmp_path, "any-referee")
    again = results["quick + strong"]
    assert again["summary"]["turns"] == 5 and again["summary"]["grades"]["right first time"] == 2
    assert [turn["kind"] for turn in again["turns"]] == [f"kind {n}" for n in range(5)]
    assert json.loads((tmp_path / "results-remarked.json").read_text())["pairs"].keys() == {"quick + strong"}


def test_a_turn_whose_only_state_came_from_the_second_look_was_put_right_not_right_first_time():
    from pablo.measure import Made

    turn = Turn(words="add a label", states=[Made("s5", "Label added", second=True, changed=False, measured="x")])
    turn.referee_first, turn.referee_final = None, True
    assert grade(turn) == "put right"
