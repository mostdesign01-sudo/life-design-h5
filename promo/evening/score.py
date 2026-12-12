"""你的小星球 · 黄昏手记 / 走慢一点

Original score and foley. Run with Python 3, NumPy and SciPy:
    python3 promo/evening/score.py /tmp
Outputs score.wav (30 s) and score-short.wav (10 s), 48 kHz stereo PCM.
The two cuts share a six-beat motif, but have their own arrangements and cadences.
"""

import argparse
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.io import wavfile

SR = 48000
TAU = 2 * np.pi
BEAT = 1 / 3  # eighth-note at quarter = 90; one bar every two seconds
SCALE = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def hz(note):
    return 440 * 2 ** ((12 * (int(note[-1]) + 1) + SCALE[note[0]] - 69) / 12)


def clock(length):
    return np.arange(round(length * SR)) / SR


def ease(x):
    u = np.clip(x, 0, 1)
    return u * u * (3 - 2 * u)


def band(x, low, high):
    sos = signal.butter(2, (low, high), btype="bandpass", fs=SR, output="sos")
    return signal.sosfilt(sos, x)


class Session:
    def __init__(self, seconds):
        self.rng = np.random.default_rng(612 + seconds)
        self.seconds = seconds
        self.mix = np.zeros((seconds * SR, 2))
        self.hall = np.zeros_like(self.mix)

    def put(self, at, mono, pan, wet):
        start = round(at * SR)
        l, r = max(0, start), min(len(self.mix), start + len(mono))
        if r <= l:
            return
        m = mono[l - start : r - start, None]
        angle = np.pi / 4 * (1 + pan)
        stereo = m * [np.cos(angle), np.sin(angle)]
        self.mix[l:r] += stereo
        self.hall[l:r] += stereo * wet

    def noise(self, n, lo, hi):
        x = band(self.rng.normal(size=n), lo, hi)
        return x / max(np.std(x), 1e-9)

    def felt(self, at, key, vel, hold=1.35):
        """Unison strings, slightly stiff partials, two decay rates, felt and key noise."""
        rng = self.rng
        at += rng.normal(0, 0.009)
        vel *= rng.uniform(0.952, 1.045)
        f = hz(key) * 2 ** (rng.normal(0, 0.95) / 1200)
        t = clock(hold + 0.64)
        x = np.zeros_like(t)
        tau = 0.93 * (330 / f) ** 0.32
        # An initial, slowly falling tension transient and the bridge coupling beat.
        phase = TAU * f * (t + 0.00013 * (1 - np.exp(-21 * t)))
        stiffness = 0.00012 * (1 + 0.5 * (f / 660) ** 2)
        spectrum = [1, 0.49, 0.31, 0.105, 0.074, 0.036, 0.022, 0.012, 0.008]
        for i, level in enumerate(spectrum, 1):
            a = phase * i * np.sqrt(1 + stiffness * (i * i - 1))
            a += rng.uniform(-0.18, 0.18)
            wave = np.sin(a)
            if i < 5:
                wave = 0.62 * wave + 0.38 * np.sin(a * 1.00145 + 0.14)
            bright = (1 + i * f / 2700) ** (-1.2 + vel * 2.4)
            decay = 0.40 * np.exp(-t * i**1.05 / (0.12 * tau))
            decay += 0.60 * np.exp(-t * i**0.59 / (tau * 1.5))
            x += level * bright * wave * decay
        x *= ease(t / 0.009) * np.exp(-13 * np.maximum(0, t - hold))
        # Only the first 120 ms of each note need a hammer transient.
        tap = clock(0.12)
        x[: len(tap)] += (
            0.038 * self.noise(len(tap), 630, 3150) + 0.048 * self.noise(len(tap), 86, 280)
        ) * (ease(tap / 0.004) * np.exp(-54 * tap) * ease((0.12 - tap) / 0.025))
        x *= ease((t[-1] - t) / 0.06)
        pan = np.clip(0.10 * np.log2(f / 261.63) + rng.normal(0, 0.034), -0.35, 0.38)
        self.put(at, vel * x, pan, 0.44)

    def bowed(self, at, key, length, vel, pan):
        """A pair of gently independent bow strokes behind the piano."""
        f = hz(key)
        t = clock(length + 0.77)
        for sign in (-1, 1):
            p = self.rng.uniform(0, TAU)
            vib = 0.0025 * np.sin(TAU * self.rng.uniform(4.6, 5.1) * t + p)
            wobble = 0.0013 * np.sin(t * 3.3 + p) + vib * ease(t / 0.55)
            detune = sign * self.rng.uniform(0.002, 0.004)
            phase = TAU * f / SR * np.cumsum(1 + wobble + detune)
            x = np.sin(phase) + 0.38 * np.sin(2 * phase + p) + 0.21 * np.sin(3 * phase)
            x += 0.12 * np.sin(4 * phase) + 0.07 * np.sin(5 * phase + p)
            x += 0.035 * self.noise(len(t), 570, 2100)
            x *= ease(t / 0.63) * ease((length + 0.77 - t) / 0.89)
            x *= 1 + 0.09 * np.sin(4.5 * t + p)
            self.put(at - 0.29, x * vel * 0.76, pan + sign * 0.31, 0.62)

    def glass(self, at, key, vel, pan, length=1.43):
        t = clock(length)
        x = np.zeros_like(t)
        for k, weight, tail in (
            (1, 1, 0.38),
            (2.01, 0.21, 0.19),
            (2.73, 0.058, 0.11),
            (4.18, 0.027, 0.07),
        ):
            x += np.sin(TAU * hz(key) * k * t) * weight * np.exp(-t / (length * tail))
        self.put(at, x * vel * ease(t / 0.007) * ease((length - t) / 0.20), pan, 0.75)

    def breath(self, at, length, lo, hi, vel, pan, rise=0.5):
        t = clock(length) / length
        env = ease(t / rise) * ease((1 - t) / (1 - rise))
        self.put(at, vel * self.noise(len(t), lo, hi) * env, pan, 0.25)

    def spring(self, at, length):
        for pan in (-0.72, 0.55):
            self.breath(at - 0.36, length + 0.65, 590, 3250, 0.0049, pan, 0.32)
        # Bubbles radiate short, upward glissandi. Vary density independently of tempo.
        for i in range(round(length * 12)):
            age = self.rng.uniform(0, length)
            f = self.rng.uniform(630, 2200)
            t = clock(0.093)
            x = np.sin(TAU * f * (t + 1.55 * t**2))
            x *= ease(t / 0.0022) * np.exp(-83 * t)
            amp = 0.016 * self.rng.uniform(0.28, 1.0) * np.sin(np.pi * age / length)
            self.put(at + age, x * amp, self.rng.uniform(-0.8, 0.8), 0.42)
        for delay, f, gain in ((0.07, 505, 0.083), (0.187, 832, 0.051), (0.41, 1144, 0.021)):
            t = clock(0.18)
            drop = np.sin(TAU * f * (t + t**2 * 2.8))
            drop *= ease(t / 0.003) * np.exp(-45 * t)
            self.put(at + delay, gain * drop, delay - 0.42, 0.57)

    def breeze(self, at, length):
        for p in [-0.84, 0.76]:
            self.breath(at + p * 0.17, length, 105, 418, 0.0085, p, 0.44)
            self.breath(at + 0.11, length, 500, 2140, 0.004, p, 0.58)

    def mill(self, at, length):
        self.breeze(at - 0.43, length + 0.63)
        for j, dt in enumerate(np.arange(0, length - 0.19, 0.67)):
            pan = -0.32 + 0.24 * np.sin(j * 2.2)
            self.breath(at + dt, 0.44, 170, 790, 0.009, pan, 0.32)
            t = clock(0.17)
            wood = np.sin(TAU * t * 176) + 0.72 * np.sin(TAU * t * 389)
            self.put(at + dt + 0.117, 0.033 * wood * ease(t / 0.003) * np.exp(-48 * t), pan, 0.23)

    def room(self):
        """Diffuse stereo tail; the first six reflections give each strike a space."""
        t = clock(2.9)
        for i in (0, 1):
            ir = self.noise(len(t), 150, 4100) * np.exp(-3.99 * t)
            ir += 0.62 * self.noise(len(t), 117, 1250) * np.exp(-2.91 * t)
            ir *= ease((t - 0.025) / 0.07)
            ir *= 0.27 / np.linalg.norm(ir)
            for n, delay in enumerate((0.018, 0.033, 0.046, 0.054, 0.078, 0.112)):
                ir[int(SR * (delay + self.rng.random() * 0.007))] += (-0.74) ** n * 0.29
            src = 0.79 * self.hall[:, i] + 0.21 * self.hall[:, 1 - i]
            self.mix[:, i] += signal.fftconvolve(src, ir)[: len(src)]

    def save(self, file):
        self.room()
        t = clock(self.seconds)
        fade = ease(t / 0.18) * ease((self.seconds - t) / 1.35)
        x = np.column_stack([band(ch, 45, 10600) for ch in self.mix.T]) * fade[:, None]
        # Slow, linked gain riding. Keep the attack and release of individual notes.
        power = (x**2).mean(axis=1)
        envelope = signal.sosfiltfilt(signal.butter(1, 1.1, fs=SR, output="sos"), power)
        reference = np.mean(power)
        gain = np.clip((reference / (envelope + reference * 0.24)) ** 0.13, 0.65, 1.20)
        x *= gain[:, None]
        x *= 0.145 / np.sqrt(np.mean(x**2))
        x = 0.89 * np.tanh(x / 0.89)
        x += self.rng.triangular(-1, 0, 1, size=x.shape) / 32768
        wavfile.write(file, SR, np.round(x * 32767).astype(np.int16))
        peak, rms = np.max(np.abs(x)), np.sqrt(np.mean(x**2))
        print(
            file,
            f"{len(x)} frames, peak {20*np.log10(peak):.2f} dBFS, RMS {20*np.log10(rms):.2f} dBFS",
        )


# Bass, inner movement, melody. Each melody note gives beat, key, velocity and pedal duration.
# A second statement of the opening takes a different turn as the lanterns light up.
INTRO = ("C3", "G3 E4", [(0, "G4", 0.21, 0.86), (2, "E5", 0.24, 1.35), (5, "D5", 0.175, 0.61)])
MILL = (
    "E3",
    "G3 C4",
    [(0, "G4", 0.22, 0.96), (2, "A4", 0.155, 0.59), (3, "C5", 0.21, 1), (5, "D5", 0.14, 0.43)],
)
SUN = ("F2", "C3 A3", [(0, "E5", 0.24, 1.5), (4, "C5", 0.17, 0.91)])
END = ("C3", "G3 E4", [(0, "C5", 0.23, 2.23)])
LONG = [
    INTRO,
    ("B2", "G3 D4", [(1, "C5", 0.164, 0.49), (2.5, "G4", 0.18, 1.33)]),
    ("A2", "E3 C4", [(0, "A4", 0.21, 1.18), (3, "C5", 0.18, 0.67), (4.5, "E5", 0.15, 0.56)]),
    ("F2", "C3 A3", [(0, "G5", 0.185, 1.25), (3.5, "E5", 0.16, 1.13)]),
    MILL,
    ("G2", "D3 G3", [(0, "E5", 0.19, 0.58), (1.5, "D5", 0.16, 0.72), (3, "G4", 0.185, 1.45)]),
    SUN,
    ("E2", "C3 G3", [(0.5, "G4", 0.21, 1.54), (4, "D5", 0.142, 0.64)]),
    ("A2", "E3 C4", [(0, "C5", 0.20, 1), (3, "E5", 0.18, 1.11)]),
    ("G2", "D3 G3", [(0, "D5", 0.19, 0.69), (2, "A4", 0.175, 0.88), (4, "G4", 0.168, 0.9)]),
    ("F2", "C3 A3", [(0, "C5", 0.21, 1.29), (3, "G4", 0.157, 1.32)]),
    ("D3", "A3 F4", [(0, "A4", 0.17, 0.95), (2, "C5", 0.15, 0.55), (3, "D5", 0.176, 0.9)]),
    INTRO,
    ("G2", "D3 G3", [(0, "D5", 0.17, 0.58), (1, "G4", 0.132, 0.58)]),
]
SHORT = [INTRO, LONG[2], MILL, SUN, END]


def arrange(folder, short):
    music = Session(10 if short else 30)
    bars = SHORT if short else LONG
    for i, (bass, movement, melody) in enumerate(bars):
        at = 2 * i + (0.09 if i == 0 else 0)
        final = i == len(bars) - 1
        soft = 0.82 if i == 0 or final else 1
        a, b = movement.split()
        music.felt(at, bass, 0.145 * soft, 0.75 if final and not short else 1.82)
        if not final:
            music.felt(at + 0.34, a, 0.085, 1.31)
            music.felt(at + 0.69, b, 0.079, 0.98)
            if i % 3 == 1:
                music.felt(at + 1.37, a, 0.06, 0.81)
            if i % 3 == 2:
                music.felt(at + 1.69, b, 0.053, 0.57)
        else:
            music.felt(at + 0.052, a, 0.086, 0.67)
            music.felt(at + 0.113, b, 0.071, 0.57)
        for beat, note, velocity, duration in melody:
            music.felt(at + beat * BEAT + 0.032, note, velocity, duration)
        swell = 0.72 if i < 2 else 1.15 if i in (6, 7, 8, 12) else 1
        bow_length = 0.67 if final and not short else 1.96
        for key, vel, pan in ((bass, 0.038, 0.03), (a, 0.029, -0.18), (b, 0.021, 0.27)):
            music.bowed(at, key, bow_length, vel * swell, pan)

    music.breeze(-0.55, 4.79 if not short else 2.5)
    music.glass(0.19, "G5", 0.054, -0.36, 2.4)
    music.glass(0.76, "E6", 0.022, 0.41, 1.96)
    music.spring(2 if short else 4, 1.8 if short else 3.49)
    music.mill(4 if short else 8, 2 if short else 4)
    music.breeze(5.77 if short else 11.6, 2.34 if short else 4.63)

    if short:
        music.glass(8.15, "G5", 0.073, 0.28, 1.65)
        music.glass(8.36, "C6", 0.025, -0.34, 1.5)
    else:
        music.bowed(12.0, "G4", 3.78, 0.021, 0.32)
        music.bowed(12.1, "C4", 3.8, 0.022, -0.19)
        music.felt(23.04, "G2", 0.141, 0.98)
        music.felt(23.36, "B3", 0.072, 0.74)
        music.bowed(23.03, "G2", 0.88, 0.034, 0.18)
        # The first bulb crosses the rounding threshold on frame 6.
        # Each subsequent bulb is 9 frames later, alternating toward the centre.
        for i, key in enumerate("C5 E5 G5 A5 G5 E5 G5 C6".split()):
            pan = (-1 if i % 2 == 0 else 1) * (0.45 - 0.09 * (i // 2))
            music.glass(16.25 + i * 9 / 24, key, 0.052 if i in (0, 3, 7) else 0.036, pan, 1.1)
        music.breeze(19.74, 3.5)
        music.glass(20.34, "G5", 0.034, -0.22)
        music.glass(20.64, "C6", 0.024, 0.28)
        for dt, vel in ((0.02, 0.009), (0.15, 0.012), (0.25, 0.008), (0.49, 0.005)):
            music.breath(22.15 + dt, 0.19, 1050, 5160, vel, 0.22 - dt, 0.28)
        music.breeze(23.19, 4.48)
        music.bowed(24, "C4", 1.92, 0.029, -0.12)
        # Ritardando. The last tonic has over three seconds to settle.
        out = 26.68
        for delay, key, amp in (
            (0, "C2", 0.137),
            (0.048, "G2", 0.108),
            (0.13, "E3", 0.096),
            (0.22, "G3", 0.081),
            (0.35, "E4", 0.076),
            (0.49, "C5", 0.185),
        ):
            music.felt(out + delay, key, amp, 2.28)
        for key, amp in (("C3", 0.041), ("G3", 0.027), ("E4", 0.019)):
            music.bowed(out, key, 1.78, amp, 0.01)
        music.glass(27.33, "G5", 0.057, -0.16, 2.13)
        music.glass(27.81, "C6", 0.036, 0.27, 1.97)
    music.save(folder / ("score-short.wav" if short else "score.wav"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    for short_version in (False, True):
        arrange(args.output, short_version)
