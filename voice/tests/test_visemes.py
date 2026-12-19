from johnny5_voice.timing import TimedPhoneme, phoneme_timings
from johnny5_voice.visemes import (DIPHTHONGS, PHONEME_VISEME, VISEME_POSES, build_tracks,
                                   phonemes_to_visemes)

# Every phoneme misaki emits for US and UK English (EN_PHONES.md).
MISAKI_EN = set("bdfhjklmnpstvwzɡŋɹʃʒðθʤʧəiuɑɔɛɜɪʊʌAIWYᵊæOᵻTaQɒɐ")


def tp(seq):
    t, out = 0.0, []
    for ph, d in seq:
        out.append(TimedPhoneme(ph, t, t + d))
        t += d
    return out


def test_every_misaki_phoneme_has_a_viseme():
    missing = {p for p in MISAKI_EN if p not in PHONEME_VISEME and p not in DIPHTHONGS and p != "h"}
    assert not missing


def test_stress_marks_lend_time_to_next_sound():
    spans = phonemes_to_visemes(tp([("ˈ", 0.05), ("ɑ", 0.1)]))
    assert len(spans) == 1 and spans[0].viseme == "aa" and spans[0].start == 0.0


def test_diphthong_splits_and_h_borrows_next_shape():
    spans = phonemes_to_visemes(tp([("h", 0.05), ("I", 0.2)]))
    assert [s.viseme for s in spans] == ["aa", "aa", "I"]


def test_punctuation_is_a_pause():
    spans = phonemes_to_visemes(tp([("ɑ", 0.1), (".", 0.3)]))
    assert spans[-1].viseme == "sil"


def test_tracks_open_on_vowels_and_close_on_bilabials():
    # "mama" with long sounds, sampled at 50 fps.
    phs = tp([("m", 0.12), ("ɑ", 0.2), ("m", 0.12), ("ɑ", 0.2)])
    spans = phonemes_to_visemes(phs)
    tr = build_tracks(spans, 0.9, fps=50, lead=0.0)  # 0.26 s of trailing silence
    jaw = tr["channels"]["jawOpen"]
    assert tr["frames"] == len(jaw) == 46
    vowel_peak = max(jaw[8:16])
    closure = jaw[int(0.38 * 50)]
    assert vowel_peak > 0.25
    assert closure < 0.25
    assert jaw[0] < 0.1 and jaw[-1] < 0.1
    assert all(0.0 <= v <= 1.0 for ch in tr["channels"].values() for v in ch)


def test_rounded_vowels_pucker():
    tr = build_tracks(phonemes_to_visemes(tp([("u", 0.3)])), 0.3, lead=0.0)
    assert max(tr["channels"]["mouthPucker"]) > 0.5


def test_empty_input():
    tr = build_tracks([], 0.5)
    assert tr["channels"] == {} and tr["frames"] == 26


def test_channels_are_arkit_names():
    arkit = {"jawOpen", "mouthPressLeft", "mouthPressRight", "mouthRollLower", "mouthRollUpper",
             "mouthClose", "mouthUpperUpLeft", "mouthUpperUpRight", "tongueOut", "mouthStretchLeft",
             "mouthStretchRight", "mouthFunnel", "mouthPucker", "mouthSmileLeft", "mouthSmileRight",
             "mouthLowerDownLeft", "mouthLowerDownRight"}
    used = {k for pose in VISEME_POSES.values() for k in pose}
    assert used <= arkit


def test_real_kokoro_shape_end_to_end():
    # Phonemes as misaki prints them for "Hello there!".
    ps = "həlˈO ðˈɛɹ!"
    durs = [3] + [3] * len(ps) + [2]
    spans = phonemes_to_visemes(phoneme_timings(ps, durs))
    assert [s.viseme for s in spans][:4] == ["E", "E", "nn", "O"]
