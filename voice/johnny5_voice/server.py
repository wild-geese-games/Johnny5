"""HTTP API for johnny5-voice.

POST /synthesize  {"text": "...", "voice": "am_michael", "speed": 1.0}
  -> {"sample_rate", "duration", "audio_wav_base64", "phonemes", "words",
      "visemes", "tracks": {"fps": 50, "frames", "channels": {arkitName: [...]}}}
GET  /health      -> {"status": "ok", "backend", "voices"}

Listens on 127.0.0.1 only. It is a local helper, not a public service.
"""

from __future__ import annotations

import argparse
import base64
import io
import os
import threading
import wave

import numpy as np
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from . import __version__
from .backends import DEFAULT_VOICE, Backend, make_backend
from .visemes import build_tracks, phonemes_to_visemes

MAX_TEXT = 2000


class SynthesizeRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TEXT)
    voice: str | None = None
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    fps: int = Field(default=50, ge=10, le=120)
    articulation: float = Field(default=1.0, ge=0.0, le=2.0)


def wav_bytes(audio: np.ndarray, sample_rate: int) -> bytes:
    pcm = (np.clip(audio, -1.0, 1.0) * 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        w.writeframes(pcm.tobytes())
    return buf.getvalue()


def create_app(backend: Backend) -> FastAPI:
    app = FastAPI(title="johnny5-voice", version=__version__)
    lock = threading.Lock()

    @app.get("/health")
    def health() -> dict:
        return {"status": "ok", "backend": backend.name, "voices": backend.voices(), "version": __version__}

    @app.post("/synthesize")
    def synthesize(req: SynthesizeRequest) -> dict:
        text = req.text.strip()
        if not text:
            raise HTTPException(400, "text is empty")
        voices = backend.voices()
        voice = req.voice or (DEFAULT_VOICE if DEFAULT_VOICE in voices else voices[0])
        if voice not in voices:
            raise HTTPException(400, f"unknown voice {voice!r}")
        with lock:
            try:
                result = backend.synthesize(text, voice, req.speed)
            except ValueError as e:
                raise HTTPException(400, str(e)) from e
        spans = phonemes_to_visemes(result.phonemes)
        tracks = build_tracks(spans, result.duration, fps=req.fps, articulation=req.articulation)
        return {
            "backend": backend.name,
            "voice": voice,
            "sample_rate": result.sample_rate,
            "duration": round(result.duration, 4),
            "audio_wav_base64": base64.b64encode(wav_bytes(result.audio, result.sample_rate)).decode(),
            "phoneme_text": result.phoneme_text,
            "phonemes": [{"phoneme": p.phoneme, "start": p.start, "end": p.end} for p in result.phonemes],
            "words": [w.as_dict() for w in result.words],
            "visemes": [s.as_dict() for s in spans],
            "tracks": tracks,
        }

    return app


def _exit_when_stdin_closes() -> None:
    """The Johnny 5 app keeps our stdin open. When it closes, the app is gone, so stop too."""
    import sys

    def watch() -> None:
        try:
            while sys.stdin.buffer.read(4096):
                pass
        except Exception:
            pass
        os._exit(0)

    threading.Thread(target=watch, name="parent-watch", daemon=True).start()


def main() -> None:
    parser = argparse.ArgumentParser(description="Johnny 5 local voice service")
    parser.add_argument("--backend", default=os.environ.get("JOHNNY5_VOICE_BACKEND", "kokoro"),
                        choices=["kokoro", "dummy"])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=int(os.environ.get("JOHNNY5_VOICE_PORT", "5577")))
    args = parser.parse_args()

    if os.environ.get("JOHNNY5_WATCH_STDIN") == "1":
        _exit_when_stdin_closes()

    import uvicorn

    uvicorn.run(create_app(make_backend(args.backend)), host=args.host, port=args.port)


if __name__ == "__main__":
    main()
