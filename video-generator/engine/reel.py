#!/usr/bin/env python3
"""Render the promo reel for the job in input/: animated frames + synthesized sound, muxed to MP4."""
import argparse
import math
import os
import random
import shutil
import subprocess
import tempfile
from functools import lru_cache

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

import timeline as T
from timeline import W, H, FPS

CARD_MAX = 940
CARD_TOP = 441
if T.CARD_ASPECT >= 1:
    CARD_W, CARD_H = CARD_MAX, round(CARD_MAX / T.CARD_ASPECT)
else:
    CARD_W, CARD_H = round(CARD_MAX * T.CARD_ASPECT), CARD_MAX
CARD_CY = CARD_TOP + CARD_H / 2
# source frames carry 17% headroom for the push-in and cut punches
FG_W, FG_H = round(CARD_W * 1.17 / 2) * 2, round(CARD_H * 1.17 / 2) * 2
CARD_R = 44

WHITE = (255, 255, 255)
GOLD = (255, 209, 102)
GOLD_GRAD = [(0.0, (255, 241, 190)), (0.45, (252, 196, 86)), (1.0, (214, 120, 36))]
PINK = (255, 56, 120)
ORANGE = (255, 146, 52)
INK = (16, 8, 24)

APTOS_BLACK = os.path.expanduser("~/Library/Fonts/Aptos-Black.ttf")
AVENIR_COND = "/System/Library/Fonts/Avenir Next Condensed.ttc"
AVENIR = "/System/Library/Fonts/Avenir Next.ttc"
HEAVY, DEMI = 8, 2


@lru_cache(None)
def font(path, size, index=0):
    return ImageFont.truetype(path, size, index=index)


# ---------- easing ----------

def clamp(x, lo=0.0, hi=1.0):
    return max(lo, min(hi, x))


def prog(t, t0, d):
    return clamp((t - t0) / d)


def out_cubic(x):
    return 1 - (1 - x) ** 3


def in_out(x):
    return 4 * x ** 3 if x < 0.5 else 1 - (-2 * x + 2) ** 3 / 2


def out_back(x, s=1.9):
    x -= 1
    return 1 + (s + 1) * x ** 3 + s * x ** 2


def lerp(a, b, p):
    return a + (b - a) * p


def decay(t, t0, k):
    return math.exp(-(t - t0) * k) if t >= t0 else 0.0


def beat_env(t):
    ph = T.beat_phase(t)
    return 0.0 if ph is None else math.exp(-ph * 7)


# ---------- sprites ----------

def gradient(size, stops, horizontal=False):
    w, h = size
    n = w if horizontal else h
    pos = np.linspace(0, 1, n)
    cols = np.stack([np.interp(pos, [p for p, _ in stops], [c[i] for _, c in stops]) for i in range(3)], -1)
    arr = np.repeat(cols[None, :, :], h, 0) if horizontal else np.repeat(cols[:, None, :], w, 1)
    return Image.fromarray(arr.astype(np.uint8), "RGB")


def solid(size, rgb, alpha_mask):
    img = Image.new("RGBA", size, rgb + (0,))
    img.putalpha(alpha_mask)
    return img


def make_text(text, f, fill=WHITE, tracking=0, stroke=None, glow=None, shadow=None, crop=True):
    """Text sprite. `fill` is an RGB tuple or gradient stops. Returns image with .anchor
    set to the text's (horizontal center, cap-height middle) in sprite pixels."""
    pad = 10
    if glow:
        pad = max(pad, int(glow[1] * 3))
    if shadow:
        pad = max(pad, int(shadow[1] * 3 + max(abs(v) for v in shadow[2])))
    sw = stroke[0] if stroke else 0
    asc, desc = f.getmetrics()
    adv = [f.getlength(c) for c in text] if tracking else None
    width = (sum(adv) + tracking * (len(text) - 1)) if tracking else f.getlength(text)
    size = (int(width + 2 * (pad + sw) + f.size * 0.25), asc + desc + 2 * (pad + sw))
    ox = oy = pad + sw

    def mask(stroke_w):
        m = Image.new("L", size, 0)
        d = ImageDraw.Draw(m)
        if tracking:
            x = ox
            for c, a in zip(text, adv):
                d.text((x, oy), c, font=f, fill=255, stroke_width=stroke_w, stroke_fill=255)
                x += a + tracking
        else:
            d.text((ox, oy), text, font=f, fill=255, stroke_width=stroke_w, stroke_fill=255)
        return m

    m = mask(0)
    ms = mask(sw) if sw else m
    out = Image.new("RGBA", size, (0, 0, 0, 0))
    if shadow:
        col, rad, off, op = shadow
        sh = ms.filter(ImageFilter.GaussianBlur(rad)).point(lambda v: int(v * op))
        layer = Image.new("RGBA", size, col + (0,))
        layer.putalpha(sh)
        out.alpha_composite(layer, dest=(off[0], off[1]), source=(0, 0, size[0] - off[0], size[1] - off[1]))
    if glow:
        col, rad, op = glow
        g = ms.filter(ImageFilter.GaussianBlur(rad)).point(lambda v: min(255, int(v * op)))
        out.alpha_composite(solid(size, col, g))
    if sw:
        out.alpha_composite(solid(size, stroke[1], ms))
    if isinstance(fill, list):
        fill_img = gradient(size, fill).convert("RGBA")
        fill_img.putalpha(m)
        out.alpha_composite(fill_img)
    else:
        out.alpha_composite(solid(size, fill, m))

    l, t, r, b = f.getbbox("H")
    anchor = (ox + width / 2, oy + (t + b) / 2)
    if crop:
        box = out.getbbox()
        if box:
            out = out.crop(box)
            anchor = (anchor[0] - box[0], anchor[1] - box[1])
    out.anchor = anchor
    out.origin = (ox, oy) if not crop else None
    return out


def composite(canvas, sprite, x, y, alpha=1.0):
    """Alpha-composite `sprite` with its top-left at (x, y), clipped to the canvas."""
    if alpha <= 0.004:
        return
    x, y = int(round(x)), int(round(y))
    if alpha < 0.996:
        sprite = sprite.copy()
        sprite.putalpha(sprite.getchannel("A").point(lambda v, k=alpha: int(v * k)))
    cw, ch = canvas.size
    l, t = max(0, x), max(0, y)
    r, b = min(cw, x + sprite.width), min(ch, y + sprite.height)
    if r > l and b > t:
        canvas.alpha_composite(sprite, dest=(l, t), source=(l - x, t - y, r - x, b - y))


def place(canvas, sprite, tx, ty, scale=1.0, alpha=1.0, rot=0.0, anchor=None):
    """Draw `sprite` so its anchor (default: center) lands on (tx, ty)."""
    if scale <= 0.01 or alpha <= 0.004:
        return
    ax, ay = anchor or getattr(sprite, "anchor", (sprite.width / 2, sprite.height / 2))
    if abs(scale - 1) > 1e-3:
        sprite = sprite.resize((max(1, round(sprite.width * scale)), max(1, round(sprite.height * scale))),
                               Image.BICUBIC)
        ax, ay = ax * scale, ay * scale
    if abs(rot) > 0.05:
        w0, h0 = sprite.size
        sprite = sprite.rotate(rot, Image.BICUBIC, expand=True)
        # rotate the anchor around the old center into the expanded frame
        dx, dy = ax - w0 / 2, ay - h0 / 2
        a = math.radians(rot)
        ax = sprite.width / 2 + dx * math.cos(a) + dy * math.sin(a)
        ay = sprite.height / 2 - dx * math.sin(a) + dy * math.cos(a)
    composite(canvas, sprite, tx - ax, ty - ay, alpha)


@lru_cache(None)
def soft_dot(radius, rgb):
    s = radius * 2 + 2
    yy, xx = np.mgrid[0:s, 0:s]
    d = np.hypot(xx - s / 2, yy - s / 2) / radius
    a = (np.clip(1 - d, 0, 1) ** 1.6 * 255).astype(np.uint8)
    return solid((s, s), rgb, Image.fromarray(a, "L"))


@lru_cache(None)
def ring(size, width=5):
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).ellipse([width, width, size - width, size - width], outline=255, width=width)
    return solid((size, size), WHITE, m)


@lru_cache(None)
def rounded_mask(w, h, r):
    m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, w - 1, h - 1], r, fill=255)
    return m


@lru_cache(None)
def card_shadow():
    pad = 120
    m = Image.new("L", (CARD_W + 2 * pad, CARD_H + 2 * pad), 0)
    ImageDraw.Draw(m).rounded_rectangle([pad, pad, pad + CARD_W, pad + CARD_H], CARD_R, fill=255)
    m = m.filter(ImageFilter.GaussianBlur(40))
    return solid(m.size, (0, 0, 0), m)


@lru_cache(None)
def card_glow():
    pad = 90
    m = Image.new("L", (CARD_W + 2 * pad, CARD_H + 2 * pad), 0)
    ImageDraw.Draw(m).rounded_rectangle([pad, pad, pad + CARD_W, pad + CARD_H], CARD_R, outline=255, width=14)
    m = m.filter(ImageFilter.GaussianBlur(26))
    return solid(m.size, (255, 190, 90), m)


@lru_cache(None)
def heart_sprite():
    s = 9
    tt = np.linspace(0, 2 * np.pi, 200)
    xs = 16 * np.sin(tt) ** 3
    ys = -(13 * np.cos(tt) - 5 * np.cos(2 * tt) - 2 * np.cos(3 * tt) - np.cos(4 * tt))
    pad = 60
    size = (int(34 * s) + 2 * pad, int(32 * s) + 2 * pad)
    pts = [(pad + (x + 17) * s, pad + (y + 13) * s) for x, y in zip(xs, ys)]
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    img = Image.new("RGBA", size, (0, 0, 0, 0))
    img.alpha_composite(solid(size, PINK, m.filter(ImageFilter.GaussianBlur(22)).point(lambda v: int(v * 0.8))))
    body = gradient(size, [(0, (255, 110, 150)), (1, (230, 20, 70))]).convert("RGBA")
    body.putalpha(m)
    img.alpha_composite(body)
    hl = Image.new("L", size, 0)
    ImageDraw.Draw(hl).ellipse([pad + 5 * s, pad + 3 * s, pad + 12 * s, pad + 9 * s], fill=110)
    img.alpha_composite(solid(size, WHITE, hl.filter(ImageFilter.GaussianBlur(10))))
    return img.resize((size[0] // 3, size[1] // 3), Image.LANCZOS)


@lru_cache(None)
def rays_sprite():
    n = 900
    yy, xx = np.mgrid[0:n, 0:n]
    dx, dy = (xx - n / 2) / (n / 2), (yy - n / 2) / (n / 2)
    r = np.hypot(dx, dy)
    th = np.arctan2(dy, dx)
    inten = ((0.5 + 0.5 * np.cos(14 * th)) ** 5) * np.clip(1 - r, 0, 1) ** 1.4
    inten += 0.35 * np.clip(1 - r * 1.6, 0, 1) ** 2
    a = Image.fromarray((np.clip(inten, 0, 1) * 150).astype(np.uint8), "L").filter(ImageFilter.GaussianBlur(3))
    return solid((n, n), (255, 200, 110), a)


@lru_cache(None)
def pill(text, size, grad, height, dot=False):
    txt = make_text(text, font(APTOS_BLACK, size), tracking=4)
    left = 70 if dot else 46
    w = txt.width + left + 46
    m = rounded_mask(w, height, height // 2)
    body = gradient((w, height), grad, horizontal=True).convert("RGBA")
    body.putalpha(m)
    pad = 40
    out = Image.new("RGBA", (w + 2 * pad, height + 2 * pad), (0, 0, 0, 0))
    glow_m = Image.new("L", out.size, 0)
    glow_m.paste(m, (pad, pad))
    out.alpha_composite(solid(out.size, grad[0][1], glow_m.filter(ImageFilter.GaussianBlur(18)).point(lambda v: int(v * 0.7))))
    out.alpha_composite(body, dest=(pad, pad))
    out.alpha_composite(txt, dest=(pad + left, pad + (height - txt.height) // 2))
    if dot:
        ImageDraw.Draw(out).ellipse([pad + 30, pad + height / 2 - 10, pad + 50, pad + height / 2 + 10], fill=WHITE)
    return out


@lru_cache(None)
def arrow_sprite():
    pad = 40
    w, h = 110, 120
    m = Image.new("L", (w + 2 * pad, h + 2 * pad), 0)
    d = ImageDraw.Draw(m)
    d.polygon([(pad + w / 2, pad), (pad + w, pad + 58), (pad, pad + 58)], fill=255)
    d.rounded_rectangle([pad + w / 2 - 17, pad + 44, pad + w / 2 + 17, pad + h], 10, fill=255)
    out = Image.new("RGBA", m.size, (0, 0, 0, 0))
    out.alpha_composite(solid(m.size, GOLD, m.filter(ImageFilter.GaussianBlur(16)).point(lambda v: int(v * 0.9))))
    out.alpha_composite(solid(m.size, WHITE, m))
    return out


@lru_cache(None)
def tile_sprite(lit):
    w, h = 168, 204
    pad = 30
    out = Image.new("RGBA", (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    glow_m = Image.new("L", out.size, 0)
    ImageDraw.Draw(glow_m).rounded_rectangle([pad, pad, pad + w, pad + h], 28, outline=255, width=8)
    col = WHITE if lit else GOLD
    out.alpha_composite(solid(out.size, col, glow_m.filter(ImageFilter.GaussianBlur(14)).point(
        lambda v: int(v * (1.0 if lit else 0.55)))))
    body = gradient((w, h), [(0, (52, 34, 62)), (1, (18, 10, 26))]).convert("RGBA")
    body.putalpha(rounded_mask(w, h, 28).point(lambda v: int(v * 0.92)))
    out.alpha_composite(body, dest=(pad, pad))
    ImageDraw.Draw(out).rounded_rectangle([pad, pad, pad + w, pad + h], 28, outline=col + (255,), width=4)
    return out


@lru_cache(None)
def play_sprite():
    d = 176
    pad = 40
    out = Image.new("RGBA", (d + 2 * pad, d + 2 * pad), (0, 0, 0, 0))
    m = Image.new("L", out.size, 0)
    ImageDraw.Draw(m).ellipse([pad, pad, pad + d, pad + d], fill=255)
    out.alpha_composite(solid(out.size, (0, 0, 0), m.filter(ImageFilter.GaussianBlur(22)).point(lambda v: int(v * 0.6))))
    out.alpha_composite(solid(out.size, WHITE, m.point(lambda v: int(v * 0.95))))
    c = pad + d / 2
    tri = Image.new("L", out.size, 0)
    ImageDraw.Draw(tri).polygon([(c - 26, c - 40), (c - 26, c + 40), (c + 44, c)], fill=255)
    out.alpha_composite(solid(out.size, PINK, tri))
    return out


@lru_cache(None)
def stamp_sprite():
    size = fit_size(T.STAMP_TEXT, AVENIR_COND, 104, HEAVY, 0, 800)
    txt = make_text(T.STAMP_TEXT, font(AVENIR_COND, size, HEAVY), fill=WHITE)
    w, h = txt.width + 90, txt.height + 56
    pad = 40
    out = Image.new("RGBA", (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    m = Image.new("L", out.size, 0)
    ImageDraw.Draw(m).rounded_rectangle([pad, pad, pad + w, pad + h], 26, fill=255)
    out.alpha_composite(solid(out.size, (0, 0, 0), m.filter(ImageFilter.GaussianBlur(20)).point(lambda v: int(v * 0.7))))
    body = gradient((w, h), [(0, (255, 92, 140)), (1, (226, 22, 84))]).convert("RGBA")
    body.putalpha(rounded_mask(w, h, 26))
    out.alpha_composite(body, dest=(pad, pad))
    ImageDraw.Draw(out).rounded_rectangle([pad + 10, pad + 10, pad + w - 10, pad + h - 10], 18, outline=WHITE, width=5)
    out.alpha_composite(txt, dest=(pad + 45, pad + 28))
    return out


# ---------- scene data ----------

rng = random.Random(11)
BOKEH = [dict(x=rng.uniform(0, W), y=rng.uniform(0, H), r=rng.choice([8, 12, 16, 22, 30]),
              vy=rng.uniform(14, 48), ph=rng.uniform(0, 6.3), a=rng.uniform(0.12, 0.42),
              col=rng.choice([GOLD, (255, 170, 120), (255, 130, 180)])) for _ in range(30)]
HEARTS = [dict(ts=0.85 + i * 0.16 + rng.uniform(0, 0.08), x=rng.uniform(760, 960), s=rng.uniform(0.55, 1.1),
               ph=rng.uniform(0, 6.3), drift=rng.uniform(25, 60)) for i in range(14)]
SPARKS = []
for _ in range(80):
    ang = rng.uniform(0, 2 * math.pi)
    sp = rng.uniform(350, 1250)
    SPARKS.append(dict(vx=math.cos(ang) * sp, vy=math.sin(ang) * sp * 0.75 - 200, life=rng.uniform(0.7, 1.5),
                       r=rng.choice([4, 6, 8, 10]), col=rng.choice([GOLD, WHITE, (255, 180, 90)])))
LOCK_SPARKS = [[dict(ang=rng.uniform(0, 2 * math.pi), sp=rng.uniform(160, 420)) for _ in range(14)]
               for _ in T.CODE]


def build_chunks():
    words = T.word_timings()
    chunks, cur = [], []
    for w in words:
        joined = " ".join(x["text"] for x in cur + [w])
        if cur and (w["line"] != cur[0]["line"] or len(cur) >= 4 or len(joined) > 19):
            chunks.append(cur)
            cur = []
        cur.append(w)
        if w["text"].endswith(("...", "!", "?")):
            chunks.append(cur)
            cur = []
    if cur:
        chunks.append(cur)
    out = []
    for i, c in enumerate(chunks):
        start = c[0]["start"] - 0.06
        nxt = chunks[i + 1][0]["start"] - 0.06 if i + 1 < len(chunks) else T.T_FADE
        end = nxt if nxt - c[-1]["end"] < 0.7 or i + 1 == len(chunks) else c[-1]["end"] + 0.45
        out.append((start, end, c))
    return out


CHUNKS = build_chunks()
CAP_FONT = font(APTOS_BLACK, 80)
CAP_MAX_W = 940
CAP_SPACE = 32
CAP_LINE_H = 104
CAP_CY = 1580


@lru_cache(None)
def word_sprite(text, color):
    return make_text(text, CAP_FONT, fill=color, stroke=(7, INK), shadow=((0, 0, 0), 9, (0, 8), 0.65))


@lru_cache(None)
def letter_sprite(ch, path, size, index, fill_key, glow):
    fill = GOLD_GRAD if fill_key == "gold" else WHITE
    if glow == "gold":
        return make_text(ch, font(path, size, index), fill=fill, glow=(GOLD, 16, 0.55),
                         shadow=((20, 6, 0), 14, (0, 10), 0.85), crop=False)
    return make_text(ch, font(path, size, index), fill=fill, glow=((0, 0, 0), 12, 0.7), crop=False)


def fit_size(text, path, size, index, tracking, max_w):
    while size > 40:
        f = font(path, size, index)
        if sum(f.getlength(c) for c in text) + tracking * (len(text) - 1) <= max_w:
            break
        size -= 4
    return size


NAME_WORDS = T.NAME.upper().split()
NAME_BIG = NAME_WORDS[0]
NAME_SMALL = " ".join(NAME_WORDS[1:])
NAME_BIG_SIZE = fit_size(NAME_BIG, AVENIR_COND, 196, HEAVY, 8, 960)
NAME_SMALL_SIZE = fit_size(NAME_SMALL, AVENIR, 62, DEMI, 22, 960) if NAME_SMALL else 62
QUESTION_SIZE = fit_size(T.QUESTION, AVENIR_COND, 150, HEAVY, 6, 980)


def letter_layout(text, path, size, index, tracking, cx):
    f = font(path, size, index)
    adv = [f.getlength(c) for c in text]
    total = sum(adv) + tracking * (len(text) - 1)
    x = cx - total / 2
    out = []
    for c, a in zip(text, adv):
        out.append((c, x + a / 2))
        x += a + tracking
    return out


# ---------- per-frame layers ----------

def segment_at(t):
    for a, b, *_ in T.EDIT:
        if a <= t < b:
            return a, b
    return T.EDIT[-1][0], T.EDIT[-1][1]


def card_state(t):
    p_in = prog(t, 0.05, 0.6)
    s = 0.5 + 0.5 * out_back(p_in) if t < 0.65 else 1.0
    rot = -7 * (1 - out_cubic(p_in))
    alpha = out_cubic(prog(t, 0.05, 0.22))
    cy = CARD_CY
    s *= 1 + 0.055 * decay(t, T.T_NAME, 10)
    p = in_out(prog(t, T.T_SHRINK - 0.15, 0.6))
    s *= lerp(1, max(0.55, min(0.7, 600 / CARD_H)), p)
    cy = lerp(cy, 712, p)
    rot += 3.0 * math.sin((t - T.T_STAMP) * 38) * decay(t, T.T_STAMP, 9)
    return s, 540.0, cy, rot, alpha


SPECTRUM_BARS = 26


@lru_cache(None)
def voice_levels():
    """Per-frame loudness of SPECTRUM_BARS log-spaced voice bands, 0..1, with a fast attack and slow release."""
    sr = 22050
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", T.VOICE, "-ac", "1", "-ar", str(sr), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    v = np.frombuffer(raw, np.float32)
    n, win = int(T.DURATION * FPS) + 1, 2048
    edges = np.geomspace(90, 5000, SPECTRUM_BARS + 1)
    freqs = np.fft.rfftfreq(win, 1 / sr)
    bands = [(freqs >= lo) & (freqs < hi) for lo, hi in zip(edges[:-1], edges[1:])]
    db = np.full((n, SPECTRUM_BARS), -120.0)
    for i in range(n):
        c = int(i / FPS * sr)
        chunk = v[max(0, c - win // 2):c + win // 2]
        if len(chunk) < win:
            chunk = np.pad(chunk, (0, win - len(chunk)))
        mag = np.abs(np.fft.rfft(chunk * np.hanning(win)))
        db[i] = [20 * np.log10(mag[m].mean() + 1e-9) for m in bands]
    peak = np.percentile(db, 97, axis=0)
    raw_lv = np.clip((db - (peak - 40)) / 40, 0, 1) ** 1.4
    out = np.zeros_like(raw_lv)
    for i in range(n):
        prev = out[i - 1] if i else 0
        out[i] = np.maximum(raw_lv[i], prev * 0.78)
    return out


def segment_is_spectrum(t):
    for a, b, path, *_ in T.EDIT:
        if a <= t < b:
            return os.path.basename(path) == T.SPECTRUM_CARD
    return os.path.basename(T.EDIT[-1][2]) == T.SPECTRUM_CARD


def draw_spectrum(img, t):
    w, h = img.size
    lv = voice_levels()[min(len(voice_levels()) - 1, int(round(t * FPS)))]
    lv = lv * (0.85 + 0.15 * beat_env(t))
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    span = w * 0.8
    step = span / SPECTRUM_BARS
    bw = step * 0.56
    for k, level in enumerate(lv):
        x = (w - span) / 2 + k * step + (step - bw) / 2
        half = h * (0.018 + 0.34 * level)
        q = k / (SPECTRUM_BARS - 1)
        col = tuple(int(lerp(c0, c1, q)) for c0, c1 in zip(PINK, ORANGE))
        d.rounded_rectangle([x, h / 2 - half, x + bw, h / 2 + half], radius=bw / 2, fill=col + (255,))
    glow = layer.filter(ImageFilter.GaussianBlur(max(4, w // 40)))
    base = img.convert("RGBA")
    base.alpha_composite(glow)
    base.alpha_composite(glow)
    base.alpha_composite(layer)
    return base.convert("RGB")


def card_content(fg, t, size):
    a, b = segment_at(t)
    z = 1.0 + 0.05 * prog(t, a, b - a)
    if a > 0:
        z += 0.12 * decay(t, a, 9)
    bw, bh = FG_W / z, FG_H / z
    x0, y0 = (FG_W - bw) / 2, (FG_H - bh) / 2
    img = Image.fromarray(fg).resize(size, Image.BICUBIC, box=(x0, y0, x0 + bw, y0 + bh))
    if segment_is_spectrum(t):
        return draw_spectrum(img, t)

    if T.T_MYSTERY - 0.14 <= t < T.T_MYSTERY + 0.14:  # whip pan with motion blur
        arr = np.asarray(img).astype(np.float32)
        q = (t - T.T_MYSTERY) / 0.14
        shift = int((-(1 + q) if q < 0 else 1 - q) * size[0] * 0.5)
        streak = int(140 * (1 - abs(q)))
        acc = np.zeros_like(arr)
        taps = 8
        for i in range(taps):
            acc += np.roll(arr, shift + int(streak * (i / (taps - 1) - 0.5)), axis=1)
        img = Image.fromarray((acc / taps).astype(np.uint8))

    if T.MYSTERY and T.T_MYSTERY <= t < T.T_JIHAAN:
        k = out_cubic(prog(t, T.T_MYSTERY, 0.7))
        small = img.resize((size[0] // 4, size[1] // 4), Image.BILINEAR)
        small = small.filter(ImageFilter.GaussianBlur(1 + 5 * k))
        arr = np.asarray(small.resize(size, Image.BICUBIC)).astype(np.float32)
        gray = arr.mean(-1, keepdims=True)
        tint = np.array([70, 40, 110], np.float32)
        arr = lerp(arr, gray * 0.55 + tint * 0.35, 0.8 * k)
        img = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8))
    return img


def draw_card(canvas, fg, t):
    s, cx, cy, rot, alpha = card_state(t)
    w, h = max(2, round(CARD_W * s)), max(2, round(CARD_H * s))
    card = card_content(fg, t, (w, h)).convert("RGBA")
    r = max(4, round(CARD_R * s))
    card.putalpha(rounded_mask(w, h, r))
    ImageDraw.Draw(card).rounded_rectangle([1, 1, w - 2, h - 2], r, outline=(255, 220, 150, 235),
                                           width=max(2, round(4 * s)))
    place(canvas, card_shadow(), cx, cy + 40 * s, scale=s, alpha=0.75 * alpha)
    glow_a = 0.30 + 0.45 * beat_env(t) + 0.6 * decay(t, T.T_NAME, 3)
    place(canvas, card_glow(), cx, cy, scale=s, alpha=min(1, glow_a) * alpha)
    place(canvas, card, cx, cy, alpha=alpha, rot=rot)
    return s, cx, cy


def draw_bokeh(canvas, t):
    for b in BOKEH:
        y = (b["y"] - b["vy"] * t) % (H + 120) - 60
        x = b["x"] + 26 * math.sin(0.5 * t + b["ph"])
        a = b["a"] * (0.6 + 0.4 * math.sin(1.3 * t + b["ph"]))
        place(canvas, soft_dot(b["r"], b["col"]), x, y, alpha=a)


def draw_hearts(canvas, t):
    if t > T.T_MYSTERY + 0.3:
        return
    out_fade = 1 - prog(t, T.T_MYSTERY - 0.1, 0.25)
    for hrt in HEARTS:
        p = prog(t, hrt["ts"], 1.7)
        if p <= 0 or p >= 1:
            continue
        y = 1300 - 620 * out_cubic(p)
        x = hrt["x"] + hrt["drift"] * math.sin(3 * (t - hrt["ts"]) + hrt["ph"])
        sc = hrt["s"] * out_back(prog(t, hrt["ts"], 0.28))
        a = (1 - prog(p, 0.55, 0.45)) * out_fade
        place(canvas, heart_sprite(), x, y, scale=sc, alpha=a, rot=12 * math.sin(2 * t + hrt["ph"]))


def draw_viral_pill(canvas, t):
    if not (0.5 <= t < T.T_MYSTERY):
        return
    p = prog(t, 0.55, 0.45)
    exit_p = prog(t, T.T_MYSTERY - 0.18, 0.15)
    sp = pill("VIRAL ON INSTAGRAM", 44, ((0, (255, 72, 120)), (1, (255, 150, 60))), 96, dot=True)
    place(canvas, sp, 540, 300 - 40 * exit_p, scale=out_back(p) * (1 - 0.3 * exit_p), alpha=clamp(p * 3) * (1 - exit_p))
    if p >= 1:
        k = ((t - 1.0) % 0.9) / 0.9
        dot_x = 540 - sp.width / 2 + 40 + 40
        place(canvas, ring(60, 4), dot_x, 300, scale=0.4 + 0.8 * k, alpha=(1 - k) * 0.8 * (1 - exit_p))


def draw_typed(canvas, t, frame):
    if not (T.T_TYPE <= t < T.T_JIHAAN + 0.12):
        return
    text = T.QUESTION
    size = QUESTION_SIZE
    lay = letter_layout(text, AVENIR_COND, size, HEAVY, 6, 540)
    fade = 1 - prog(t, T.T_JIHAAN, 0.1)
    f = font(AVENIR_COND, size, HEAVY)
    l, tp, r, b = f.getbbox("H")
    jr = random.Random(frame)
    for i, (c, x) in enumerate(lay):
        if c == " ":
            continue
        ts = T.T_TYPE + i * T.TYPE_STEP
        if t < ts:
            break
        spr = letter_sprite(c, AVENIR_COND, size, HEAVY, "gold" if c == "?" else "white",
                            "gold" if c == "?" else "dark")
        ox, oy = spr.origin
        anchor = (ox + f.getlength(c) / 2, oy + (tp + b) / 2)
        age = t - ts
        y = 290
        if age < 0.13:
            jx = jr.uniform(-9, 9)
            for col, dx in (((255, 40, 90), -11), ((40, 220, 255), 11)):
                tinted = solid(spr.size, col, spr.getchannel("A"))
                place(canvas, tinted, x + dx + jx, y + jr.uniform(-4, 4), alpha=0.75 * fade, anchor=anchor)
            place(canvas, spr, x + jx, y, alpha=fade, anchor=anchor, scale=1.15 - 0.15 * age / 0.13)
        else:
            place(canvas, spr, x, y + 3 * math.sin(4 * t + i), alpha=fade, anchor=anchor)


def draw_question(canvas, t, cs):
    if not T.MYSTERY or not (4.0 <= t < T.T_JIHAAN + 0.3):
        return
    s, cx, cy = cs
    spr = question_sprite()
    p = prog(t, 4.0, 0.5)
    sc = out_back(p) * (1 + 0.04 * math.sin(3 * t))
    a = clamp(p * 2)
    if t >= T.T_JIHAAN:
        q = prog(t, T.T_JIHAAN, 0.28)
        sc *= 1 + 0.9 * out_cubic(q)
        a *= 1 - q
    place(canvas, spr, cx, cy + 10 * math.sin(2.2 * t), scale=sc, alpha=a)


@lru_cache(None)
def question_sprite():
    return make_text("?", font(AVENIR, 440, HEAVY), fill=GOLD_GRAD, glow=(GOLD, 30, 1.1))


def draw_rays(canvas, t):
    if not (T.T_JIHAAN <= t < 11.4):
        return
    a = out_cubic(prog(t, T.T_JIHAAN, 0.3)) * (1 - prog(t, 10.6, 0.8))
    a *= 0.38 + 0.3 * decay(t, T.T_NAME, 2)
    if a <= 0.01:
        return
    spr = rays_sprite().rotate(8 * (t - T.T_JIHAAN), Image.BILINEAR)
    place(canvas, spr, 540, 640, scale=2.1, alpha=a)


def draw_name(canvas, t):
    if not (T.T_NAME - 0.01 <= t < T.T_CTA + 0.2):
        return
    exit_p = in_out(prog(t, T.T_CTA - 0.25, 0.35))
    for word, path, size, idx, trk, cy, fill, glow, t0, stag in (
            (NAME_BIG, AVENIR_COND, NAME_BIG_SIZE, HEAVY, 8, 238, "gold", "gold", T.T_NAME, 0.035),
            (NAME_SMALL, AVENIR, NAME_SMALL_SIZE, DEMI, 22, 378, "white", "dark", T.T_NAME + 0.22, 0.03)):
        if not word:
            continue
        f = font(path, size, idx)
        l, tp, r, b = f.getbbox("H")
        for i, (c, x) in enumerate(letter_layout(word, path, size, idx, trk, 540)):
            spr = letter_sprite(c, path, size, idx, fill, glow)
            ox, oy = spr.origin
            anchor = (ox + f.getlength(c) / 2, oy + (tp + b) / 2)
            p = prog(t, t0 + i * stag, 0.38)
            if p <= 0:
                continue
            y = cy + 80 * (1 - out_cubic(p)) - 70 * exit_p
            place(canvas, spr, x, y, scale=1.35 - 0.35 * out_back(p), alpha=clamp(p * 2.5) * (1 - exit_p),
                  anchor=anchor)
    # a light band sweeping over the big name
    for ts in (T.T_NAME + 0.75, T.T_NAME + 3.2):
        q = prog(t, ts, 0.6)
        if 0 < q < 1 and exit_p == 0:
            name_mask, left, top = name_alpha()
            bw, bh = name_mask.size
            bx = lerp(0, bw, in_out(q))
            m = Image.new("L", (bw, bh), 0)
            ImageDraw.Draw(m).polygon([(bx + 40, 0), (bx + 110, 0), (bx + 30, bh), (bx - 40, bh)], fill=200)
            m = m.filter(ImageFilter.GaussianBlur(8))
            m = Image.fromarray((np.asarray(m, np.float32) * np.asarray(name_mask, np.float32) / 255).astype(np.uint8))
            composite(canvas, solid(m.size, (255, 250, 230), m), left, top)


@lru_cache(None)
def name_alpha():
    """Alpha of the big name at rest, plus the top-left of its box on the frame."""
    f = font(AVENIR_COND, NAME_BIG_SIZE, HEAVY)
    lay = letter_layout(NAME_BIG, AVENIR_COND, NAME_BIG_SIZE, HEAVY, 8, 540)
    left = int(lay[0][1] - f.getlength(lay[0][0]) / 2 - 30)
    right = int(lay[-1][1] + f.getlength(lay[-1][0]) / 2 + 30)
    top = 238 - 130
    m = Image.new("L", (right - left, 260), 0)
    l, tp, r, b = f.getbbox("H")
    for c, x in lay:
        a = make_text(c, f, crop=False).getchannel("A")
        m.paste(255, (int(x - f.getlength(c) / 2 - 10 - left), int(238 - (tp + b) / 2 - 10 - top)), a)
    return m, left, top


def draw_sparks(canvas, t):
    age = t - T.T_NAME
    if age < 0 or age > 1.6:
        return
    for sp in SPARKS:
        if age > sp["life"]:
            continue
        drag = (1 - math.exp(-2.2 * age)) / 2.2
        x = 540 + sp["vx"] * drag
        y = 250 + sp["vy"] * drag + 420 * age * age
        a = 1 - age / sp["life"]
        place(canvas, soft_dot(sp["r"] * 2, sp["col"]), x, y, alpha=a)


def draw_viral_sticker(canvas, t, cs):
    if not T.T_CUTS or not (T.T_CUTS[0] <= t < T.T_CTA):
        return
    s, cx, cy = cs
    p = prog(t, T.T_CUTS[0] + 0.05, 0.4)
    exit_p = prog(t, T.T_CTA - 0.25, 0.2)
    sp = pill("VIRAL VIDEO", 40, ((0, (255, 60, 120)), (1, (255, 120, 80))), 84)
    place(canvas, sp, cx - CARD_W * s / 2 + 190, cy - CARD_H * s / 2 + 18, scale=out_back(p) * (1 - exit_p),
          rot=7, alpha=clamp(p * 3))


def headline_phases():
    if T.MODE == "code":
        return [(T.T_CTA, "LINK IN", "BIO", "arrow")]
    ending = ("COMMENT", T.KEYWORD, "bubble") if T.SETTINGS.get("repeat_cta", True) else (None, None, None)
    return [(T.T_CTA, "COMMENT", T.KEYWORD, "bubble"), (T.T_FOLLOW, "FOLLOW", "KARO", "arrow"),
            (T.T_END, *ending)]


def draw_headline(canvas, t):
    if not T.SETTINGS.get("headlines", True):
        return
    phases = headline_phases()
    for k, (t0, white, gold, icon) in enumerate(phases):
        t1 = phases[k + 1][0] if k + 1 < len(phases) else 1e9
        if white is None or t < t0 - 0.05 or t >= t1 + 0.25:
            continue
        p = prog(t, t0, 0.45)
        gone = prog(t, t1, 0.22)
        spr = headline(white, gold)
        place(canvas, spr, 540, 300 + 70 * (1 - out_cubic(p)) - 60 * gone, scale=0.9 + 0.1 * out_back(p),
              alpha=clamp(p * 2.5) * (1 - gone))
        ap = prog(t, t0 + 0.2, 0.4)
        bounce = abs(math.sin(math.pi * (t - T.DROP) / T.BEAT))
        place(canvas, arrow_sprite() if icon == "arrow" else bubble_sprite(), 540, 150 - 26 * bounce - 60 * gone,
              scale=out_back(ap), alpha=clamp(ap * 3) * (1 - gone))


@lru_cache(None)
def headline(white, gold):
    size = fit_size(f"{white} {gold}", AVENIR_COND, 158, HEAVY, 0, 960)
    f = font(AVENIR_COND, size, HEAVY)
    a = make_text(white, f, fill=WHITE, glow=((0, 0, 0), 14, 0.7), crop=False)
    b = make_text(gold, f, fill=GOLD_GRAD, glow=(GOLD, 20, 0.9), crop=False)
    gap = int(size * 0.22)
    ox = a.origin[0]
    wa = f.getlength(white)
    base = max(a.origin[1], b.origin[1])
    bx = int(ox + wa + gap - b.origin[0])
    out = Image.new("RGBA", (bx + b.width, base + max(a.height - a.origin[1], b.height - b.origin[1])),
                    (0, 0, 0, 0))
    out.alpha_composite(a, dest=(0, base - a.origin[1]))
    out.alpha_composite(b, dest=(bx, base - b.origin[1]))
    return out.crop(out.getbbox())


@lru_cache(None)
def bubble_sprite():
    pad = 40
    w, h = 130, 112
    m = Image.new("L", (w + 2 * pad, h + 2 * pad), 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([pad, pad, pad + w, pad + 84], 30, fill=255)
    d.polygon([(pad + 28, pad + 74), (pad + 64, pad + 74), (pad + 22, pad + h)], fill=255)
    out = Image.new("RGBA", m.size, (0, 0, 0, 0))
    out.alpha_composite(solid(m.size, GOLD, m.filter(ImageFilter.GaussianBlur(16)).point(lambda v: int(v * 0.9))))
    out.alpha_composite(solid(m.size, WHITE, m))
    dots = ImageDraw.Draw(out)
    for k in range(3):
        cx = pad + 38 + k * 27
        dots.ellipse([cx - 9, pad + 33, cx + 9, pad + 51], fill=PINK + (255,))
    return out


# ---------- comment ending ----------

BOX_W, BOX_H, BOX_Y = 880, 132, 1150
POST_X = 540 + BOX_W / 2 - 84
TEXT_X = 540 - BOX_W / 2 + 140
PLANE_FLIGHT = 0.6


@lru_cache(None)
def comment_box_sprite(lit):
    pad = 40
    out = Image.new("RGBA", (BOX_W + 2 * pad, BOX_H + 2 * pad), (0, 0, 0, 0))
    col = WHITE if lit else GOLD
    glow_m = Image.new("L", out.size, 0)
    ImageDraw.Draw(glow_m).rounded_rectangle([pad, pad, pad + BOX_W, pad + BOX_H], BOX_H // 2, outline=255, width=8)
    out.alpha_composite(solid(out.size, col, glow_m.filter(ImageFilter.GaussianBlur(16)).point(
        lambda v: int(v * (1.0 if lit else 0.5)))))
    body = gradient((BOX_W, BOX_H), [(0, (48, 32, 60)), (1, (20, 12, 28))]).convert("RGBA")
    body.putalpha(rounded_mask(BOX_W, BOX_H, BOX_H // 2).point(lambda v: int(v * 0.94)))
    out.alpha_composite(body, dest=(pad, pad))
    d = ImageDraw.Draw(out)
    d.rounded_rectangle([pad, pad, pad + BOX_W, pad + BOX_H], BOX_H // 2, outline=col + (255,), width=3)
    ax, ay = pad + 70, pad + BOX_H // 2
    ring_img = gradient((92, 92), [(0, (255, 70, 130)), (1, (255, 170, 60))]).convert("RGBA")
    ring_m = Image.new("L", (92, 92), 0)
    ImageDraw.Draw(ring_m).ellipse([0, 0, 91, 91], fill=255)
    ring_img.putalpha(ring_m)
    out.alpha_composite(ring_img, dest=(ax - 46, ay - 46))
    d.ellipse([ax - 39, ay - 39, ax + 39, ay + 39], fill=(34, 24, 44, 255))
    d.ellipse([ax - 13, ay - 25, ax + 13, ay + 1], fill=(190, 180, 200, 255))
    d.pieslice([ax - 27, ay + 4, ax + 27, ay + 52], 180, 360, fill=(190, 180, 200, 255))
    return out


@lru_cache(None)
def box_text(text, kind):
    if kind == "typed":
        return make_text(text, font(APTOS_BLACK, 56), fill=WHITE)
    if kind == "placeholder":
        return make_text(text, font(os.path.expanduser("~/Library/Fonts/Aptos-SemiBold.ttf"), 44), fill=(150, 138, 165))
    return make_text(text, font(APTOS_BLACK, 44), fill=GOLD if kind == "post_on" else (120, 108, 135))


def comment_box_offset(t):
    """Horizontal slide of the comment box: in, out for the follow part, back in for the ending."""
    if t < T.T_FOLLOW:
        return 0.0
    if t < T.T_END or not T.SETTINGS.get("repeat_cta", True):
        return -1150 * in_out(prog(t, T.T_FOLLOW, 0.4))
    return 1150 * (1 - out_cubic(prog(t, T.T_END, 0.45)))


def draw_comment(canvas, t):
    if T.MODE != "comment" or t < T.T_CTA + 0.1:
        return
    dx = comment_box_offset(t)
    if dx <= -1100:
        return
    p = prog(t, T.T_CTA + 0.15, 0.4)
    y = BOX_Y + 60 * (1 - out_cubic(p))
    a = clamp(p * 2.5)
    lit = decay(t, T.T_POST, 5)
    place(canvas, comment_box_sprite(False), 540 + dx, y, alpha=a)
    if lit > 0.02:
        place(canvas, comment_box_sprite(True), 540 + dx, y, alpha=a * lit)

    kw = T.KEYWORD
    ending = t >= T.T_END
    if ending:
        shown, text_a, text_dy = kw, 1.0, 0
    else:
        n = 0 if t < T.T_KW else min(len(kw), int((t - T.T_KW) / T.TYPE_STEP) + 1)
        shown = kw[:n]
        fly = prog(t, T.T_POST + 0.12, 0.35)
        text_a, text_dy = 1 - fly, -70 * out_cubic(fly)
        if fly >= 1:
            shown = ""
    if shown:
        spr = box_text(shown, "typed")
        composite(canvas, spr, TEXT_X + dx, y + text_dy - spr.height / 2, alpha=a * text_a)
        caret_x = TEXT_X + dx + spr.width + 10
    else:
        spr = box_text("Add a comment...", "placeholder")
        composite(canvas, spr, TEXT_X + dx, y - spr.height / 2, alpha=a * 0.9)
        caret_x = TEXT_X + dx - 6
    typing = T.T_KW <= t < T.T_KW + len(kw) * T.TYPE_STEP + 0.1
    if (typing or (t * 2) % 1 < 0.55) and (shown or t < T.T_KW) and text_a > 0.5:
        ImageDraw.Draw(canvas).rectangle([caret_x, y - 30, caret_x + 4, y + 30], fill=(255, 255, 255, int(255 * a)))

    has_text = bool(shown) or ending
    pop = 1.0 + 0.3 * decay(t, T.T_POST, 9) + (0.06 * beat_env(t) if ending else 0)
    place(canvas, box_text("Post", "post_on" if has_text else "post_off"), POST_X + dx, y, scale=pop, alpha=a)

    age = t - T.T_POST
    if 0 <= age < 1.1 and not ending:
        for k in range(6):
            q = prog(age, k * 0.05, 0.9)
            if 0 < q < 1:
                place(canvas, heart_sprite(), POST_X + 40 * math.sin(k * 2.3 + age * 5) + (k - 2.5) * 14,
                      y - 30 - 260 * out_cubic(q), scale=0.38 * out_back(prog(q, 0, 0.3)), alpha=1 - q)


def draw_dm(canvas, t):
    if T.MODE != "comment" or t < T.T_DM:
        return
    dx = comment_box_offset(t) if t < T.T_END else -1200
    age = t - T.T_DM
    if age < PLANE_FLIGHT + 0.3:
        for k in range(8):
            q = clamp((age - k * 0.025) / PLANE_FLIGHT)
            if q <= 0:
                continue
            x = lerp(POST_X, 1010, q)
            y = lerp(BOX_Y, 130, q) - 260 * math.sin(math.pi * q)
            if k == 0:
                dq = 0.02
                x2, y2 = lerp(POST_X, 1010, q + dq), lerp(BOX_Y, 130, q + dq) - 260 * math.sin(math.pi * (q + dq))
                ang = -math.degrees(math.atan2(y2 - y, x2 - x))
                place(canvas, plane_sprite(), x, y, scale=1 - 0.4 * q, rot=ang, alpha=1 - prog(q, 0.85, 0.15))
            else:
                place(canvas, soft_dot(7, GOLD), x, y, alpha=(1 - k / 8) * 0.7 * (1 - q))
    if dx <= -1100:
        return
    p = prog(t, T.T_DM + 0.1, 0.4)
    place(canvas, dm_chip(), 540 + dx, 1312, scale=out_back(p), alpha=clamp(p * 3))


@lru_cache(None)
def plane_sprite():
    pad = 30
    w, h = 120, 100
    m = Image.new("L", (w + 2 * pad, h + 2 * pad), 0)
    d = ImageDraw.Draw(m)
    d.polygon([(pad, pad + 44), (pad + w, pad + h / 2), (pad + 30, pad + 58)], fill=255)
    d.polygon([(pad + 30, pad + 58), (pad + w, pad + h / 2), (pad + 44, pad + h)], fill=200)
    out = Image.new("RGBA", m.size, (0, 0, 0, 0))
    out.alpha_composite(solid(m.size, GOLD, m.filter(ImageFilter.GaussianBlur(12)).point(lambda v: int(v * 0.9))))
    out.alpha_composite(solid(m.size, WHITE, m))
    return out


@lru_cache(None)
def dm_chip():
    return pill("LINK IN DM", 42, ((0, (255, 60, 120)), (1, (255, 140, 70))), 92, dot=True)


@lru_cache(None)
def follow_sprite(following):
    w, h = 600, 134
    pad = 40
    out = Image.new("RGBA", (w + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    m = rounded_mask(w, h, h // 2)
    glow_m = Image.new("L", out.size, 0)
    glow_m.paste(m, (pad, pad))
    col = GOLD if following else PINK
    out.alpha_composite(solid(out.size, col, glow_m.filter(ImageFilter.GaussianBlur(20)).point(lambda v: int(v * 0.7))))
    if following:
        body = gradient((w, h), [(0, (48, 32, 60)), (1, (20, 12, 28))]).convert("RGBA")
    else:
        body = gradient((w, h), [(0, (255, 72, 120)), (1, (255, 140, 60))], horizontal=True).convert("RGBA")
    body.putalpha(m)
    out.alpha_composite(body, dest=(pad, pad))
    d = ImageDraw.Draw(out)
    if following:
        d.rounded_rectangle([pad, pad, pad + w, pad + h], h // 2, outline=GOLD + (255,), width=4)
    label = make_text("FOLLOWING" if following else "FOLLOW", font(AVENIR, 62, HEAVY), fill=WHITE, tracking=3)
    lx = pad + (w - label.width) / 2 + (30 if following else 0)
    out.alpha_composite(label, dest=(int(lx), pad + (h - label.height) // 2))
    if following:
        cx, cy = int(lx) - 44, pad + h // 2
        d.line([(cx - 18, cy), (cx - 4, cy + 15), (cx + 20, cy - 16)], fill=GOLD + (255,), width=9, joint="curve")
    return out


def draw_follow(canvas, t):
    if T.MODE != "comment" or not (T.T_FOLLOW <= t < T.T_END + 0.5):
        return
    dx = 1150 * (1 - out_cubic(prog(t, T.T_FOLLOW + 0.1, 0.45))) - 1150 * in_out(prog(t, T.T_END, 0.4))
    y = 1180
    tap = T.T_TAP
    following = t >= tap + 0.08
    sc = 1.0
    if tap <= t < tap + 0.08:
        sc = 0.92
    elif following:
        sc = 0.92 + 0.08 * out_back(prog(t, tap + 0.08, 0.3))
    place(canvas, follow_sprite(following), 540 + dx, y, scale=sc)
    tx, ty = 540 + 150 + dx, y + 10
    q = prog(t, tap - 0.45, 0.4)
    if 0 < q and t < tap + 0.35:
        fx, fy = lerp(820, tx, out_cubic(q)), lerp(1460, ty, out_cubic(q))
        press = 0.75 if tap <= t else 1.0
        place(canvas, soft_dot(46, WHITE), fx, fy, scale=press, alpha=0.75 * (1 - prog(t, tap + 0.1, 0.25)))
    k = prog(t, tap, 0.5)
    if 0 < k < 1:
        place(canvas, ring(240, 6), tx, ty, scale=0.3 + 1.6 * out_cubic(k), alpha=0.8 * (1 - k))


def draw_code(canvas, t):
    if T.MODE != "code" or t < T.T_CODE + 0.15:
        return
    p0 = prog(t, T.T_CODE + 0.2, 0.4)
    label = code_label()
    place(canvas, label, 540, 1062 + 30 * (1 - out_cubic(p0)), alpha=clamp(p0 * 2))
    tile_h = 204
    n = len(T.CODE)
    fit = min(1.0, 940 / (n * 194))
    for i, digit in enumerate(T.CODE):
        x = 540 + (i - (n - 1) / 2) * 194 * fit
        y = 1212
        tp_in = prog(t, T.T_CODE + 0.25 + i * 0.07, 0.45)
        if tp_in <= 0:
            continue
        sc = out_back(tp_in) * fit
        lock = T.T_LOCKS[i]
        place(canvas, tile_sprite(False), x, y, scale=sc, alpha=clamp(tp_in * 3))
        lit = decay(t, lock, 5)
        if lit > 0.02:
            place(canvas, tile_sprite(True), x, y, scale=sc, alpha=lit)
        layer = Image.new("RGBA", (168, tile_h - 16), (0, 0, 0, 0))
        target = T.code_target(digit)
        if t < lock:
            start = T.T_CODE + 0.3
            total = 30 + target
            rpos = total * out_cubic(prog(t, start, lock - start))
            d0 = int(rpos) % 10
            frac = rpos - int(rpos)
            for d, off in ((d0, frac), ((d0 + 1) % 10, frac - 1)):
                spr = digit_sprite(str(d))
                layer.alpha_composite(spr, dest=(int(84 - spr.anchor[0]), int(layer.height / 2 - spr.anchor[1] + off * tile_h * 0.9)))
            layer.putalpha(layer.getchannel("A").point(lambda v: int(v * 0.8)))
            place(canvas, layer, x, y, scale=sc)
        else:
            q = prog(t, lock, 0.25)
            place(canvas, digit_sprite(digit), x, y, scale=(1.3 - 0.3 * out_back(q)) * fit)
            age = t - lock
            if age < 0.5:
                for spk in LOCK_SPARKS[i]:
                    dist = spk["sp"] * (1 - math.exp(-6 * age)) / 6 * 4
                    place(canvas, soft_dot(6, GOLD), x + math.cos(spk["ang"]) * (90 + dist),
                          y + math.sin(spk["ang"]) * (110 + dist), alpha=1 - age / 0.5)
    final = T.T_LOCKS[-1]
    q = prog(t, final + 0.05, 0.5)
    if 0 < q < 1:
        place(canvas, ring(400, 6), 540, 1212, scale=lerp(1.2, 2.6, out_cubic(q)), alpha=0.6 * (1 - q))


@lru_cache(None)
def code_label():
    return make_text("USE CODE", font(APTOS_BLACK, 40), fill=GOLD, tracking=12, glow=((0, 0, 0), 10, 0.7))


@lru_cache(None)
def digit_sprite(d):
    return make_text(d, font(AVENIR, 140, HEAVY), fill=WHITE, glow=((255, 200, 120), 14, 0.5))


def draw_play(canvas, t, cs):
    if T.MODE != "code" or t < T.T_PLAY:
        return
    s, cx, cy = cs
    p = prog(t, T.T_PLAY, 0.4)
    k = ((t - T.T_PLAY) % 0.9) / 0.9
    place(canvas, ring(240, 6), cx, cy, scale=0.75 + 0.6 * k, alpha=(1 - k) * 0.7 * clamp(p * 2))
    place(canvas, play_sprite(), cx, cy, scale=out_back(p) * (1 + 0.04 * beat_env(t)), alpha=clamp(p * 3))


def draw_stamp(canvas, t, cs):
    if t < T.T_STAMP:
        return
    s, cx, cy = cs
    p = prog(t, T.T_STAMP, 0.14)
    place(canvas, stamp_sprite(), cx, cy + CARD_H * s * 0.36, scale=lerp(2.4, 1.0, out_cubic(p)),
          alpha=clamp(p * 2), rot=-7)


def draw_captions(canvas, t):
    for start, end, words in CHUNKS:
        if not (start <= t < end):
            continue
        enter = out_cubic(prog(t, start, 0.14))
        leave = prog(t, end - 0.08, 0.08)
        lines, cur, cur_w = [], [], 0
        for w in words:
            ww = CAP_FONT.getlength(w["text"])
            if cur and cur_w + CAP_SPACE + ww > CAP_MAX_W:
                lines.append((cur, cur_w))
                cur, cur_w = [], 0
            cur_w += (CAP_SPACE if cur else 0) + ww
            cur.append((w, ww))
        lines.append((cur, cur_w))
        top = CAP_CY - (len(lines) - 1) * CAP_LINE_H / 2
        for li, (line, lw) in enumerate(lines):
            x = 540 - lw / 2
            y = top + li * CAP_LINE_H + 26 * (1 - enter)
            for w, ww in line:
                active = w["start"] <= t < w["end"] + 0.04
                spoken = t >= w["start"]
                color = GOLD if active or (spoken and w["key"] in T.EMPHASIS) else WHITE
                spr = word_sprite(w["text"], color)
                pop = 1.0
                if active:
                    pop = 1.10 - 0.06 * out_cubic(prog(t, w["start"], 0.16))
                a = (1.0 if spoken else 0.42) * enter * (1 - leave)
                place(canvas, spr, x + ww / 2, y, scale=pop, alpha=a)
                x += ww + CAP_SPACE


# ---------- post ----------

def make_vignette():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    d = np.hypot((xx - W / 2) / (W * 0.62), (yy - H / 2) / (H * 0.58))
    return np.clip(1 - 0.55 * d ** 2.2, 0.3, 1)[..., None].astype(np.float32)


VIGNETTE = None
GRAIN = None

LEAKS = [(0.12, 1.1, 0.30, (255, 120, 60)), (T.T_NAME - 0.05, 1.2, 0.18, (255, 170, 70)),
         (T.T_CTA - 0.1, 1.0, 0.25, (255, 70, 150)), (T.T_END, 1.1, 0.35, (255, 120, 80))]


def leak_layer(t):
    out = None
    for t0, dur, yrel, col in LEAKS:
        p = (t - t0) / dur
        if not 0 <= p <= 1:
            continue
        env = math.sin(math.pi * p) * 0.6
        sw, sh = W // 4, H // 4
        yy, xx = np.mgrid[0:sh, 0:sw].astype(np.float32)
        cx = lerp(-0.4, 1.4, p) * sw
        cy = yrel * sh
        g = np.exp(-(((xx - cx) / (sw * 0.45)) ** 2 + ((yy - cy) / (sh * 0.35)) ** 2))
        layer = g[..., None] * (np.array(col, np.float32) / 255) * env
        out = layer if out is None else out + layer
    if out is None:
        return None
    return np.repeat(np.repeat(out, 4, 0), 4, 1)


def post(canvas, ui, t, frame):
    arr = np.asarray(canvas.convert("RGB"), dtype=np.float32) / 255
    arr *= VIGNETTE
    # UI sits above the vignette so text keeps full brightness
    u = np.asarray(ui, dtype=np.float32) / 255
    a = u[..., 3:4]
    arr = arr * (1 - a) + u[..., :3] * a
    leak = leak_layer(t)
    if leak is not None:
        arr = 1 - (1 - arr) * (1 - np.clip(leak, 0, 1))
    flash = (0.9 * decay(t, T.T_JIHAAN, 7) + 0.65 * decay(t, T.T_NAME, 9) + 0.35 * decay(t, T.T_STAMP, 12)
             + sum(0.22 * decay(t, c, 14) for c in T.T_CUTS) + 0.3 * math.exp(-((t - T.T_MYSTERY) / 0.06) ** 2))
    if flash > 0.003:
        arr = arr + (1 - arr) * min(1, flash)
    fade = clamp(t / 0.25) * (1 - prog(t, T.T_FADE, T.DURATION - T.T_FADE - 0.05))
    arr *= fade
    arr += GRAIN[frame % len(GRAIN)]
    out = (np.clip(arr, 0, 1) * 255).astype(np.uint8)
    amp = 16 * decay(t, T.T_NAME, 7) + 10 * decay(t, T.T_STAMP, 9) + 6 * decay(t, T.T_LAND, 10)
    if amp > 0.5:
        jr = random.Random(frame * 7)
        out = np.roll(out, (int(jr.uniform(-amp, amp)), int(jr.uniform(-amp, amp))), (0, 1))
    return out


def render_frame(fg, bg, t, frame):
    dark = 0.62
    if T.MYSTERY:
        dark = lerp(dark, 0.38, out_cubic(prog(t, T.T_MYSTERY, 0.4)) * (1 - prog(t, T.T_JIHAAN, 0.2)))
    dark *= lerp(1, 0.8, prog(t, T.T_SHRINK, 0.5))
    canvas = Image.fromarray((bg.astype(np.float32) * dark).astype(np.uint8)).convert("RGBA")
    draw_bokeh(canvas, t)
    draw_rays(canvas, t)
    cs = draw_card(canvas, fg, t)
    ui = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    draw_question(ui, t, cs)
    draw_hearts(ui, t)
    draw_viral_sticker(ui, t, cs)
    draw_play(ui, t, cs)
    draw_stamp(ui, t, cs)
    draw_viral_pill(ui, t)
    draw_typed(ui, t, frame)
    draw_name(ui, t)
    draw_sparks(ui, t)
    draw_headline(ui, t)
    draw_code(ui, t)
    draw_comment(ui, t)
    draw_dm(ui, t)
    draw_follow(ui, t)
    draw_captions(ui, t)
    return post(canvas, ui, t, frame)


# ---------- io ----------

def prepare_clips(tmp):
    fg_path, bg_path = os.path.join(tmp, "fg.mp4"), os.path.join(tmp, "bg.mp4")
    args, chains = ["ffmpeg", "-v", "error", "-y"], []
    for i, (a, b, path, src, crop, is_image, speed) in enumerate(T.EDIT):
        if is_image:
            args += ["-loop", "1", "-framerate", str(FPS), "-t", f"{b - a + 0.3:.3f}", "-i", path]
        else:
            args += ["-ss", f"{src:.3f}", "-t", f"{(b - a) / speed + 0.3:.3f}", "-i", path]
        cw, ch, cx, cy = crop
        frames = round(b * FPS) - round(a * FPS)
        chains.append(f"[{i}:v]setpts={speed:.4f}*(PTS-STARTPTS),fps={FPS},trim=end_frame={frames},setpts=PTS-STARTPTS,"
                      f"crop={cw}:{ch}:{cx}:{cy},scale={FG_W}:{FG_H}:force_original_aspect_ratio=increase:"
                      f"flags=lanczos,crop={FG_W}:{FG_H},eq=contrast=1.06:saturation=1.15,setsar=1,"
                      f"format=yuv420p[v{i}]")
    n = len(T.EDIT)
    chains.append("".join(f"[v{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=0,split[fg][b0]")
    chains.append(f"[b0]scale=-2:480,crop=270:480,gblur=sigma=9,scale={W}:{H}:flags=bicubic,"
                  f"eq=saturation=1.35[bg]")
    args += ["-filter_complex", ";".join(chains)]
    enc = ["-c:v", "libx264", "-crf", "12", "-preset", "veryfast", "-pix_fmt", "yuv420p"]
    args += ["-map", "[fg]", *enc, fg_path, "-map", "[bg]", *enc, bg_path]
    subprocess.run(args, check=True)
    return fg_path, bg_path


class Reader:
    def __init__(self, path, w, h):
        self.w, self.h = w, h
        self.p = subprocess.Popen(["ffmpeg", "-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
        self.last = None

    def next(self):
        n = self.w * self.h * 3
        buf = self.p.stdout.read(n)
        if len(buf) == n:
            self.last = np.frombuffer(buf, np.uint8).reshape(self.h, self.w, 3)
        return self.last


def preview_times():
    head = [1.6, (T.T_MYSTERY + T.T_JIHAAN) / 2 + 1.0, T.T_NAME + 0.7, (T.T_CUTS or [T.T_NAME + 2])[0] + 0.5]
    if T.MODE == "code":
        return head + [T.T_CTA + 1.4, T.T_LOCKS[-1] + 0.6, T.T_STAMP + 0.6]
    return head + [T.T_KW + 0.5, T.T_DM + 0.5, T.T_TAP + 0.6, T.T_STAMP + 0.6]


def main(argv=None):
    global VIGNETTE, GRAIN
    ap = argparse.ArgumentParser(description="Render the reel for the files in input/.")
    ap.add_argument("--preview", action="store_true", help="only render a few frames to check the look")
    ap.add_argument("--out", default=T.OUTPUT_PATH)
    args = ap.parse_args(argv)
    os.makedirs(T.OUT_DIR, exist_ok=True)
    os.makedirs(T.WORK_DIR, exist_ok=True)
    print(T.summary(), flush=True)

    VIGNETTE = make_vignette()
    g = np.random.default_rng(3)
    GRAIN = [(g.normal(0, 0.018, (H, W, 1))).astype(np.float32) for _ in range(6)]

    tmp = tempfile.mkdtemp(prefix="reel-", dir=T.WORK_DIR)
    print("preparing clips...", flush=True)
    fg_path, bg_path = prepare_clips(tmp)
    fg_r, bg_r = Reader(fg_path, FG_W, FG_H), Reader(bg_path, W, H)
    total = round(T.DURATION * FPS)

    if args.preview:
        want = sorted({min(total - 1, round(s * FPS)) for s in preview_times()})
        frames = []
        for i in range(want[-1] + 1):
            fg, bg = fg_r.next(), bg_r.next()
            if i in want:
                frames.append(Image.fromarray(render_frame(fg, bg, i / FPS, i)).resize((360, 640), Image.LANCZOS))
        for r in (fg_r, bg_r):
            r.p.kill()
        sheet = Image.new("RGB", (360 * len(frames), 640))
        for k, im in enumerate(frames):
            sheet.paste(im, (360 * k, 0))
        path = os.path.join(T.WORK_DIR, os.path.basename(os.path.normpath(T.INPUT_DIR)) + "-preview.jpg")
        sheet.save(path, quality=90)
        shutil.rmtree(tmp, ignore_errors=True)
        print(path)
        return path

    video_only = os.path.join(tmp, "video.mp4")
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                            "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-crf", "16", "-preset", "medium",
                            "-pix_fmt", "yuv420p", video_only], stdin=subprocess.PIPE)
    for i in range(total):
        frame = render_frame(fg_r.next(), bg_r.next(), i / FPS, i)
        enc.stdin.write(frame.tobytes())
        if i % 60 == 0:
            print(f"frame {i}/{total}", flush=True)
    enc.stdin.close()
    enc.wait()

    import sound
    wav = os.path.join(tmp, "mix.wav")
    sound.build(wav)
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", video_only, "-i", wav, "-map", "0:v", "-map", "1:a",
                    "-c:v", "copy", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", str(T.SR),
                    "-c:a", "aac", "-b:a", "256k", "-shortest", "-movflags", "+faststart", args.out], check=True)
    shutil.rmtree(tmp, ignore_errors=True)
    print(args.out)
    return args.out


if __name__ == "__main__":
    main()
