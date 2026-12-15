import json
from pathlib import Path

import librosa
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
AUDIO = ROOT / "client" / "public" / "media" / "calm-ocean-breeze.mp3"
OUTPUT = ROOT / "client" / "public" / "media" / "breathing-rhythm.json"

y, sample_rate = librosa.load(AUDIO, sr=22050, mono=True)
onset_frames = librosa.onset.onset_detect(y=y, sr=sample_rate, units="frames")
onsets = librosa.frames_to_time(onset_frames, sr=sample_rate)
tempo = float(np.asarray(librosa.beat.beat_track(y=y, sr=sample_rate)[0]).reshape(-1)[0])
payload = {
    "source": "Calm Ocean Breeze Simulation — ALLANZ10D (CC0)",
    "duration": round(float(librosa.get_duration(y=y, sr=sample_rate)), 3),
    "tempo": round(tempo, 2),
    "onsets": [round(float(value), 3) for value in onsets],
}
OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
print(json.dumps({**payload, "onsets": len(payload["onsets"])}, ensure_ascii=False))
