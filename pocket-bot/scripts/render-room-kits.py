"""Render the reply and file-drop cues of each Pocket Bot room kit with Python 3, NumPy and SciPy.

Run: python pocket-bot/scripts/render-room-kits.py
The entry chimes come from render-room-chimes.py and are only read here, for the stats table.
"""

import wave
from pathlib import Path

import numpy as np
from scipy import signal


PACKS = Path(__file__).resolve().parents[2] / "assets/pocket-bot/room-packs/v1"
RATE = 48_000
ONSET = .001


def clock(seconds, start):
    return np.arange(round(seconds * RATE)) / RATE - start - ONSET


def strike(seconds, start, hz, gain, decay, attack=.0006, sweep=0, sweep_decay=.012):
    """One damped resonance; `sweep` starts it that fraction sharp and lets it fall to pitch."""
    t = clock(seconds, start)
    live = np.maximum(t, 0)
    phase = 2 * np.pi * hz * (live + sweep * sweep_decay * (1 - np.exp(-live / sweep_decay)))
    envelope = np.sin(.5 * np.pi * np.minimum(live / attack, 1)) ** 2 * np.exp(-live / decay)
    return gain * envelope * np.sin(phase)


def contact(seconds, start, gain, decay, cutoff, seed):
    """The dull noise of two surfaces meeting."""
    t = clock(seconds, start)
    noise = np.random.default_rng(seed).standard_normal(len(t))
    noise = signal.sosfilt(signal.butter(4, [180, cutoff], "bandpass", fs=RATE, output="sos"), noise)
    envelope = np.where(t >= 0, np.minimum(t / .0004, 1) * np.exp(-np.maximum(t, 0) / decay), 0)
    return gain * envelope * noise


def master(tone, noise, cutoff, peak_db, release):
    # Causal filters keep the attack free of pre-ringing; the short right-hand noise delay
    # gives a little width and still folds to mono.
    stereo = np.stack([tone + noise, tone + np.pad(noise, (7, 0))[:len(noise)]], axis=1)
    stereo = signal.sosfilt(signal.butter(10, cutoff, fs=RATE, output="sos"), stereo, axis=0)
    stereo = signal.sosfilt(signal.butter(2, 45, "highpass", fs=RATE, output="sos"), stereo, axis=0)
    fade = round(release * RATE)
    stereo[-fade:] *= (.5 + .5 * np.cos(np.linspace(0, np.pi, fade)))[:, None]
    stereo *= 10 ** (peak_db / 20) / np.max(np.abs(stereo))
    return np.rint(stereo * 32768).astype("<i2")


def lucas():
    # Leica cloth shutter on ceramic: open, then a softer close. Drop: leather desk pad in E flat.
    s = .092
    reply = master(
        sum(strike(s, at, hz, gain * level, decay)
            for at, level in ((0, 1), (.024, .62))
            for hz, gain, decay in ((415, .8, .009), (1180, .55, .0055), (1735, .26, .0035))),
        contact(s, 0, .34, .0022, 2100, 11) + contact(s, .024, .2, .0026, 1800, 12),
        2150, -13, .022)
    s = .180
    drop = master(
        strike(s, 0, 155.56, 1, .036, .002, .55) + strike(s, 0, 311.13, .36, .024, .0015, .3)
        + strike(s, 0, 466.16, .15, .016) + strike(s, .004, 932.33, .07, .009),
        contact(s, 0, .2, .006, 900, 13), 1500, -11, .045)
    return reply, drop


def walt():
    # Brass relay: one firm contact and its tiny bounce. Drop: heavy walnut desk in D flat.
    s = .078
    reply = master(
        sum(strike(s, at, hz, gain * level, decay, .0003)
            for at, level in ((0, 1), (.0085, .34))
            for hz, gain, decay in ((987.77, .65, .011), (1567.98, .52, .009), (2093, .24, .006))),
        contact(s, 0, .3, .0012, 2300, 21), 2300, -13.5, .018)
    s = .205
    drop = master(
        strike(s, 0, 138.59, 1, .048, .0025, .35, .016) + strike(s, 0, 207.65, .34, .034, .002)
        + strike(s, 0, 392, .22, .017) + strike(s, .002, 587.33, .1, .011),
        contact(s, 0, .26, .008, 700, 23), 1250, -11, .055)
    return reply, drop


def arnold():
    # Tally counter: detent and return exactly 30 ms apart. Drop: steel drawer and latch in F.
    s = .072
    reply = master(
        sum(strike(s, at, hz, gain * level, decay, .0004)
            for at, level in ((0, 1), (.030, .8))
            for hz, gain, decay in ((698.46, .7, .005), (1396.91, .6, .0042), (1864.66, .2, .003))),
        contact(s, 0, .42, .0014, 2200, 31) + contact(s, .030, .34, .0014, 2200, 31),
        2200, -13, .016)
    s = .170
    drop = master(
        strike(s, 0, 174.61, 1, .031, .0018, .4, .01) + strike(s, 0, 481, .3, .022)
        + strike(s, 0, 733, .14, .018) + strike(s, .048, 1046.5, .13, .007)
        + strike(s, .048, 349.23, .18, .012),
        contact(s, 0, .2, .005, 1300, 33) + contact(s, .048, .1, .002, 1700, 34),
        1850, -11.5, .04)
    return reply, drop


def alan():
    # Console patch point, felted: a low seat and a faint second tip. Drop: flight case in A flat.
    s = .102
    reply = master(
        strike(s, 0, 233.08, .8, .014, .0012) + strike(s, 0, 622.25, .5, .007, .001)
        + strike(s, .016, 830.61, .22, .0055, .001) + strike(s, .016, 311.13, .3, .01, .0012),
        contact(s, 0, .3, .0035, 1000, 41) + contact(s, .016, .14, .0025, 900, 42),
        1150, -14, .028)
    s = .162
    drop = master(
        strike(s, 0, 103.83, 1, .033, .003, .45, .014) + strike(s, 0, 207.65, .52, .023, .002, .2)
        + strike(s, 0, 311.13, .2, .014, .002),
        contact(s, 0, .24, .007, 520, 43), 850, -11.5, .045)
    return reply, drop


def carlos():
    # Synth-perc pop with a fast pitch fall. Drop: round synth tom in G with one small bounce.
    s = .068
    reply = master(
        strike(s, 0, 392, 1, .013, .0008, 1.6, .006) + strike(s, 0, 783.99, .24, .007, .0008, 1.2, .006),
        contact(s, 0, .12, .001, 1900, 51), 2100, -12.5, .018)
    s = .150
    drop = master(
        strike(s, 0, 196, 1, .029, .0015, 1.1, .011) + strike(s, 0, 392, .2, .018, .0015, .6)
        + strike(s, .066, 293.66, .3, .014, .0015, .5, .007),
        contact(s, 0, .1, .002, 1600, 53), 1600, -11, .035)
    return reply, drop


def stats(path):
    with wave.open(str(path), "rb") as wav:
        audio = np.frombuffer(wav.readframes(wav.getnframes()), "<i2").reshape(-1, 2) / 32768
    power = (np.abs(np.fft.rfft(audio, axis=0)) ** 2).sum(axis=1)
    hz = np.fft.rfftfreq(len(audio), 1 / RATE)
    return (f"{path.name:24} {1000 * len(audio) / RATE:5.0f} ms {path.stat().st_size:7} B "
            f"{20 * np.log10(np.abs(audio).max()):7.2f} dBFS peak "
            f"{10 * np.log10(np.mean(audio ** 2)):7.2f} dBFS RMS "
            f"{(hz * power).sum() / power.sum():6.0f} Hz centroid "
            f"{100 * power[(hz >= 2500) & (hz <= 6000)].sum() / power.sum():7.4f} % 2.5-6k")


def main():
    for edition in (lucas, walt, arnold, alan, carlos):
        for name, frames in zip(("reply", "file-drop"), edition()):
            with wave.open(str(PACKS / f"{edition.__name__}-{name}-v1.wav"), "wb") as wav:
                wav.setparams((2, 2, RATE, len(frames), "NONE", "not compressed"))
                wav.writeframes(frames.tobytes())
        paths = [PACKS / f"{edition.__name__}-{name}-v1.wav" for name in ("entry", "reply", "file-drop")]
        print(*map(stats, paths), sep="\n")
        print(f"{edition.__name__} kit: {sum(path.stat().st_size for path in paths)} B")


if __name__ == "__main__":
    main()
