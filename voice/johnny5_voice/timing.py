"""Turn Kokoro's per-phoneme durations into timed phonemes.

Kokoro predicts one duration per input token (``KModel.Output.pred_dur``),
counted in decoder frames of 600 samples at 24 kHz, i.e. 25 ms. The token
sequence is ``<bos>``, then every phoneme character of the chunk that exists in
the model vocabulary, then ``<eos>``. Characters that are not in the
vocabulary are dropped by Kokoro before inference, so we drop them too.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable, Optional, Sequence

FRAME_SECONDS = 600 / 24000  # 25 ms per predicted duration unit


@dataclass(frozen=True)
class TimedPhoneme:
    phoneme: str
    start: float
    end: float

    @property
    def duration(self) -> float:
        return self.end - self.start


def phoneme_timings(
    phonemes: str,
    pred_dur: Sequence[int],
    vocab: Optional[Iterable[str]] = None,
    offset: float = 0.0,
    frame_seconds: float = FRAME_SECONDS,
) -> list[TimedPhoneme]:
    """Align a phoneme string with Kokoro's predicted durations.

    ``pred_dur[0]`` is the leading ``<bos>`` pause and the final entry is
    ``<eos>``. Returned times are in seconds from the start of the chunk's
    audio plus ``offset``.
    """
    vocab_set = set(vocab) if vocab is not None else None
    chars = [c for c in phonemes if vocab_set is None or c in vocab_set]
    durs = [int(d) for d in pred_dur]
    if len(durs) < 2:
        return []
    body = durs[1:-1]
    n = min(len(chars), len(body))
    t = offset + durs[0] * frame_seconds
    out: list[TimedPhoneme] = []
    for ch, d in zip(chars[:n], body[:n]):
        end = t + d * frame_seconds
        out.append(TimedPhoneme(ch, round(t, 4), round(end, 4)))
        t = end
    return out


def total_seconds(pred_dur: Sequence[int], frame_seconds: float = FRAME_SECONDS) -> float:
    return sum(int(d) for d in pred_dur) * frame_seconds
