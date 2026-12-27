"""Render the Pocket Bot room-pack WAVs with Python 3, NumPy and SciPy.

Run: python pocket-bot/scripts/render-room-chimes.py
"""

import base64
import io
import re
import wave
from fractions import Fraction
from pathlib import Path

import numpy as np
from scipy import signal


ROOT = Path(__file__).resolve().parents[2]
RATE = 48_000
FRAMES = 28_800
TIME = np.arange(FRAMES) / RATE


def read_cue(html, name):
    match = re.search(rf"^  {name}: 'data:audio/wav;base64,([^']+)'", html, re.M)
    if not match:
        raise ValueError(f"Missing embedded v4 cue: {name}")
    with wave.open(io.BytesIO(base64.b64decode(match[1]))) as wav:
        if (wav.getframerate(), wav.getsampwidth(), wav.getnchannels()) != (RATE, 2, 2):
            raise ValueError(f"Unexpected format for v4 cue: {name}")
        return np.frombuffer(wav.readframes(wav.getnframes()), "<i2").reshape(-1, 2) / 32768


def fit(stereo):
    return np.pad(stereo[:FRAMES], ((0, max(0, FRAMES - len(stereo))), (0, 0)))


def transpose(stereo, semitones):
    ratio = Fraction(2 ** (-semitones / 12)).limit_denominator(1000)
    return fit(signal.resample_poly(stereo, ratio.numerator, ratio.denominator, axis=0))


def lowpass(stereo, cutoff):
    kernel = signal.firwin(513, cutoff, fs=RATE, window=("kaiser", 9))
    return signal.fftconvolve(stereo, kernel[:, None], mode="same", axes=0)


def resonance(stereo, hz, width):
    kernel = signal.firwin(2049, [hz - width, hz + width], pass_zero=False, fs=RATE)
    return signal.fftconvolve(stereo, kernel[:, None], mode="same", axes=0)


def voicing(notes, decay):
    mono = np.zeros(FRAMES)
    for midi, gain in notes:
        phase = 2 * np.pi * 440 * 2 ** ((midi - 69) / 12) * TIME
        mono += gain * (np.sin(phase) + 0.16 * np.sin(2 * phase))
    mono *= np.exp(-TIME / decay)
    return mono[:, None]


def swell(seconds):
    return 0.5 - 0.5 * np.cos(np.pi * np.clip(TIME / seconds, 0, 1))


def corridor():
    rng = np.random.default_rng(109)
    ir = np.zeros((int(0.32 * RATE), 2))
    for channel, reflections in enumerate((((29, .21), (63, .13), (113, .07)),
                                           ((39, .21), (79, .13), (137, .07)))):
        for delay, gain in reflections:
            ir[delay * RATE // 1000, channel] = gain
        taps = np.arange(45 * RATE // 1000, len(ir) - 80, 80)
        taps += rng.integers(0, 80, len(taps))
        ir[taps, channel] += rng.choice([-1, 1], len(taps)) * 0.10 * np.exp(-taps / (RATE * .12))
    return lowpass(ir, 1250)


def render(dry, attack_ms, cutoff, ir):
    dry = dry * (swell(attack_ms / 1000) * np.exp(-((TIME / .30) ** 4)))[:, None]
    room = signal.fftconvolve(dry[:, ::-1], ir, axes=0)[:FRAMES]
    audio = lowpass(dry + room, cutoff)
    audio *= (swell(.008) * swell(.105)[::-1])[:, None]
    audio *= 10 ** (-10.35 / 20) / np.max(np.abs(audio))
    return np.rint(audio * 32768).astype("<i2")


def main():
    html = (ROOT / "pocket-bot/ui/index.html").read_text(encoding="utf-8")
    wake = read_cue(html, "wake")
    bridge = transpose(wake, 1)
    bridge -= .75 * resonance(bridge, 440, 28) + .75 * resonance(bridge, 555, 30)
    flagship = 0.50 * bridge + voicing([(51, .095), (54, .055), (58, .050), (39, .028)], .17)
    walt = transpose(flagship, -2)
    arnold = transpose(flagship, 2)
    alan = (0.46 * lowpass(bridge, 850) + voicing([(61, .115), (49, .041), (56, .032)], .19)
            + .25 * resonance(fit(read_cue(html, "absorb")), 280, 65))
    carlos = 0.33 * bridge + voicing([(51, .082), (55, .055), (58, .047), (62, .051)], .16)
    chimes = {
        "lucas": (flagship, 42, 1750),
        "walt": (walt + .35 * resonance(walt, 220, 85), 44, 1450),
        "arnold": (.72 * arnold + .50 * resonance(arnold, 895, 150), 36, 1950),
        "alan": (alan, 48, 1400),
        "carlos": (carlos, 45, 2050),
    }
    ir = corridor()
    for edition, (dry, attack_ms, cutoff) in chimes.items():
        path = ROOT / f"assets/pocket-bot/room-packs/v1/{edition}-entry-v1.wav"
        with wave.open(str(path), "wb") as wav:
            wav.setparams((2, 2, RATE, FRAMES, "NONE", "not compressed"))
            wav.writeframes(render(dry, attack_ms, cutoff, ir).tobytes())


if __name__ == "__main__":
    main()
