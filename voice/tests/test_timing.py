from johnny5_voice.timing import FRAME_SECONDS, phoneme_timings, total_seconds


def test_alignment_skips_bos_and_eos():
    out = phoneme_timings("ab", [2, 3, 4, 5])
    assert [p.phoneme for p in out] == ["a", "b"]
    assert out[0].start == round(2 * FRAME_SECONDS, 4)
    assert out[0].end == round(5 * FRAME_SECONDS, 4)
    assert out[1].end == round(9 * FRAME_SECONDS, 4)


def test_characters_outside_vocab_are_dropped_like_kokoro():
    out = phoneme_timings("a#b", [1, 2, 2, 1], vocab={"a", "b"})
    assert [p.phoneme for p in out] == ["a", "b"]


def test_offset_and_total():
    out = phoneme_timings("a", [0, 4, 0], offset=1.0)
    assert out[0].start == 1.0 and out[0].end == 1.1
    assert total_seconds([1, 2, 1]) == 4 * FRAME_SECONDS
