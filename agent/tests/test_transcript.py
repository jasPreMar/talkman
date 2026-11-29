from pablo.transcript import MAX_NEW_WORDS, Transcript


def test_only_words_after_handled_are_new():
    t = Transcript()
    t.on_interim("should it say send")
    assert t.mark_handled() == "should it say send"
    t.on_interim("should it say send submit")
    assert t.new_text() == "submit"
    assert t.new_word_count() == 1


def test_revised_interim_with_same_word_count_has_no_new_words():
    t = Transcript()
    t.on_interim("should it say sand")
    t.mark_handled()
    t.on_interim("should it say send")
    assert not t.has_new()


def test_final_replacing_handled_interim_does_not_resurface_words():
    t = Transcript()
    t.on_interim("should it say send submit")
    t.mark_handled()
    t.on_final("Should it say send, submit, or?")  # one more word than the interim
    assert not t.has_new()
    t.on_interim("create")
    assert t.new_text() == "create"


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
