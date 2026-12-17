from talkman.transcript import MAX_NEW_WORDS, Transcript


def test_only_words_after_handled_are_new():
    t = Transcript()
    t.on_interim("should it say send")
    assert t.mark_handled() == "should it say send"
    t.on_interim("should it say send submit")
    assert t.new_text() == "submit"
    assert t.new_word_count() == 1


def test_interim_that_only_changes_punctuation_has_no_new_words():
    t = Transcript()
    t.on_interim("should it say send")
    t.mark_handled()
    t.on_interim("Should it say send?")
    assert not t.has_new()


def test_corrected_word_makes_the_segment_new_again():
    t = Transcript()
    t.on_interim("should it say sand")
    t.mark_handled()
    t.on_interim("should it say send")
    assert t.new_text() == "should it say send"
    assert t.take_revision() == "should it say sand"


def test_final_replacing_handled_interim_does_not_resurface_words():
    t = Transcript()
    t.on_interim("should it say send submit")
    t.mark_handled()
    t.on_final("Should it say send, submit?")
    assert not t.has_new()
    t.on_interim("create")
    assert t.new_text() == "create"


def test_final_longer_than_the_handled_interim_surfaces_only_the_extra_words():
    t = Transcript()
    t.on_interim("make it blue")
    t.mark_handled()
    t.on_final("Make it blue and round.")
    assert t.new_text() == "and round."
    assert t.sentence_text() == "Make it blue and round."


def test_final_after_partly_handled_interim_keeps_the_rest_new():
    t = Transcript()
    t.on_interim("make it blue")
    t.mark_handled()
    t.on_interim("make it blue and bigger")
    t.on_final("Make it blue and bigger.")
    assert t.new_text() == "and bigger."


def test_mark_handled_upto_leaves_later_words_new():
    t = Transcript()
    t.on_interim("make it blue")
    upto = t.word_count()
    t.on_interim("make it blue and round")
    assert t.mark_handled(upto) == "make it blue"
    assert t.new_text() == "and round"


def test_typed_text_is_new_and_whole():
    t = Transcript()
    t.on_final("okay")
    t.mark_handled()
    t.add_typed("make the button red")
    assert t.new_text() == "make the button red"
    assert not t.has_interim()


def test_handled_text_is_capped_from_the_end():
    t = Transcript()
    t.on_final(" ".join(f"word{i}" for i in range(200)))
    t.mark_handled()
    text = t.handled_text(max_chars=50)
    assert len(text) <= 50
    assert text.endswith("word199")
    assert text.startswith("word")


def test_long_unhandled_musing_is_capped():
    t = Transcript()
    t.on_final(" ".join(["hmm"] * (MAX_NEW_WORDS + 40)))
    assert t.new_word_count() == MAX_NEW_WORDS


def test_sentence_includes_the_handled_start_of_the_same_segment():
    t = Transcript()
    t.on_final("Make the button blue.")
    t.mark_handled()
    t.on_interim("and give the card a soft")
    assert t.sentence_text() == ""  # the new words start their own segment
    t.mark_handled()
    t.on_interim("and give the card a soft shadow")
    assert t.new_text() == "shadow"
    assert t.sentence_text() == "and give the card a soft shadow"
    t.on_final("And give the card a soft shadow.")
    assert t.new_text() == "shadow."
    assert t.sentence_text() == "And give the card a soft shadow."


def test_sentence_is_empty_without_new_words():
    t = Transcript()
    t.on_final("okay")
    t.mark_handled()
    assert t.sentence_text() == ""


# -- speech-to-text changing words that were already acted on ------------------------


def test_final_that_corrects_acted_words_reports_the_mishearing():
    t = Transcript()
    t.on_interim("And send")
    t.mark_handled()
    assert t.take_revision() is None
    t.on_final("And center everything.")
    assert t.take_revision() == "And send"
    assert t.take_revision() is None  # reported once
    assert t.new_text() == "And center everything."  # the whole sentence is new again
    assert t.sentence_text() == ""


def test_later_interim_that_corrects_acted_words_reports_it_too():
    t = Transcript()
    t.on_final("Okay.")
    t.mark_handled()
    t.on_interim("And send")
    t.mark_handled()
    t.on_interim("And center every")
    assert t.take_revision() == "And send"
    assert t.new_text() == "And center every"
    assert t.handled_text() == "Okay."


def test_punctuation_case_and_more_words_are_not_a_revision():
    t = Transcript()
    t.on_interim("make it blue")
    t.mark_handled()
    t.on_interim("Make it blue, and round")
    assert t.take_revision() is None
    assert t.new_text() == "and round"
    t.on_final("Make it blue and round.")
    assert t.take_revision() is None
    assert t.new_text() == "and round."


def test_words_acted_on_only_as_finals_are_never_a_revision():
    t = Transcript()
    t.on_final("Make it blue.")
    t.mark_handled()
    t.on_interim("now green")
    t.on_final("Now green.")
    assert t.take_revision() is None


# -- when words were heard ----------------------------------------------------------------


def test_new_since_is_when_the_first_new_word_was_heard():
    t = Transcript()
    assert t.new_since() is None
    t.on_interim("make", 10.0)
    t.on_interim("make this", 10.3)
    t.on_interim("Make this blue", 10.6)  # respelled, but heard when it was first heard
    assert t.new_since() == 10.0
    t.mark_handled(2)
    assert t.new_since() == 10.6
    t.on_final("Make this blue.", 11.0)
    assert t.new_since() == 10.6
    t.mark_handled()
    assert t.new_since() is None


def test_new_since_is_none_for_typed_words():
    t = Transcript()
    t.add_typed("make this blue")
    assert t.has_new() and t.new_since() is None
    t.mark_handled()
    t.on_interim("and round", 20.0)
    assert t.new_since() == 20.0


def test_new_heard_is_when_the_new_spoken_words_began_and_ended():
    t = Transcript()
    assert t.new_heard() is None
    t.add_typed("make it blue")
    assert t.new_heard() is None  # typed words have no moment they were said
    t.on_interim("and", 10.0)
    t.on_interim("and round", 10.6)
    assert t.new_heard() == (10.0, 10.6)
    t.on_final("and round.", 11.4)  # the same words, settled: they keep when they were first heard
    assert t.new_heard() == (10.0, 10.6)
    t.mark_handled()
    assert t.new_heard() is None
