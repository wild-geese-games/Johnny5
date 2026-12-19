"""Speech backends.

``KokoroBackend`` is the real one. ``DummyBackend`` needs no model or
downloads: it makes a soft hum with plausible phoneme timings, so the rest of
Johnny 5 (MCP server, window, lip-sync) can be developed and tested anywhere.
"""

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from typing import Optional, Protocol

import numpy as np

from .timing import FRAME_SECONDS, TimedPhoneme, phoneme_timings

SAMPLE_RATE = 24000
ENGLISH_VOICES = {
    # American English (lang code "a")
    "af_heart", "af_alloy", "af_aoede", "af_bella", "af_jessica", "af_kore", "af_nicole",
    "af_nova", "af_river", "af_sarah", "af_sky", "am_adam", "am_echo", "am_eric",
    "am_fenrir", "am_liam", "am_michael", "am_onyx", "am_puck", "am_santa",
    # British English (lang code "b")
    "bf_alice", "bf_emma", "bf_isabella", "bf_lily", "bm_daniel", "bm_fable",
    "bm_george", "bm_lewis",
}
DEFAULT_VOICE = "am_michael"


@dataclass
class Word:
    text: str
    start: Optional[float]
    end: Optional[float]

    def as_dict(self) -> dict:
        return {"text": self.text, "start": self.start, "end": self.end}


@dataclass
class Synthesis:
    audio: np.ndarray  # float32 mono, -1..1
    sample_rate: int
    phonemes: list[TimedPhoneme] = field(default_factory=list)
    words: list[Word] = field(default_factory=list)
    phoneme_text: str = ""

    @property
    def duration(self) -> float:
        return len(self.audio) / self.sample_rate


class Backend(Protocol):
    name: str

    def voices(self) -> list[str]: ...

    def synthesize(self, text: str, voice: str, speed: float) -> Synthesis: ...


class KokoroBackend:
    """Kokoro-82M via the ``kokoro`` package (Apache-2.0).

    The model (~330 MB) and voice files download from Hugging Face on first
    use and are cached by ``huggingface_hub``.
    """

    name = "kokoro"
    repo_id = "hexgrad/Kokoro-82M"

    def __init__(self, device: Optional[str] = None):
        from kokoro import KModel, KPipeline  # imported lazily: heavy

        self._KPipeline = KPipeline
        self.model = KModel(repo_id=self.repo_id).to(device or "cpu").eval()
        self.vocab = set(self.model.vocab)
        self._pipelines: dict[str, object] = {}

    def voices(self) -> list[str]:
        return sorted(ENGLISH_VOICES)

    def _pipeline(self, lang: str):
        if lang not in self._pipelines:
            self._pipelines[lang] = self._KPipeline(lang_code=lang, repo_id=self.repo_id, model=self.model)
        return self._pipelines[lang]

    def synthesize(self, text: str, voice: str, speed: float) -> Synthesis:
        lang = voice[0]
        if lang not in ("a", "b"):
            raise ValueError("Johnny 5 supports English voices only (a* or b*).")
        pipeline = self._pipeline(lang)
        chunks: list[np.ndarray] = []
        phonemes: list[TimedPhoneme] = []
        words: list[Word] = []
        ps_all: list[str] = []
        offset = 0.0
        for result in pipeline(text, voice=voice, speed=speed):
            if result.audio is None:
                continue
            audio = result.audio.detach().cpu().numpy().astype(np.float32)
            if result.pred_dur is not None:
                durs = result.pred_dur.detach().cpu().tolist()
                phonemes += phoneme_timings(result.phonemes, durs, self.vocab, offset=offset)
            for tk in result.tokens or []:
                s = getattr(tk, "start_ts", None)
                e = getattr(tk, "end_ts", None)
                words.append(Word(tk.text, None if s is None else round(offset + s, 3),
                                  None if e is None else round(offset + e, 3)))
            ps_all.append(result.phonemes)
            chunks.append(audio)
            offset += len(audio) / SAMPLE_RATE
        audio = np.concatenate(chunks) if chunks else np.zeros(0, np.float32)
        return Synthesis(audio, SAMPLE_RATE, phonemes, words, " ".join(ps_all))


# Very rough spelling-to-sound rules, only good enough to animate a mouth.
_DIGRAPHS = [("th", "ð"), ("sh", "ʃ"), ("ch", "ʧ"), ("ng", "ŋ"), ("ph", "f"), ("ck", "k"),
             ("oo", "u"), ("ee", "i"), ("ea", "i"), ("ai", "A"), ("ay", "A"), ("ow", "W"),
             ("ou", "W"), ("oy", "Y"), ("oi", "Y"), ("igh", "I"), ("wh", "w"), ("qu", "kw")]
_LETTERS = {"a": "æ", "e": "ɛ", "i": "ɪ", "o": "ɑ", "u": "ʌ", "y": "i", "c": "k", "q": "k",
            "x": "ks", "j": "ʤ", "r": "ɹ", "g": "ɡ"}
_VOWELS = set("æɛɪɑʌiuAIWYOəʊɔ")


def rough_phonemes(text: str) -> str:
    out: list[str] = []
    s = text.lower()
    i = 0
    while i < len(s):
        for g, p in sorted(_DIGRAPHS, key=lambda x: -len(x[0])):
            if s.startswith(g, i):
                out.append(p)
                i += len(g)
                break
        else:
            c = s[i]
            if c.isalpha():
                out.append(_LETTERS.get(c, c))
            elif c.isspace():
                if out and out[-1] != " ":
                    out.append(" ")
            elif c in ".,!?;:—…":
                out.append(c)
            i += 1
    return "".join(out).strip()


class DummyBackend:
    """No model: a gentle hum timed like speech. For development and tests."""

    name = "dummy"

    def voices(self) -> list[str]:
        return ["dummy"]

    def synthesize(self, text: str, voice: str, speed: float) -> Synthesis:
        ps = rough_phonemes(text)
        durs = [4]  # <bos>
        for c in ps:
            if c in _VOWELS:
                d = 5
            elif c == " ":
                d = 1
            elif c in ".!?":
                d = 14
            elif c in ",;:—…":
                d = 8
            else:
                d = 3
            durs.append(max(1, round(d / max(speed, 0.25))))
        durs.append(6)  # <eos>
        phonemes = phoneme_timings(ps, durs)
        n = int(sum(durs) * FRAME_SECONDS * SAMPLE_RATE)
        audio = np.zeros(n, np.float32)
        t = np.arange(n) / SAMPLE_RATE
        for ph in phonemes:
            if ph.phoneme in _VOWELS or ph.phoneme.isalpha():
                a, b = int(ph.start * SAMPLE_RATE), int(ph.end * SAMPLE_RATE)
                env = np.sin(np.linspace(0, math.pi, max(1, b - a))) ** 2
                amp = 0.12 if ph.phoneme in _VOWELS else 0.04
                audio[a:b] += amp * env * np.sin(2 * math.pi * 140 * t[a:b]).astype(np.float32)
        words = []
        for m in re.finditer(r"\S+", text):
            words.append(Word(m.group(), None, None))
        return Synthesis(audio, SAMPLE_RATE, phonemes, words, ps)


def make_backend(name: str) -> Backend:
    if name == "kokoro":
        return KokoroBackend()
    if name == "dummy":
        return DummyBackend()
    raise ValueError(f"Unknown backend {name!r}")
