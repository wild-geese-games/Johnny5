# johnny5-voice

Local text-to-speech for Johnny 5. It runs [Kokoro-82M](https://github.com/hexgrad/kokoro)
and returns, for each request, the audio plus everything needed for lip-sync:

- `phonemes`: every speech sound with its start and end time, read from Kokoro's own predicted durations
- `visemes`: those sounds grouped into 15 mouth shapes (`sil`, `PP`, `FF`, `TH`, `DD`, `kk`, `CH`, `SS`, `nn`, `RR`, `aa`, `E`, `I`, `O`, `U`)
- `tracks`: ARKit face channels (`jawOpen`, `mouthFunnel`, `mouthPucker`, ...) sampled at 50 fps, with coarticulation so the mouth flows between sounds
- `words`: word timings from Kokoro

```
POST http://127.0.0.1:5577/synthesize
{"text": "Hello there!", "voice": "am_michael", "speed": 1.0}
```

Run `johnny5-voice --backend dummy` to develop without downloading the model: it
hums instead of talking but returns realistic timings and tracks.

Tests: `pip install -e ".[dev]" && pytest`.
