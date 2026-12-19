"""Phonemes -> visemes -> ARKit blendshape tracks.

Kokoro uses the misaki phoneme set: IPA plus single-letter diphthongs
(A=eɪ, I=aɪ, W=aʊ, Y=ɔɪ, O=oʊ, Q=əʊ) and T for the American flap.
See https://github.com/hexgrad/misaki/blob/main/EN_PHONES.md

We group phonemes into 15 visemes (the common Oculus/Meta set) and give each
viseme a mouth pose made of ARKit blendshape weights. ARKit names are what a
Humanoit rigged GLB carries as morph targets (51 of the 52; it has no
``mouthClose``, and ``tongueOut`` may be absent), so the same track drives a
placeholder face or an exported character.

Blending uses a simple dominance model (after Cohen & Massaro): every viseme
pulls the mouth towards its pose with a strength that decays outside its own
time span, and each frame is the dominance-weighted average. Bilabials get a
high, narrow dominance so the lips still close between vowels.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Iterable, Sequence

import numpy as np

from .timing import TimedPhoneme

VISEMES = ("sil", "PP", "FF", "TH", "DD", "kk", "CH", "SS", "nn", "RR", "aa", "E", "I", "O", "U")

# Single phoneme -> viseme. Diphthongs are listed in DIPHTHONGS instead.
PHONEME_VISEME: dict[str, str] = {
    # bilabials
    "p": "PP", "b": "PP", "m": "PP",
    # labiodentals
    "f": "FF", "v": "FF",
    # dentals
    "θ": "TH", "ð": "TH",
    # alveolar stops and flaps
    "t": "DD", "d": "DD", "T": "DD", "ɾ": "DD", "ʔ": "DD",
    # velars
    "k": "kk", "g": "kk", "ɡ": "kk", "ŋ": "kk", "x": "kk",
    # postalveolars and affricates
    "ʃ": "CH", "ʒ": "CH", "ʧ": "CH", "ʤ": "CH", "ç": "CH",
    # sibilants
    "s": "SS", "z": "SS",
    # nasals and laterals
    "n": "nn", "l": "nn",
    # approximants
    "ɹ": "RR", "r": "RR", "w": "U", "j": "I",
    # open vowels
    "ɑ": "aa", "æ": "aa", "a": "aa", "ɐ": "aa", "ʌ": "aa", "ɒ": "O",
    # mid vowels
    "ɛ": "E", "ɜ": "E", "ə": "E", "ᵊ": "E", "e": "E",
    # close front vowels
    "i": "I", "ɪ": "I", "ᵻ": "I", "y": "I",
    # back rounded vowels
    "ɔ": "O", "o": "O", "u": "U", "ʊ": "U",
}

DIPHTHONGS: dict[str, tuple[str, str]] = {
    "A": ("E", "I"),   # eɪ  day
    "I": ("aa", "I"),  # aɪ  my
    "W": ("aa", "U"),  # aʊ  now
    "Y": ("O", "I"),   # ɔɪ  boy
    "O": ("O", "U"),   # oʊ  go (US)
    "Q": ("E", "U"),   # əʊ  go (UK)
}

STRESS = {"ˈ", "ˌ"}
LENGTH = {"ː"}
SPACE = {" "}
# Anything else (punctuation, quotes) is treated as a pause.

# ARKit weights per viseme. Kept modest: they are multiplied by the
# articulation setting and then mixed with emotions in the shell.
VISEME_POSES: dict[str, dict[str, float]] = {
    "sil": {},
    "PP": {"mouthPressLeft": 0.45, "mouthPressRight": 0.45, "mouthRollLower": 0.35,
           "mouthRollUpper": 0.25, "mouthClose": 0.3},
    "FF": {"mouthRollLower": 0.6, "mouthUpperUpLeft": 0.25, "mouthUpperUpRight": 0.25, "jawOpen": 0.08},
    "TH": {"jawOpen": 0.14, "tongueOut": 0.12, "mouthStretchLeft": 0.1, "mouthStretchRight": 0.1},
    "DD": {"jawOpen": 0.18, "mouthStretchLeft": 0.15, "mouthStretchRight": 0.15},
    "kk": {"jawOpen": 0.22, "mouthStretchLeft": 0.1, "mouthStretchRight": 0.1},
    "CH": {"mouthFunnel": 0.5, "mouthPucker": 0.2, "jawOpen": 0.12,
           "mouthUpperUpLeft": 0.15, "mouthUpperUpRight": 0.15},
    "SS": {"jawOpen": 0.07, "mouthStretchLeft": 0.35, "mouthStretchRight": 0.35,
           "mouthSmileLeft": 0.1, "mouthSmileRight": 0.1},
    "nn": {"jawOpen": 0.15, "mouthStretchLeft": 0.1, "mouthStretchRight": 0.1},
    "RR": {"mouthPucker": 0.35, "mouthFunnel": 0.25, "jawOpen": 0.12},
    "aa": {"jawOpen": 0.45, "mouthLowerDownLeft": 0.2, "mouthLowerDownRight": 0.2,
           "mouthUpperUpLeft": 0.1, "mouthUpperUpRight": 0.1},
    "E": {"jawOpen": 0.28, "mouthStretchLeft": 0.3, "mouthStretchRight": 0.3,
          "mouthLowerDownLeft": 0.15, "mouthLowerDownRight": 0.15},
    "I": {"jawOpen": 0.18, "mouthStretchLeft": 0.4, "mouthStretchRight": 0.4,
          "mouthSmileLeft": 0.2, "mouthSmileRight": 0.2},
    "O": {"jawOpen": 0.32, "mouthFunnel": 0.5, "mouthPucker": 0.2},
    "U": {"jawOpen": 0.12, "mouthPucker": 0.7, "mouthFunnel": 0.35},
}

# How strongly each viseme holds its shape against its neighbours.
DOMINANCE: dict[str, float] = {
    "sil": 0.35, "PP": 1.6, "FF": 1.2, "TH": 0.8, "DD": 0.45, "kk": 0.4, "CH": 0.9,
    "SS": 0.7, "nn": 0.4, "RR": 0.7, "aa": 0.9, "E": 0.8, "I": 0.8, "O": 1.0, "U": 1.0,
}
SPACE_DOMINANCE = 0.12


@dataclass(frozen=True)
class VisemeSpan:
    viseme: str
    start: float
    end: float
    dominance: float

    def as_dict(self) -> dict:
        return {"viseme": self.viseme, "start": self.start, "end": self.end}


def phonemes_to_visemes(phonemes: Sequence[TimedPhoneme]) -> list[VisemeSpan]:
    """Map timed phonemes to viseme spans.

    Stress marks lend their time to the next sound, length marks to the
    previous one, diphthongs split in two, and ``h`` borrows the shape of the
    following vowel (its mouth shape is set by what comes next).
    """
    spans: list[VisemeSpan] = []
    carry_start: float | None = None
    pending_h: list[tuple[float, float]] = []
    for ph in phonemes:
        start = carry_start if carry_start is not None else ph.start
        carry_start = None
        c = ph.phoneme
        if c in STRESS:
            carry_start = start
            continue
        if c in LENGTH:
            if spans:
                last = spans[-1]
                spans[-1] = VisemeSpan(last.viseme, last.start, ph.end, last.dominance)
            continue
        if c == "h":
            pending_h.append((start, ph.end))
            continue
        new: list[VisemeSpan] = []
        if c in DIPHTHONGS:
            a, b = DIPHTHONGS[c]
            mid = start + (ph.end - start) * 0.5
            new = [VisemeSpan(a, start, mid, DOMINANCE[a]), VisemeSpan(b, mid, ph.end, DOMINANCE[b])]
        elif c in PHONEME_VISEME:
            v = PHONEME_VISEME[c]
            new = [VisemeSpan(v, start, ph.end, DOMINANCE[v])]
        elif c in SPACE:
            new = [VisemeSpan("sil", start, ph.end, SPACE_DOMINANCE)]
        else:
            new = [VisemeSpan("sil", start, ph.end, DOMINANCE["sil"])]
        if pending_h:
            target = new[0].viseme
            for hs, he in pending_h:
                spans.append(VisemeSpan(target, hs, he, 0.3))
            pending_h = []
        spans.extend(new)
    for hs, he in pending_h:
        spans.append(VisemeSpan("sil", hs, he, DOMINANCE["sil"]))
    return [VisemeSpan(s.viseme, round(s.start, 4), round(s.end, 4), s.dominance) for s in spans]


def _channels(poses: Iterable[dict[str, float]]) -> list[str]:
    names: set[str] = set()
    for p in poses:
        names.update(p)
    return sorted(names)


def build_tracks(
    spans: Sequence[VisemeSpan],
    duration: float,
    fps: int = 50,
    articulation: float = 1.0,
    lead: float = 0.03,
    decay: float = 0.055,
    precision: int = 3,
) -> dict:
    """Sample ARKit weights at ``fps`` frames per second.

    ``lead`` moves the mouth slightly ahead of the audio, which reads as more
    natural. ``decay`` (seconds) controls how far each viseme reaches into its
    neighbours. Returns ``{"fps", "frames", "channels": {name: [w, ...]}}``
    with only channels that move.
    """
    frames = max(1, int(math.ceil(duration * fps)) + 1)
    if not spans:
        return {"fps": fps, "frames": frames, "channels": {}}
    names = _channels(VISEME_POSES[s.viseme] for s in spans)
    # Neutral rest at both ends so the mouth settles closed.
    rest = [VisemeSpan("sil", -1.0, spans[0].start, 0.5), VisemeSpan("sil", spans[-1].end, duration + 1.0, 0.5)]
    all_spans = list(spans) + rest
    t = np.arange(frames, dtype=np.float64) / fps + lead
    total = np.zeros(frames)
    acc = {k: np.zeros(frames) for k in names}
    for s in all_spans:
        dist = np.maximum(0.0, np.maximum(s.start - t, t - s.end))
        w = s.dominance * np.exp(-dist / decay)
        total += w
        for k, v in VISEME_POSES[s.viseme].items():
            acc[k] += w * v
    channels = {}
    for k in names:
        vals = np.clip(acc[k] / np.maximum(total, 1e-9) * articulation, 0.0, 1.0)
        vals = np.round(vals, precision)
        if vals.max() > 0:
            channels[k] = vals.tolist()
    return {"fps": fps, "frames": frames, "channels": channels}
