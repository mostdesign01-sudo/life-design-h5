"""《山顶，天黑以前》 — a ten-second continuous cue for the bench at dusk.

python3 promo/evening/afterglow_score.py /tmp/afterglow.wav
Original synthesis. The output uses no recorded samples or external services.
"""

import argparse
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.io import wavfile

from score import SR, TAU, Session, band, clock, ease, hz


def nylon(s, at, note, gain, hold, pan):
    """Finger-plucked string. Two polarizations beat against a wooden body."""
    rng = s.rng
    t = clock(hold + .47)
    f = hz(note) * 2 ** (rng.normal(0, 1.4) / 1200)
    pick = rng.uniform(.168, .248)
    phase = TAU * f * (t + .00028 * (1 - np.exp(-8.5 * t)))
    voice = np.zeros_like(t)
    for k in range(1, 18):
        # A pluck partway along the string suppresses every few harmonics.
        w = np.sin(np.pi * k * pick) / (np.sin(np.pi * pick) * k ** 1.71)
        w *= np.exp(-((k * f / 4900) ** 2))
        p = phase * (k * np.sqrt(1 + .000057 * k * k))
        rate = (.69 + .31 * (f / 360)) * (1 + .26 * (k - 1))
        voice += w * (.68 * np.sin(p) * np.exp(-t * rate * 2.37)
                      + .32 * np.sin(p * 1.00108 + .13) * np.exp(-t * rate * .92))
    voice *= ease(t / .0043) * np.exp(-18 * np.maximum(0, t - hold))
    # Finger brushing over the winding excites the cavity and the soundboard.
    tap = clock(.172)
    touch = .034 * s.noise(len(tap), 780, 3900) + .07 * s.noise(len(tap), 96, 570)
    voice[:len(tap)] += touch * ease(tap / .002) * np.exp(-41 * tap)
    for resonant, q, level in [(96, 3.6, .11), (196, 5.8, .19), (389, 6.3, .15)]:
        b, a = signal.iirpeak(resonant, q, fs=SR)
        voice += level * signal.lfilter(b, a, voice)
    s.put(at, gain * voice * ease((t[-1] - t) / .055), pan, .52)


def breeze(s):
    """Layer broad valley air, irregular near gusts and grass in the foreground."""
    rng = s.rng
    t = clock(10)
    for pan in (-.78, .08, .88):
        gust = np.interp(t, np.linspace(0, 10, 23), rng.uniform(.1, 1., 23))
        env = .48 + .35 * gust + .16 * np.cos(t * 2.56 + pan)
        env *= 1.12 - .46 * ease((t - 3.2) / 3) + .28 * ease((t - 8) / 2)
        air = .012 * s.noise(len(t), 61, 242) + .007 * s.noise(len(t), 257, 910)
        air += .003 * s.noise(len(t), 1140, 3840)
        s.put(0, air * env, pan, .09)
    for at, length in [(-.45, 2.86), (2.13, 2.63), (4.85, 1.97), (8.14, 2.55)]:
        s.breath(at, length, 127, 470, .013, rng.uniform(-.75, .75), .53)
        for _ in range(41):
            dt = rng.uniform(0, length)
            amp = rng.uniform(.00035, .0022) * np.sin(np.pi * dt / length)
            s.breath(at + dt, rng.uniform(.02, .13), rng.uniform(930, 2300),
                     rng.uniform(3600, 6100), amp, rng.uniform(-.9, .9), .29)


def ridge_calls(s):
    """Distant two-part bird call. The second is quieter and farther to the left."""
    for at, pan, amp, pitch in [(.76, -.33, .011, 1.), (1.89, -.68, .006, .87)]:
        for dt, dur, lo, hi in [(0, .137, 1800, 2530), (.165, .195, 2320, 1460)]:
            t = clock(dur)
            u = t / dur
            f = lo + (hi - lo) * ease(u) + 143 * np.sin(u * np.pi)
            f *= pitch * (1 + .006 * np.sin(106 * t))
            p = TAU / SR * np.cumsum(f)
            bird = np.sin(p) + .09 * np.sin(2.03 * p) + .07 * s.noise(len(t), 1100, 3800)
            s.put(at + dt, amp * bird * np.sin(np.pi * u) ** 1.5, pan, .85)

    # Night insects emerge in loose groups and fall silent under the meteor.
    for i, at in enumerate([4.88, 5.41, 5.91, 6.49, 8.86, 9.39]):
        for j in range(4):
            t = clock(.029)
            f = s.rng.uniform(3700., 3830.) * (1 + .08 * (i % 2))
            chirr = np.sin(TAU * f * (t - .42 * t ** 2)) * np.sin(t / .029 * np.pi) ** 2
            s.put(at + .042 * j, .0032 * chirr, .64 - 1.38 * (i % 2), .32)


def meteor(s):
    """Move the sound's center of gravity and high-frequency detail across the sky."""
    t = clock(8.65 - 7.22)
    u = t / (8.65 - 7.22)
    path = ease(u)
    env = ease(u / .37) * ease((1 - u) / .65)
    # Bright forward edge; softer band opens behind it as it recedes.
    mist = (.011 * s.noise(len(t), 1210, 5280) * (1 - path)
            + .016 * s.noise(len(t), 316, 1750)
            + .009 * s.noise(len(t), 94, 350) * path) * env
    for right in (False, True):
        gain = np.sin((.11 + .78 * (1 - path if right else path)) * np.pi / 2)
        s.put(7.22, gain * mist, .96 if right else -.96, .39)
    # Natural string harmonics; an afterimage rather than a pitched siren.
    for dt, key, amp, pan in [(0, "E6", .022, .69), (.162, "C6", .025, .48),
                              (.45, "G5", .035, .12), (.74, "E5", .028, -.43),
                              (1.21, "C5", .023, -.68)]:
        s.glass(7.22 + dt, key, amp, pan, 1.76)


def write_score(path):
    s = Session(10)
    breeze(s)
    ridge_calls(s)
    # Fmaj9, Am7, suspended G, C6/9. Open strings overlap through the changes.
    for at, note, level, hold in [
        (.16, "F2", .118, 2.52), (.27, "C3", .092, 2.33), (.39, "A3", .088, 2.22),
        (.51, "E4", .148, 1.37), (1.32, "G4", .128, 1.71), (2.31, "C5", .118, 1.25),
        (2.95, "A2", .141, 2.01), (3.08, "E3", .096, 1.78), (3.23, "G3", .083, 1.66),
        (3.54, "B4", .106, .71), (4.08, "A4", .116, 1.12),
        (4.96, "G2", .139, 1.87), (5.16, "D3", .083, 1.73), (5.27, "G4", .12, 1.52),
        (6.28, "D4", .089, 1.05),
        (7.27, "C3", .115, 2.17), (7.34, "G3", .097, 2.17), (7.47, "E4", .128, 2.07),
        (8.28, "C4", .102, 1.56)
    ]:
        nylon(s, at, note, level, hold, -.16 + .26 * np.log2(hz(note) / 155))
    for at, name, length, level, pan in [
        (-.12, "C3", 2.93, .029, .08), (.14, "A3", 3.86, .022, .25),
        (1.46, "G3", 3.08, .018, -.3), (2.91, "A2", 1.85, .034, .08),
        (2.96, "E3", 1.83, .025, -.18), (4.85, "G2", 1.88, .031, .05),
        (4.98, "C4", .93, .016, .33), (5.74, "D3", 1.06, .022, -.16),
        (7.24, "C3", 1.58, .033, .03), (7.3, "G3", 1.74, .025, -.23),
        (7.4, "E4", 1.48, .015, .21)
    ]:
        s.bowed(at, name, length, level, pan)
    meteor(s)
    s.room()
    t = clock(10)
    mix = np.column_stack([band(ch, 51, 11700) for ch in s.mix.T])
    mix *= (ease(t / .16) * ease((10 - t) / 1.29))[:, None]
    mix *= .117 / np.sqrt(np.mean(mix ** 2))
    mix = .87 * np.tanh(mix / .87)
    mix += s.rng.triangular(-1, 0, 1, size=mix.shape) / 32768
    path.parent.mkdir(parents=True, exist_ok=True)
    wavfile.write(path, SR, np.round(mix * 32767).astype(np.int16))
    print(f"{path} · {len(mix) / SR:.3f}s · {SR} Hz · peak {20*np.log10(abs(mix).max()):.2f} dBFS")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    write_score(parser.parse_args().output)
