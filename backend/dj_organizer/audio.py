"""Audio analysis: tempo, key and an energy estimate from the sound itself.

Files are decoded with libsndfile; ffmpeg, if it is installed, covers what that cannot open (m4a).
"""

import subprocess
import warnings

import librosa
import numpy as np
import soundfile

from . import ffmpeg as ffmpeg_tool

SR = 22050
HOP = 128  # about 5.8 ms: fine enough to tell 124 from 125 BPM
BPM_MIN, BPM_MAX = 70.0, 180.0  # detected tempos are doubled or halved into this range

# Krumhansl-Kessler key profiles, starting at the tonic.
MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
# Camelot key for each tonic, from C up.
CAMELOT_MAJOR = ["8B", "3B", "10B", "5B", "12B", "7B", "2B", "9B", "4B", "11B", "6B", "1B"]
CAMELOT_MINOR = ["5A", "12A", "7A", "2A", "9A", "4A", "11A", "6A", "1A", "8A", "3A", "10A"]

FAST_GENRES = (
    "drum", "dnb", "jungle", "dubstep", "hardcore", "footwork", "juke", "breakbeat", "trap",
)  # fmt: skip


def is_fast_genre(genre: str | None) -> bool:
    return any(name in (genre or "").lower() for name in FAST_GENRES)


def load(path: str) -> np.ndarray:
    """The file as mono samples at SR."""
    try:
        samples, rate = soundfile.read(path, dtype="float32", always_2d=True)
    except soundfile.LibsndfileError as error:
        return _load_with_ffmpeg(path, error)
    mono = samples.mean(axis=1)
    return mono if rate == SR else librosa.resample(mono, orig_sr=rate, target_sr=SR)


class NeedsFfmpeg(RuntimeError):
    pass


def _load_with_ffmpeg(path: str, reason: Exception) -> np.ndarray:
    ffmpeg = ffmpeg_tool.find()
    if not ffmpeg:
        raise NeedsFfmpeg("this format needs ffmpeg, which is not installed") from reason
    command = [ffmpeg, "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"]
    output = subprocess.run(command, capture_output=True, check=True).stdout
    return np.frombuffer(output, np.float32).copy()


def middle(y: np.ndarray, seconds: int = 150) -> np.ndarray:
    """The middle of the track: intros and outros often have no drums."""
    size = SR * seconds
    start = max(0, (len(y) - size) // 2)
    return y[start : start + size]


def _coarse_tempo(onsets: np.ndarray) -> float | None:
    tempo = float(
        np.atleast_1d(
            librosa.feature.tempo(onset_envelope=onsets, sr=SR, hop_length=HOP, start_bpm=124)
        )[0]
    )
    if tempo <= 0:
        return None
    while tempo < BPM_MIN:
        tempo *= 2
    while tempo >= BPM_MAX:
        tempo /= 2
    return tempo


def detect_bpm(y: np.ndarray, fast_genre: bool = False) -> float | None:
    y = middle(y)
    onsets = librosa.onset.onset_strength(y=y, sr=SR, hop_length=HOP, aggregate=np.median)
    if not onsets.any() or (coarse := _coarse_tempo(onsets)) is None:
        return None

    # Triplet hi-hats can pull house and techno to 4/3 or 3/2 of the real tempo (165 for 124).
    # If the kick drum points to that slower value, trust the kick. This does not apply to genres
    # that really are that fast.
    if not fast_genre and coarse >= 145:
        spectrum = np.abs(librosa.stft(y, hop_length=HOP))
        low = spectrum[librosa.fft_frequencies(sr=SR) < 150]
        kick = _coarse_tempo(
            librosa.onset.onset_strength(
                S=librosa.amplitude_to_db(low, ref=np.max), sr=SR, hop_length=HOP
            )
        )
        if kick and (1.28 < coarse / kick < 1.38 or 1.45 < coarse / kick < 1.55):
            coarse = kick

    # Refine: which tempo near the coarse one repeats best over the next 16 beats?
    onsets = onsets - onsets.mean()
    spectrum = np.fft.rfft(onsets, 2 * len(onsets))
    autocorrelation = np.fft.irfft(spectrum * np.conj(spectrum))[: len(onsets)]
    positions = np.arange(len(autocorrelation))

    def score(bpm: float) -> float:
        lags = 60.0 * SR / HOP / bpm * np.arange(1, 17)
        lags = lags[lags < len(autocorrelation) - 1]
        return float(np.interp(lags, positions, autocorrelation).sum())

    tempo = max(np.arange(coarse * 0.96, coarse * 1.04, 0.02), key=score)
    # Music made in a DAW is almost always at a whole BPM.
    whole = round(tempo)
    return float(whole) if abs(tempo - whole) < 0.2 else round(float(tempo), 1)


def detect_key(y: np.ndarray) -> str | None:
    """Camelot key whose profile best matches the notes heard in the harmonic part."""
    rate = 11025  # enough for the notes, and twice as fast
    y = librosa.resample(y, orig_sr=SR, target_sr=rate)
    harmonic = librosa.effects.harmonic(y, margin=2)
    chroma = librosa.feature.chroma_cqt(
        y=harmonic, sr=rate, hop_length=2048, n_chroma=12, bins_per_octave=36
    ).sum(axis=1)
    if not chroma.any():
        return None
    scores = [
        (float(np.corrcoef(chroma, np.roll(profile, tonic))[0, 1]), keys[tonic])
        for tonic in range(12)
        for profile, keys in ((MAJOR, CAMELOT_MAJOR), (MINOR, CAMELOT_MINOR))
    ]
    return max(scores)[1]


# What counts as none and as full for each ingredient of the energy estimate, and its weight.
# The ranges come from the spread of these values in a real library of house, techno and hip hop.
# There is no ground truth behind them: it is a rule of thumb, not a measurement.
ENERGY_SCALE = {
    "loudness": (-16.0, -6.0, 0.40),  # dB, of the louder quarter of the track
    "brightness": (1200.0, 3300.0, 0.30),  # Hz, spectral centroid
    "attack": (1.0, 2.4, 0.15),  # mean onset strength
    "tempo": (80.0, 150.0, 0.15),  # BPM
}


def energy_score(loudness: float, brightness: float, attack: float, tempo: float) -> int:
    values = {"loudness": loudness, "brightness": brightness, "attack": attack, "tempo": tempo}
    total = 0.0
    for name, (low, high, weight) in ENERGY_SCALE.items():
        total += weight * min(1.0, max(0.0, (values[name] - low) / (high - low)))
    return 1 + round(9 * total)


def estimate_energy(y: np.ndarray, bpm: float | None) -> int:
    """1 (calm) to 10 (peak time). An estimate to start from: the user's own value wins."""
    y = middle(y)
    rms = librosa.feature.rms(y=y, frame_length=4096, hop_length=2048)[0]
    spectrum = np.abs(librosa.stft(y, n_fft=2048, hop_length=512))
    mel = librosa.feature.melspectrogram(S=spectrum**2, sr=SR)
    onsets = librosa.onset.onset_strength(S=librosa.power_to_db(mel, ref=np.max), sr=SR)
    return energy_score(
        loudness=float(20 * np.log10(np.percentile(rms, 75) + 1e-9)),
        brightness=float(np.median(librosa.feature.spectral_centroid(S=spectrum, sr=SR))),
        attack=float(onsets.mean()),
        tempo=bpm or 115.0,
    )


def analyze(path: str, genre: str | None = None, known_bpm: float | None = None) -> dict:
    """Runs in a worker process, so problems come back as {"error": ...} instead of raising."""
    warnings.filterwarnings("ignore")
    try:
        y = load(path)
        if len(y) < SR * 5:
            return {"error": "shorter than 5 seconds", "code": "too_short"}
        bpm = detect_bpm(y, fast_genre=is_fast_genre(genre))
        return {"bpm": bpm, "key": detect_key(y), "energy": estimate_energy(y, known_bpm or bpm)}
    except NeedsFfmpeg as error:
        return {"error": str(error), "code": "needs_ffmpeg"}
    except Exception as error:
        return {"error": str(error) or type(error).__name__, "code": "decode"}
