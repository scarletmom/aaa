"""Synthesized score + sound effects for the reel, mixed with the voiceover."""
import math
import subprocess
import wave

import numpy as np
from scipy import signal

import timeline as T

SR = T.SR
LEN = int((T.DURATION + 0.4) * SR)
rng = np.random.default_rng(5)


def secs(d):
    return np.arange(int(d * SR)) / SR


def bus():
    return np.zeros((LEN, 2), np.float32)


def add(b, sig, at, gain=1.0, pan=0.0):
    sig = np.asarray(sig, np.float32)
    if sig.ndim == 1:
        a = (pan + 1) * math.pi / 4
        sig = np.stack([sig * math.cos(a), sig * math.sin(a)], -1) * math.sqrt(2)
    i = int(at * SR)
    if i < 0:
        sig, i = sig[-i:], 0
    n = min(len(sig), LEN - i)
    if n > 0:
        b[i:i + n] += sig[:n] * gain


def filt(x, kind, freq, order=2):
    sos = signal.butter(order, freq, kind, fs=SR, output="sos")
    return signal.sosfilt(sos, x, axis=0)


def noise(d):
    return rng.standard_normal(int(d * SR))


def sweep_filter(x, f0, f1, kind="bandpass", q=1.2, curve=2.0):
    """Filter in short blocks while the cutoff glides from f0 to f1."""
    out = np.zeros_like(x)
    block = 512
    zi = None
    nblocks = math.ceil(len(x) / block)
    for k in range(nblocks):
        p = (k / max(1, nblocks - 1)) ** curve
        f = f0 * (f1 / f0) ** p
        if kind == "bandpass":
            sos = signal.butter(2, [f / (1 + 1 / q), min(f * (1 + 1 / q), SR / 2 - 100)], "bandpass", fs=SR, output="sos")
        else:
            sos = signal.butter(2, min(f, SR / 2 - 100), kind, fs=SR, output="sos")
        if zi is None or zi.shape[0] != sos.shape[0]:
            zi = signal.sosfilt_zi(sos) * 0
        seg = x[k * block:(k + 1) * block]
        out[k * block:k * block + len(seg)], zi = signal.sosfilt(sos, seg, zi=zi)
    return out


def note(name):
    names = {"C": -9, "C#": -8, "D": -7, "D#": -6, "E": -5, "F": -4, "F#": -3, "G": -2, "G#": -1, "A": 0, "A#": 1, "B": 2}
    pitch, octave = name[:-1], int(name[-1])
    return 440 * 2 ** ((names[pitch] + 12 * (octave - 4)) / 12)


# ---------- instruments ----------

def kick():
    t = secs(0.5)
    f = 46 + 120 * np.exp(-t * 30)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 6.5)
    click = filt(noise(0.5), "highpass", 2500) * np.exp(-t * 350) * 0.35
    return np.tanh((body + click) * 1.6) * 0.9


def clap():
    t = secs(0.35)
    n = filt(noise(0.35), "bandpass", [900, 5200])
    env = np.zeros_like(t)
    for off in (0, 0.011, 0.023):
        env += np.where(t >= off, np.exp(-(t - off) * (70 if off < 0.02 else 16)), 0)
    tone = np.sin(2 * np.pi * 185 * t) * np.exp(-t * 30) * 0.3
    return (n * env * 0.5 + tone)


def hat(open_=False):
    d = 0.3 if open_ else 0.08
    t = secs(d)
    return filt(noise(d), "highpass", 7500) * np.exp(-t * (14 if open_ else 70)) * 0.35


def bass(freq, d):
    t = secs(d)
    saw = 2 * ((t * freq) % 1) - 1
    x = filt(saw, "lowpass", 520) * 0.6 + np.sin(2 * np.pi * freq * t) * 0.7
    env = np.minimum(1, t / 0.006) * np.exp(-t * 3.5)
    return np.tanh(x * env * 1.4) * 0.7


def pad(freqs, d, cutoff=1400):
    t = secs(d)
    x = np.zeros_like(t)
    for f in freqs:
        for det in (-0.12, 0, 0.13):
            ff = f * 2 ** (det / 12)
            x += 2 * ((t * ff + rng.random()) % 1) - 1
    x = filt(x / (len(freqs) * 3), "lowpass", cutoff)
    env = np.minimum(1, t / 0.35) * np.minimum(1, (d - t) / 0.4)
    return x * env * 0.5


def pluck(freq, d=1.2, bright=0.5):
    """Karplus-Strong string with a little sitar-ish buzz."""
    n = int(d * SR)
    period = SR / freq
    p = int(period)
    frac = period - p
    buf = rng.uniform(-1, 1, p + 2)
    buf = filt(buf, "lowpass", 2000 + 6000 * bright)
    out = np.zeros(n)
    out[:len(buf)] = buf[:n]
    damp = 0.996
    for i in range(p + 1, n, p):
        j = min(n, i + p)
        prev = out[i - p - 1:j - p - 1]
        cur = out[i - p:j - p]
        out[i:j] = damp * ((1 - frac) * (0.5 * (cur + prev)) + frac * prev)
    t = np.arange(n) / SR
    buzz = np.tanh(out * 3) * 0.25
    return (out + buzz) * np.exp(-t * 1.6) * 0.6


def bell(freq, d=1.6):
    t = secs(d)
    x = sum(a * np.sin(2 * np.pi * freq * r * t) * np.exp(-t * k)
            for r, a, k in ((1, 1, 3), (2.76, 0.45, 5), (5.4, 0.25, 8), (8.9, 0.12, 12)))
    return x * np.minimum(1, t / 0.002) * 0.35


def whoosh(d, f0=300, f1=6000, curve=1.0):
    t = secs(d)
    x = sweep_filter(noise(d), f0, f1, curve=curve)
    env = np.sin(np.pi * np.clip(t / d, 0, 1)) ** 2
    return x * env * 0.8


def impact(size=1.0):
    d = 2.0 * size
    t = secs(d)
    f = 30 + 70 * np.exp(-t * 6)
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 2.2 / size)
    crack = filt(noise(d), "lowpass", 4000) * np.exp(-t * 18) * 0.6
    tail = filt(noise(d), "highpass", 3000) * np.exp(-t * 3.5 / size) * 0.18
    return np.tanh((sub + crack + tail) * 1.5)


def pop(freq=600):
    t = secs(0.12)
    f = freq * (1 + 1.5 * np.exp(-t * 60))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 38) * 0.6


def tick(freq=3200):
    t = secs(0.03)
    return (np.sin(2 * np.pi * freq * t) * 0.5 + filt(noise(0.03), "highpass", 4000) * 0.5) * np.exp(-t * 220)


def glitch():
    t = secs(0.07)
    sq = np.sign(np.sin(2 * np.pi * rng.uniform(300, 1400) * t))
    crushed = np.round(sq * np.exp(-t * 40) * 4) / 4
    return crushed * 0.35 + filt(noise(0.07), "bandpass", [1500, 6000]) * np.exp(-t * 60) * 0.3


def heartbeat():
    t = secs(0.25)
    f = 50 + 40 * np.exp(-t * 25)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 16)


def reverse_cymbal(d):
    t = secs(d)
    x = filt(noise(d), "highpass", 5000) * (t / d) ** 3
    return x * 0.5


def reverb(x, rt=1.8, wet_lp=6000):
    n = int(rt * SR)
    t = np.arange(n) / SR
    ir = np.stack([rng.standard_normal(n), rng.standard_normal(n)], -1) * np.exp(-t * 6.9 / rt)[:, None]
    ir = filt(ir, "lowpass", wet_lp)
    ir /= np.sqrt((ir ** 2).sum(0))
    out = np.stack([signal.fftconvolve(x[:, c], ir[:, c])[:len(x)] for c in range(2)], -1)
    return out.astype(np.float32)


# ---------- arrangement ----------

CHORDS = [  # Am - G - F - E, one bar each
    ("A1", ["A3", "C4", "E4"], ["A4", "C5", "E5", "A5", "E5", "C5", "B4", "C5"]),
    ("G1", ["G3", "B3", "D4"], ["G4", "B4", "D5", "G5", "D5", "B4", "A4", "B4"]),
    ("F1", ["F3", "A3", "C4"], ["F4", "A4", "C5", "F5", "C5", "A4", "G#4", "A4"]),
    ("E1", ["E3", "G#3", "B3"], ["E4", "G#4", "B4", "E5", "D5", "C5", "B4", "G#4"]),
]
BAR = 4 * T.BEAT
PLUCK_RHYTHM = [0, 0.75, 1.5, 2.0, 2.5, 3.0, 3.25, 3.5]  # in beats

LATIN_CHORDS = [  # Bm - G - D - A
    ("B1", ["B3", "D4", "F#4"], ["F#5", "D5", "B4", "D5", "F#5", "E5", "D5", "C#5"]),
    ("G1", ["G3", "B3", "D4"], ["D5", "B4", "G4", "B4", "D5", "E5", "D5", "B4"]),
    ("D2", ["D3", "F#3", "A3"], ["A4", "D5", "F#5", "A5", "F#5", "E5", "D5", "E5"]),
    ("A1", ["A3", "C#4", "E4"], ["E5", "C#5", "A4", "C#5", "E5", "F#5", "E5", "C#5"]),
]
MARIMBA_RHYTHM = [0, 0.5, 0.75, 1.5, 2.0, 2.5, 2.75, 3.5]
TRESILLO = [0, 0.75, 1.5]  # 3+3+2 sixteenths, every half bar
DEMBOW_SNARE = [0.75, 1.5, 2.75, 3.5]


def marimba(freq, d=1.2, bright=0.5):
    t = secs(d)
    x = (np.sin(2 * np.pi * freq * t) * np.exp(-t * 5)
         + (0.25 + 0.3 * bright) * np.sin(2 * np.pi * freq * 3.93 * t) * np.exp(-t * 28)
         + 0.08 * np.sin(2 * np.pi * freq * 9.4 * t) * np.exp(-t * 60))
    return x * np.minimum(1, t / 0.0015) * 0.5


def rim():
    t = secs(0.18)
    n = filt(noise(0.18), "bandpass", [1800, 7000]) * np.exp(-t * 45)
    tone = np.sin(2 * np.pi * 420 * t) * np.exp(-t * 40) * 0.5
    return (n * 0.7 + tone) * 0.8


def shaker():
    t = secs(0.07)
    env = np.minimum(1, t / 0.012) * np.exp(-t * 55)
    return filt(noise(0.07), "bandpass", [5000, 11000]) * env * 0.4


STYLES = {
    "pop": dict(chords=CHORDS, rhythm=PLUCK_RHYTHM, lead=pluck, groove="four",
                mystery=(["A3", "C4", "E4"], ["F3", "A3", "C4"], ["E3", "G#3", "B3", "E4"]),
                drone=("A1", "E2"), final=(["A2", "E3", "A3", "C4", "E4"], "A3")),
    "latin": dict(chords=LATIN_CHORDS, rhythm=MARIMBA_RHYTHM, lead=marimba, groove="dembow",
                  mystery=(["B3", "D4", "F#4"], ["G3", "B3", "D4"], ["F#3", "A#3", "C#4", "F#4"]),
                  drone=("B1", "F#2"), final=(["B2", "F#3", "B3", "D4", "F#4"], "B3")),
}


def music():
    name = T.SETTINGS.get("music", "pop")
    if name not in STYLES:
        raise ValueError(f'unknown "music" style {name!r}; pick one of {", ".join(STYLES)}')
    style = STYLES[name]
    progression, lead_fn = style["chords"], style["lead"]
    drums, bass_b, pad_b, lead = bus(), bus(), bus(), bus()
    k, c = kick(), clap()

    def four_on_floor(start, end):
        beat = 0
        t = start
        while t < end - 1e-6:
            bar_idx = int(round((t - start) / BAR))
            pos = beat % 4
            add(drums, k, t, 0.95)
            if pos in (1, 3):
                add(drums, c, t, 0.55, pan=0.05)
            add(drums, hat(), t + T.BEAT / 2, 0.5, pan=0.25)
            add(drums, hat(), t + T.BEAT * 0.25, 0.22, pan=-0.3)
            add(drums, hat(), t + T.BEAT * 0.75, 0.22, pan=-0.3)
            root, _, _ = progression[bar_idx % 4]
            for e in range(2):
                add(bass_b, bass(note(root) * 2, T.BEAT / 2 * 0.95), t + e * T.BEAT / 2, 0.75)
            beat += 1
            t += T.BEAT

    def dembow(start, end):
        r, sh = rim(), shaker()
        bar_t, bar_idx = start, 0
        while bar_t < end - 1e-6:
            hits = lambda beats: [bar_t + b * T.BEAT for b in beats if bar_t + b * T.BEAT < end - 1e-6]
            for t in hits(range(4)):
                add(drums, k, t, 0.95)
            for t in hits(DEMBOW_SNARE):
                add(drums, r, t, 0.6, pan=0.1)
            for t in hits([s / 4 for s in range(16)]):
                add(drums, sh, t, 0.35 if (t - bar_t) % (T.BEAT / 2) < 1e-6 else 0.2, pan=-0.3)
            root = note(progression[bar_idx % 4][0]) * 2
            for half in (0, 2):
                for b in TRESILLO:
                    for t in hits([half + b]):
                        add(bass_b, bass(root, T.BEAT * 0.7), t, 0.8)
            bar_t += BAR
            bar_idx += 1

    groove = dembow if style["groove"] == "dembow" else four_on_floor

    def chords(start, end, cutoff=1400, gain=0.5, lead_gain=0.4):
        t = start
        i = 0
        while t < end - 1e-6:
            _, triad, melody = progression[i % 4]
            d = min(BAR, end - t)
            add(pad_b, np.stack([pad([note(n) for n in triad], d + 0.4, cutoff)] * 2, -1), t, gain)
            if lead_gain:
                for b, n in zip(style["rhythm"], melody):
                    if b * T.BEAT < d:
                        add(lead, lead_fn(note(n)), t + b * T.BEAT, lead_gain, pan=0.35 * math.sin(b * 2.1))
            t += BAR
            i += 1

    tonic, subdominant, dominant = style["mystery"]
    drone_root, drone_fifth = (note(n) for n in style["drone"])
    # intro
    groove(0, T.T_MYSTERY - 0.25)
    chords(0, T.T_MYSTERY - 0.1)
    # mystery: dark pad and a drone that leans into the dominant before the drop
    drone_t = secs(T.T_NAME - T.T_MYSTERY)
    drone = (np.sin(2 * np.pi * drone_root * drone_t) + 0.5 * np.sin(2 * np.pi * drone_fifth * drone_t)) \
        * (0.8 + 0.2 * np.sin(2 * np.pi * 0.7 * drone_t)) * np.minimum(1, drone_t / 0.6) * 0.35
    add(pad_b, drone, T.T_MYSTERY, 1.0)
    # 6.3s suits the usual ~3s question; short questions pull the subdominant in so it ends before the drop
    sub_at = min(6.3, T.T_JIHAAN - 0.4)
    add(pad_b, np.stack([pad([note(n) for n in tonic], min(3.0, sub_at - T.T_MYSTERY + 0.4), 600)] * 2, -1),
        T.T_MYSTERY, 0.7)
    add(pad_b, np.stack([pad([note(n) for n in subdominant], min(1.4, T.T_NAME - sub_at), 650)] * 2, -1),
        sub_at, 0.7)
    add(pad_b, np.stack([pad([note(n) for n in dominant], T.T_NAME - T.T_JIHAAN, 1800)] * 2, -1),
        T.T_JIHAAN, 0.6)
    # drop -> end
    groove(T.DROP, T.T_FINAL)
    chords(T.DROP, T.T_CTA, lead_gain=0.45)
    chords(T.T_CTA, T.T_END, cutoff=1100, lead_gain=0.25)
    chords(T.T_END, T.T_FINAL, lead_gain=0.45)
    final_chord, final_note = style["final"]
    add(pad_b, np.stack([pad([note(n) for n in final_chord], 1.6, 1600)] * 2, -1), T.T_FINAL, 0.8)
    add(lead, lead_fn(note(final_note), 1.6, 0.8), T.T_FINAL, 0.6)

    # sidechain pump from the kick
    pump = np.ones(LEN, np.float32)
    for t0 in list(np.arange(0, T.T_MYSTERY - 0.25, T.BEAT)) + list(np.arange(T.DROP, T.T_FINAL, T.BEAT)):
        i = int(t0 * SR)
        seg = 1 - 0.55 * np.exp(-secs(T.BEAT) * 14)
        pump[i:i + len(seg)] = np.minimum(pump[i:i + len(seg)], seg[:LEN - i])
    pumped = (bass_b + pad_b) * pump[:, None]
    lead_wet = reverb(lead, 1.4)
    return drums * 0.9 + pumped + lead * 0.8 + lead_wet * 0.35


def sfx():
    import reel  # same random heart and timing data the picture uses
    b = bus()
    add(b, whoosh(0.55, 200, 5000, 0.7), 0.0, 0.5)
    add(b, impact(0.5), T.T_LAND - 0.05, 0.35)
    add(b, pop(700), 0.55, 0.35)
    for i, h in enumerate(reel.HEARTS):
        add(b, pop(500 + 90 * (i % 5)), h["ts"], 0.18, pan=0.5)
    add(b, reverse_cymbal(0.45), T.T_MYSTERY - 0.45, 0.4)
    add(b, whoosh(0.32, 400, 7000), T.T_MYSTERY - 0.16, 0.8, pan=0.0)
    add(b, impact(0.7), T.T_MYSTERY, 0.3)
    for f in (note("E6"), note("A6"), note("C7")):
        add(b, bell(f), 4.0 + rng.uniform(0, 0.06), 0.25, pan=rng.uniform(-0.5, 0.5))
    q = T.QUESTION
    for i, ch in enumerate(q):
        if ch != " ":
            add(b, glitch(), T.T_TYPE + i * T.TYPE_STEP, 0.4, pan=(i - len(q) / 2) / 8)
    t = T.T_MYSTERY + 1.0
    while t < T.T_JIHAAN - 0.3:
        add(b, heartbeat(), t, 0.55)
        add(b, heartbeat(), t + 0.22, 0.35)
        t += 0.85
    add(b, reverse_cymbal(0.5), T.T_JIHAAN - 0.5, 0.45)
    add(b, impact(0.6), T.T_JIHAAN, 0.35)
    for f in (note("A6"), note("E7"), note("C#7")):
        add(b, bell(f, 2.0), T.T_JIHAAN, 0.2, pan=rng.uniform(-0.6, 0.6))
    # riser into the drop, cut just before it for a breath of silence
    rise = max(T.T_JIHAAN + 0.15, T.T_NAME - 1.7)
    rd = T.T_NAME - 0.06 - rise
    rt = secs(rd)
    riser = sweep_filter(noise(rd), 300, 9000, curve=1.6) * (rt / rd) ** 2 * 0.9
    gl = np.sin(2 * np.pi * np.cumsum(220 * 2 ** (2 * (rt / rd) ** 1.5)) / SR) * (rt / rd) ** 2 * 0.25
    add(b, riser + gl, rise, 0.7)
    c = clap()
    t0 = max(rise, T.T_NAME - 1.25)
    t, step = t0, 0.25
    while t < T.T_NAME - 0.08:
        add(b, c, t, 0.15 + 0.45 * (t - t0) / (T.T_NAME - t0), pan=0.1)
        t += step
        step = max(0.0625, step * 0.82)
    add(b, impact(1.3), T.T_NAME, 0.6)
    add(b, filt(noise(2.2), "highpass", 4000) * np.exp(-secs(2.2) * 2.4) * 0.35, T.T_NAME, 0.45)
    for _ in range(9):
        add(b, bell(note(rng.choice(["A6", "C7", "E7", "A7"])), 1.2), T.T_NAME + rng.uniform(0.05, 1.0), 0.09,
            pan=rng.uniform(-0.8, 0.8))
    for ts in (T.T_NAME + 0.75, T.T_NAME + 3.2):
        add(b, sweep_filter(noise(0.6), 3000, 12000, curve=1.0) * np.sin(np.pi * secs(0.6) / 0.6) * 0.5, ts, 0.25)
    for ct in T.T_CUTS:
        add(b, whoosh(0.28, 500, 7000), ct - 0.22, 0.45, pan=0.4 if ct % 2 else -0.4)
    if T.T_CUTS:
        add(b, pop(820), T.T_CUTS[0] + 0.08, 0.3)
    add(b, whoosh(0.45, 300, 6000), T.T_CTA - 0.25, 0.55)
    add(b, pop(640), T.T_CTA + 0.25, 0.35)
    if T.MODE == "code":
        add(b, whoosh(0.5, 2500, 300, 1.0), T.T_CODE - 0.15, 0.4)
        for i in range(len(T.CODE)):
            add(b, pop(420 + 60 * (i % 4)), T.T_CODE + 0.25 + i * 0.07, 0.22)
        # tick each time a digit rolls past, decelerating into its lock
        start = T.T_CODE + 0.3
        n = len(T.CODE)
        for i, digit in enumerate(T.CODE):
            lock = T.T_LOCKS[i]
            pan = (i - (n - 1) / 2) / max(2, n / 2)
            total = 30 + T.code_target(digit)
            last = 0
            for tt in np.arange(start, lock, 1 / 240):
                rpos = total * (1 - (1 - (tt - start) / (lock - start)) ** 3)
                if int(rpos) > last:
                    last = int(rpos)
                    add(b, tick(2600 + 300 * (i % 4)), tt, 0.06, pan=pan)
            add(b, tick(1800) * 2, lock, 0.4, pan=pan)
            add(b, bell(note(["A5", "C6", "E6", "A6", "C7", "E7"][i % 6]), 1.0), lock, 0.3, pan=pan)
        for f in ("A5", "C#6", "E6", "A6"):
            add(b, bell(note(f), 2.0), T.T_LOCKS[-1] + 0.05, 0.14)
        add(b, pop(520), T.T_PLAY, 0.45)
    else:
        comment_sfx(b)
    add(b, whoosh(0.4, 400, 6000), T.T_END - 0.3, 0.5)
    add(b, impact(0.6), T.T_END, 0.3)
    add(b, impact(0.9), T.T_STAMP, 0.5)
    add(b, clap(), T.T_STAMP, 0.35)
    add(b, impact(1.6), T.T_FINAL, 0.6)
    add(b, filt(noise(2.5), "highpass", 5000) * np.exp(-secs(2.5) * 1.8) * 0.3, T.T_FINAL, 0.8)
    return b


def key_click():
    t = secs(0.05)
    thock = np.sin(2 * np.pi * 210 * t) * np.exp(-t * 90) * 0.6
    clk = filt(noise(0.05), "bandpass", [2000, 6500]) * np.exp(-t * 260) * 0.7
    return thock + clk


def comment_sfx(b):
    add(b, whoosh(0.5, 2500, 300, 1.0), T.T_CTA - 0.15, 0.4)
    add(b, pop(560), T.T_CTA + 0.2, 0.35)
    for i in range(len(T.KEYWORD)):
        add(b, key_click(), T.T_KW + i * T.TYPE_STEP, 0.45, pan=0.15 * (i % 3 - 1))
    add(b, pop(900), T.T_POST, 0.5)
    add(b, whoosh(0.3, 1500, 9000), T.T_POST + 0.05, 0.3)
    for k in range(6):
        add(b, pop(700 + 80 * k), T.T_POST + 0.08 + k * 0.05, 0.12, pan=0.4)
    add(b, whoosh(0.65, 400, 9000, 0.8), T.T_DM - 0.05, 0.6, pan=0.4)
    add(b, pop(640), T.T_DM + 0.12, 0.35)
    add(b, whoosh(0.4, 3000, 500), T.T_FOLLOW - 0.1, 0.45, pan=-0.3)
    add(b, whoosh(0.4, 500, 4000), T.T_FOLLOW + 0.1, 0.35, pan=0.3)
    add(b, key_click() * 1.5, T.T_TAP, 0.6)
    add(b, pop(720), T.T_TAP + 0.08, 0.45)
    for f in ("A5", "C#6", "E6", "A6"):
        add(b, bell(note(f), 1.6), T.T_TAP + 0.1, 0.13)


def load_voice():
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", T.VOICE, "-ac", "1", "-ar", str(SR),
                          "-af", "highpass=f=75,acompressor=threshold=-20dB:ratio=3:attack=5:release=80,"
                                 "equalizer=f=3500:t=q:w=1.2:g=2.5",
                          "-f", "f32le", "-"], capture_output=True, check=True).stdout
    v = np.frombuffer(raw, np.float32)
    return v / (np.abs(v).max() + 1e-9) * 0.9


def build(path):
    voice = bus()
    v = load_voice()
    add(voice, v, 0.0, 1.0)
    env = np.abs(v)
    env = signal.sosfiltfilt(signal.butter(1, 6, "lowpass", fs=SR, output="sos"), env)
    env = np.clip(env / (np.percentile(env, 95) + 1e-9), 0, 1)
    duck = np.ones(LEN, np.float32)
    duck[:len(env)] = 1 - 0.7 * env

    m = music() * duck[:, None]
    s = sfx()
    s_wet = reverb(s, 2.2, 5000)
    mix = voice * 1.0 + m * 0.26 + s * 0.5 + s_wet * 0.2
    tail = np.linspace(1, 0, int((T.DURATION - T.T_FADE + 0.4) * SR)) ** 2
    mix[-len(tail):] *= tail[:, None]
    mix = np.tanh(mix * 1.1) / np.tanh(1.1)
    mix = mix / (np.abs(mix).max() + 1e-9) * 0.89
    pcm = (mix * 32767).astype(np.int16)
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())
    return path


if __name__ == "__main__":
    import sys
    print(build(sys.argv[1] if len(sys.argv) > 1 else "mix.wav"))
