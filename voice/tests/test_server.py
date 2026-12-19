import base64
import io
import wave

from fastapi.testclient import TestClient

from johnny5_voice.backends import DummyBackend
from johnny5_voice.server import create_app

client = TestClient(create_app(DummyBackend()))


def test_health():
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["backend"] == "dummy"


def test_synthesize_returns_audio_and_aligned_tracks():
    r = client.post("/synthesize", json={"text": "Hello there, my name is Johnny."})
    assert r.status_code == 200
    body = r.json()
    wav = wave.open(io.BytesIO(base64.b64decode(body["audio_wav_base64"])))
    assert wav.getframerate() == body["sample_rate"] == 24000
    assert abs(wav.getnframes() / 24000 - body["duration"]) < 0.01
    tracks = body["tracks"]
    assert tracks["fps"] == 50
    assert abs(tracks["frames"] - (body["duration"] * 50 + 1)) <= 1
    assert "jawOpen" in tracks["channels"]
    assert body["phonemes"][-1]["end"] <= body["duration"] + 1e-6


def test_rejects_bad_input():
    assert client.post("/synthesize", json={"text": ""}).status_code == 422
    assert client.post("/synthesize", json={"text": "hi", "voice": "jf_alpha"}).status_code == 400
    assert client.post("/synthesize", json={"text": "x" * 3000}).status_code == 422
