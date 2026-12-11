"""Romance reel: a short, slowed, warm-graded vertical cut of one clip with timed captions,
a soft synthesized score and an optional voiceover. Used when settings.json has "style": "romance".

The voiceover is optional: without one the cut follows the planned part ends in settings.json;
with one, each script part stretches to where it is spoken.
"""
import itertools
import json
import math
import os
import re
import subprocess
import sys
import wave
from functools import lru_cache

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from scipy import signal

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FOLDER = os.environ["REEL_INPUT"]
JOB = os.path.basename(FOLDER.rstrip("/"))
W, H, FPS, SR = 1080, 1920, 30, 48000
AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
VIDEO_EXT = {".mp4", ".mov", ".webm", ".mkv", ".m4v"}

FONTS = os.path.expanduser("~/Library/Fonts")
SERIF = f"{FONTS}/Aptos-Serif-Bold-Italic.ttf"
SANS = f"{FONTS}/Aptos-ExtraBold.ttf"
WHITE = (255, 255, 255)
BLUSH = (255, 122, 168)
INK = (24, 6, 16)

CAPTION_Y = 1280
CTA_Y = 1470
XFADE = 5
GRADE = ("eq=contrast=1.06:saturation=1.12:gamma=0.97,"
         "colorbalance=rs=0.05:bs=-0.04:rm=0.03:bm=-0.03:rh=0.02:bh=-0.05")


# ---------- job ----------

def files(exts):
    return sorted(os.path.join(FOLDER, f) for f in os.listdir(FOLDER)
                  if not f.startswith(".") and os.path.splitext(f)[1].lower() in exts)


def media_duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                         capture_output=True, text=True).stdout.strip()
    return float(out)


def video_size(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                          "-of", "csv=p=0", path], capture_output=True, text=True).stdout.strip()
    return tuple(int(v) for v in out.split(","))


def parse_script(text):
    text = re.sub(r"\[[^\]]*\]", "\n\n", text)
    return [p for p in (" ".join(p.split()) for p in re.split(r"\n\s*\n", text)) if p]


def speech_segments(path):
    log = subprocess.run(["ffmpeg", "-hide_banner", "-i", path, "-af", "silencedetect=noise=-35dB:d=0.25",
                          "-f", "null", "-"], capture_output=True, text=True).stderr
    starts = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", log)]
    ends = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", log)]
    segs, cur = [], 0.0
    for i, s in enumerate(starts):
        if s - cur > 0.05:
            segs.append([cur, s])
        if i >= len(ends):
            return segs
        cur = ends[i]
    dur = media_duration(path)
    if dur - cur > 0.05:
        segs.append([cur, dur])
    return segs


def group_segments(segs, texts):
    """Split speech segments into one group per script part, choosing the pauses that best
    match each part's share of the script's letters."""
    n = len(texts)
    if len(segs) < n:
        a, b = (segs[0][0], segs[-1][1]) if segs else (0.0, 1.0)
        step = (b - a) / n
        return [(a + k * step, a + (k + 1) * step) for k in range(n)]
    share = np.array([len(t) for t in texts], float)
    share /= share.sum()
    span = segs[-1][1] - segs[0][0]
    best = None
    for cuts in itertools.combinations(range(1, len(segs)), n - 1):
        bounds = [0, *cuts, len(segs)]
        groups = [(segs[bounds[k]][0], segs[bounds[k + 1] - 1][1]) for k in range(n)]
        cost = sum(abs((b - a) / span - sh) for (a, b), sh in zip(groups, share))
        if best is None or cost < best[0]:
            best = (cost, groups)
    return best[1]


def tighten_pauses(path, out, max_pause=0.32):
    """Shorten every pause in the voiceover to at most max_pause seconds."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    v = np.frombuffer(raw, np.float32)
    keep, cur, fade = [], 0, int(0.02 * SR)
    for a, b in zip(*[iter([0.0] + [x for seg in speech_segments(path) for x in seg] + [len(v) / SR])] * 2):
        if b - a > max_pause:
            cut_from, cut_to = int((a + max_pause / 2) * SR), int((b - max_pause / 2) * SR)
            piece = v[cur:cut_from].copy()
            piece[-fade:] *= np.linspace(1, 0, min(fade, len(piece)))[-len(piece[-fade:]):]
            keep.append(piece)
            cur = cut_to
    tail = v[cur:].copy()
    tail[:fade] *= np.linspace(0, 1, min(fade, len(tail)))
    keep.append(tail)
    tight = np.concatenate(keep)
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(tight, -1, 1) * 32767).astype(np.int16).tobytes())
    return out


def load_job():
    settings = json.load(open(os.path.join(FOLDER, "settings.json")))
    clips = files(VIDEO_EXT)
    if len(clips) != 1:
        sys.exit(f"  romance needs exactly one video clip in the folder, found {len(clips)}")
    voices = files(AUDIO_EXT)
    texts = parse_script(open(os.path.join(FOLDER, "script.txt")).read())
    parts = settings["parts"]
    if len(texts) != len(parts):
        sys.exit(f"  script.txt has {len(texts)} parts but settings.json plans {len(parts)}")

    if voices:
        work = os.path.join(ROOT, ".work", JOB)
        os.makedirs(work, exist_ok=True)
        voices = [tighten_pauses(voices[0], os.path.join(work, "voice.wav"), settings.get("max_pause", 0.32))]
        spoken = group_segments(speech_segments(voices[0]), texts)
        starts = [0.0] + [max(0.0, s - 0.12) for s, _ in spoken[1:]]
        total = spoken[-1][1] + 0.9
    else:
        ends = [p["end"] for p in parts]
        starts = [0.0] + ends[:-1]
        total = ends[-1]
        spoken = [(s + 0.2, e - 0.35) for s, e in zip(starts, ends)]
    spans = list(zip(starts, starts[1:] + [total]))
    return dict(settings=settings, clip=clips[0], voice=voices[0] if voices else None, texts=texts,
                spans=spans, spoken=spoken, total=total, frames=round(total * FPS))


# ---------- edit ----------

def build_shots(job):
    """Each part's shots share its time in proportion to their source length, so a part plays at one speed."""
    shots, frame = [], 0
    for (t0, t1), part in zip(job["spans"], job["settings"]["parts"]):
        src = part["shots"]
        total_src = sum(b - a for a, b, _ in src)
        part_end = round(t1 * FPS)
        acc = t0 * FPS
        for k, (a, b, cx) in enumerate(src):
            acc += (b - a) / total_src * (t1 - t0) * FPS
            end = part_end if k == len(src) - 1 else round(acc)
            shots.append(dict(a=a, b=b, cx=cx, f0=frame, n=end - frame))
            frame = end
    return shots


def read_shot(clip, shot, size):
    sw, sh = size
    cw = int(sh * 9 / 16) // 2 * 2
    x = int(min(max(shot["cx"] * sw - cw / 2, 0), sw - cw))
    out_secs = shot["n"] / FPS
    stretch = out_secs / (shot["b"] - shot["a"])
    vf = (f"setpts={stretch:.5f}*PTS,framerate=fps={FPS},crop={cw}:{sh}:{x}:0,"
          f"scale={W}:{H}:flags=lanczos,{GRADE}")
    raw = subprocess.run(["ffmpeg", "-v", "error", "-ss", f"{shot['a']:.3f}", "-t", f"{shot['b'] - shot['a'] + 0.3:.3f}",
                          "-i", clip, "-an", "-vf", vf, "-frames:v", str(shot["n"]), "-f", "rawvideo",
                          "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
    frames = np.frombuffer(raw, np.uint8).reshape(-1, H, W, 3)
    if len(frames) < shot["n"]:
        frames = np.concatenate([frames, np.repeat(frames[-1:], shot["n"] - len(frames), 0)])
    return frames


def ease(x):
    x = min(max(x, 0.0), 1.0)
    return x * x * (3 - 2 * x)


def push(frame, p, zoom_in):
    z = 1.0 + 0.07 * (ease(p) if zoom_in else 1 - ease(p))
    cx, cy = W / 2, H * 0.42
    m = np.float32([[z, 0, (1 - z) * cx], [0, z, (1 - z) * cy]])
    return cv2.warpAffine(frame, m, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)


@lru_cache(None)
def vignette():
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    r = np.hypot((xx - W / 2) / (W / 2), (yy - H * 0.45) / (H / 2))
    return (1 - 0.42 * np.clip(r / 1.25, 0, 1) ** 2.4)[..., None]


@lru_cache(None)
def grain_tiles():
    rng = np.random.default_rng(3)
    return [cv2.GaussianBlur(rng.normal(0, 5.5, (H, W)).astype(np.float32), (0, 0), 0.7)[..., None] for _ in range(6)]


def bloom(img, k=0.2):
    small = cv2.resize(img, (W // 4, H // 4), interpolation=cv2.INTER_AREA)
    glow = cv2.resize(cv2.GaussianBlur(small, (0, 0), 9), (W, H), interpolation=cv2.INTER_LINEAR)
    glow = np.clip(glow - 120, 0, None) * (255 / 135)
    return 255 - (255 - img) * (255 - glow * k) / 255


def light_leak(img, p):
    """A warm glow sweeping left to right; p runs 0..1."""
    yy, xx = np.ogrid[0:H, 0:W]
    cx = -300 + p * (W + 600)
    d = ((xx - cx) / 520.0) ** 2 + ((yy - H * 0.35) / 900.0) ** 2
    m = (np.exp(-d) * math.sin(math.pi * p)).astype(np.float32)[..., None]
    return np.minimum(255, img + m * np.float32([255, 150, 110]) * 0.85)


# ---------- text ----------

def text_sprite(words, size, path, colors, glow=None, stroke=3):
    f = ImageFont.truetype(path, size)
    space = f.getlength(" ")
    widths = [f.getlength(w) for w in words]
    asc, desc = f.getmetrics()
    pad = int(size * 0.5)
    sw, sh = int(sum(widths) + space * (len(words) - 1) + 2 * pad), asc + desc + 2 * pad

    def mask(stroke_w, only=None):
        m = Image.new("L", (sw, sh), 0)
        d = ImageDraw.Draw(m)
        x = pad
        for i, (w, wd) in enumerate(zip(words, widths)):
            if only is None or i == only:
                d.text((x, pad), w, font=f, fill=255, stroke_width=stroke_w, stroke_fill=255)
            x += wd + space
        return m

    outline = mask(stroke)
    out = Image.new("RGBA", (sw, sh), (0, 0, 0, 0))
    shadow = outline.filter(ImageFilter.GaussianBlur(size * 0.12)).point(lambda v: int(v * 0.8))
    layer = Image.new("RGBA", (sw, sh), INK + (0,))
    layer.putalpha(shadow)
    out.alpha_composite(layer, dest=(0, int(size * 0.06)), source=(0, 0, sw, sh - int(size * 0.06)))
    if glow:
        g = outline.filter(ImageFilter.GaussianBlur(size * 0.3)).point(lambda v: min(255, int(v * glow[1])))
        layer = Image.new("RGBA", (sw, sh), glow[0] + (0,))
        layer.putalpha(g)
        out.alpha_composite(layer)
    if stroke:
        layer = Image.new("RGBA", (sw, sh), INK + (0,))
        layer.putalpha(outline.point(lambda v: int(v * 0.85)))
        out.alpha_composite(layer)
    for i, c in enumerate(colors):
        layer = Image.new("RGBA", (sw, sh), c + (0,))
        layer.putalpha(mask(0, i))
        out.alpha_composite(layer)
    return out.crop(out.getbbox())


def heart(size, color):
    s = size * 4
    t = np.linspace(0, 2 * np.pi, 200)
    x = 16 * np.sin(t) ** 3
    y = -(13 * np.cos(t) - 5 * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t))
    pts = list(zip((x / 34 + 0.5) * s, (y / 34 + 0.47) * s))
    m = Image.new("L", (s, s), 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    img = Image.new("RGBA", (s, s), color + (0,))
    img.putalpha(m)
    return img.resize((size, size), Image.LANCZOS)


def cta_pill(keyword):
    f = ImageFont.truetype(SANS, 60)
    label, word = "Comment ", keyword
    hw = 64
    tw = f.getlength(label) + f.getlength(word)
    pw, ph = int(hw + 22 + tw + 92), 124
    pad = 40
    img = Image.new("RGBA", (pw + 2 * pad, ph + 2 * pad), (0, 0, 0, 0))
    m = Image.new("L", img.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((pad, pad, pad + pw, pad + ph), ph // 2, fill=255)
    shadow = Image.new("RGBA", img.size, INK + (0,))
    shadow.putalpha(m.filter(ImageFilter.GaussianBlur(16)).point(lambda v: int(v * 0.6)))
    img.alpha_composite(shadow, dest=(0, 8), source=(0, 0, img.width, img.height - 8))
    body = Image.new("RGBA", img.size, (255, 255, 255, 0))
    body.putalpha(m.point(lambda v: int(v * 0.96)))
    img.alpha_composite(body)
    img.alpha_composite(heart(hw, BLUSH), dest=(pad + 46, pad + (ph - hw) // 2 + 2))
    d = ImageDraw.Draw(img)
    x = pad + 46 + hw + 22
    asc, desc = f.getmetrics()
    y = pad + (ph - asc - desc) // 2 + 4
    d.text((x, y), label, font=f, fill=INK)
    d.text((x + f.getlength(label), y), word, font=f, fill=(232, 60, 120))
    return img


def to_np(img):
    a = np.asarray(img, np.float32)
    return a[..., :3], a[..., 3:] / 255.0


def blit(frame, sprite, cx, cy, alpha=1.0, scale=1.0):
    if alpha <= 0.01:
        return
    if abs(scale - 1) > 0.002:
        sprite = sprite.resize((max(1, round(sprite.width * scale)), max(1, round(sprite.height * scale))),
                               Image.BICUBIC)
    rgb, a = to_np(sprite)
    a = a * alpha
    x, y = int(round(cx - sprite.width / 2)), int(round(cy - sprite.height / 2))
    l, t, r, b = max(0, x), max(0, y), min(W, x + sprite.width), min(H, y + sprite.height)
    if r <= l or b <= t:
        return
    rgb, a = rgb[t - y:b - y, l - x:r - x], a[t - y:b - y, l - x:r - x]
    frame[t:b, l:r] = frame[t:b, l:r] * (1 - a) + rgb * a


def out_back(x, s=1.7):
    x = min(max(x, 0.0), 1.0) - 1
    return 1 + x * x * ((s + 1) * x + s)


def chunk(text, max_words=3):
    """Caption chunks of up to three words, breaking after punctuation."""
    words, out, cur = text.split(), [], []
    for w in words:
        cur.append(w)
        if len(cur) == max_words or re.search(r"[,.?!…]$", w):
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    return out


def caption_track(job):
    s = job["settings"]
    highlight = {w.lower() for w in s.get("emphasis", [])} | {s.get("keyword", "").lower()}
    track = []
    for i, (text, (a, b)) in enumerate(zip(job["texts"], job["spoken"])):
        if i == 0 and s.get("hook"):
            continue
        chunks = chunk(text)
        weights = np.array([sum(len(w) for w in c) + 3 for c in chunks], float)
        t = a
        for c, wgt in zip(chunks, weights):
            d = (b - a) * wgt / weights.sum()
            colors = [BLUSH if re.sub(r"\W", "", w).lower() in highlight else WHITE for w in c]
            track.append(dict(t0=t, t1=t + d, part=i, words=[re.sub(r"\W", "", w).lower() for w in c], sprite=text_sprite([w.rstrip("…") or w for w in c], 84, SANS, colors)))
            t += d
    for k, cap in enumerate(track):
        nxt = track[k + 1] if k + 1 < len(track) else None
        cap["t1"] = nxt["t0"] if nxt and nxt["part"] == cap["part"] else cap["t1"] + 0.3
    return track


# ---------- picture ----------

def render_frames(job, only=None):
    s = job["settings"]
    shots = build_shots(job)
    size = video_size(job["clip"])
    captions = caption_track(job)
    hook_lines = [text_sprite(line.split(), 104, SERIF, [WHITE if k == 0 else BLUSH] * len(line.split()),
                              glow=(BLUSH, 0.55), stroke=0) for k, line in enumerate(s.get("hook", []))]
    hook_end = job["spans"][0][1] + 0.35
    pill = cta_pill(s.get("keyword", "FOLLOW"))
    keyword = s.get("keyword", "").lower()
    cta_t = next((c["t0"] for c in captions if keyword in c["words"]), job["spoken"][-1][0] + 0.6)
    job["cta_t"] = cta_t
    leak_t = job["spans"][1][0] - 0.12 if len(job["spans"]) > 1 else -9
    tiles = grain_tiles()
    vig = vignette()

    prev_last = None
    for si, shot in enumerate(shots):
        wanted = [i for i in range(shot["n"]) if only is None or shot["f0"] + i in only]
        frames = read_shot(job["clip"], shot, size) if wanted else None
        for i in wanted:
            f = shot["f0"] + i
            t = f / FPS
            img = push(frames[i], i / max(1, shot["n"] - 1), si % 2 == 0).astype(np.float32)
            if prev_last is not None and i < XFADE:
                k = (i + 1) / (XFADE + 1)
                img = img * k + prev_last * (1 - k)
            img = bloom(img)
            if 0 <= t - leak_t < 0.45:
                img = light_leak(img, (t - leak_t) / 0.45)
            img = img * vig + tiles[f % len(tiles)]

            if t < hook_end and hook_lines:
                for k, spr in enumerate(hook_lines):
                    fade = min(1.0, (hook_end - t) / 0.3)
                    blit(img, spr, W / 2, 360 + k * 128 + 20 * (1 - ease(t / 0.6)), alpha=fade)
            for c in captions:
                if c["t0"] <= t < c["t1"]:
                    p = (t - c["t0"]) / 0.16
                    blit(img, c["sprite"], W / 2, CAPTION_Y, alpha=min(1.0, p * 1.6), scale=0.86 + 0.14 * out_back(p))
            if t >= cta_t:
                p = (t - cta_t) / 0.35
                pulse = 1 + 0.025 * math.sin((t - cta_t) * 2 * math.pi * 1.2) * min(1.0, p)
                blit(img, pill, W / 2, CTA_Y, alpha=min(1.0, p * 2), scale=(0.7 + 0.3 * out_back(p)) * pulse)
            yield f, np.clip(img, 0, 255).astype(np.uint8)
        if frames is not None:
            prev_last = push(frames[-1], 1.0, si % 2 == 0).astype(np.float32)
        else:
            prev_last = None


# ---------- sound ----------

NOTE = {"C": 0, "C#": 1, "D": 2, "D#": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "G#": 8, "A": 9, "A#": 10, "B": 11}


def hz(name):
    n, octave = name[:-1], int(name[-1])
    return 440 * 2 ** ((NOTE[n] + 12 * (octave + 1) - 69) / 12)


def secs(d):
    return np.arange(int(d * SR)) / SR


def lowpass(x, f, order=2):
    return signal.sosfilt(signal.butter(order, f, "lowpass", fs=SR, output="sos"), x, axis=0)


def keys(f, d=2.4):
    t = secs(d)
    x = sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t * k) for r, a, k in ((1, 1, 1.6), (2, 0.28, 3), (3, 0.08, 5)))
    return x * np.minimum(1, t / 0.004) * (1 + 0.04 * np.sin(2 * np.pi * 5 * t)) * 0.3


def pad(freqs, d):
    t = secs(d)
    rng = np.random.default_rng(int(freqs[0]))
    x = sum(2 * ((t * f * 2 ** (det / 12) + rng.random()) % 1) - 1 for f in freqs for det in (-0.1, 0, 0.11))
    env = np.minimum(1, t / 0.9) * np.minimum(1, (d - t) / 0.9)
    return lowpass(x / (len(freqs) * 3), 900) * env * 0.4


def thump(f0=55):
    t = secs(0.3)
    f = f0 + 35 * np.exp(-t * 25)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 14)


def swell(d):
    t = secs(d)
    rng = np.random.default_rng(9)
    x = signal.sosfilt(signal.butter(2, 4000, "highpass", fs=SR, output="sos"), rng.standard_normal(len(t)))
    return x * (t / d) ** 3 * 0.35


def chime():
    t = secs(2.0)
    return sum(a * np.sin(2 * np.pi * hz("A5") * r * t) * np.exp(-t * k)
               for r, a, k in ((1, 1, 2.5), (2.76, 0.4, 5), (5.4, 0.2, 9))) * 0.3


def reverb(x, rt=2.6):
    n = int(rt * SR)
    t = np.arange(n) / SR
    rng = np.random.default_rng(4)
    ir = rng.standard_normal((n, 2)) * np.exp(-t * 6.9 / rt)[:, None]
    ir = lowpass(ir, 5000)
    ir /= np.sqrt((ir ** 2).sum(0))
    return np.stack([signal.fftconvolve(x[:, c], ir[:, c])[:len(x)] for c in range(2)], -1)


def score(job, n):
    beat = 60 / 72
    bar = 4 * beat
    chords = [("D2", ["D4", "F#4", "A4", "C#5"]), ("B1", ["B3", "D4", "F#4", "A4"]),
              ("G1", ["G3", "B3", "D4", "F#4"]), ("A1", ["A3", "C#4", "E4", "B4"])]
    arp = [0, 1, 2, 3, 2, 1, 2, 3]
    drop = job["spans"][1][0] if len(job["spans"]) > 1 else 0.0
    music, fx = np.zeros((n, 2)), np.zeros((n, 2))

    def add(b, sig, at, gain=1.0, pan=0.0):
        i = int(at * SR)
        if i >= n:
            return
        sig = np.asarray(sig)
        if i < 0:
            sig, i = sig[-i:], 0
        sig = sig[: n - i]
        a = (pan + 1) * math.pi / 4
        b[i:i + len(sig)] += np.stack([sig * math.cos(a), sig * math.sin(a)], -1) * math.sqrt(2) * gain

    k = 0
    while k * bar < job["total"]:
        root, tones = chords[k % 4]
        t0 = k * bar
        add(music, pad([hz(x) for x in tones], bar + 0.9), t0 - 0.45, 0.8)
        add(music, np.sin(2 * np.pi * hz(root) * secs(bar)) * np.exp(-secs(bar) * 0.6) * 0.35, t0, 1.0)
        for j, idx in enumerate(arp):
            at = t0 + j * beat / 2
            if at >= drop:
                note = tones[idx]
                up = note[:-1] + str(int(note[-1]) + 1)
                add(music, keys(hz(up)), at, 0.75 if j % 2 == 0 else 0.5, pan=-0.3 + 0.6 * (j % 2))
        k += 1

    t = 0.05
    while t < drop - 0.2:
        add(fx, thump(), t, 0.9)
        add(fx, thump(50), t + 0.22, 0.6)
        t += 0.9
    for at in [s for s, _ in job["spans"][1:]]:
        add(fx, swell(0.9), at - 0.9, 1.0, pan=0.2)
    add(fx, chime(), job["cta_t"], 0.8, pan=0.15)
    return music, fx


def mix(job, path):
    n = int((job["total"] + 0.2) * SR)
    music, fx = score(job, n)
    music = music + reverb(music) * 0.35
    fx = fx + reverb(fx, 2.0) * 0.4
    voice = np.zeros((n, 2))
    if job["voice"]:
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", job["voice"], "-ac", "1", "-ar", str(SR),
                              "-af", "highpass=f=75,acompressor=threshold=-20dB:ratio=3:attack=5:release=80",
                              "-f", "f32le", "-"], capture_output=True, check=True).stdout
        v = np.frombuffer(raw, np.float32)[:n]
        v = v / (np.abs(v).max() + 1e-9) * 0.9
        voice[:len(v)] = v[:, None]
        env = signal.sosfiltfilt(signal.butter(1, 5, "lowpass", fs=SR, output="sos"), np.abs(voice[:, 0]))
        duck = 1 - 0.65 * np.clip(env / (np.percentile(env[: len(v)], 95) + 1e-9), 0, 1)
        music = music * duck[:, None]
        fx = fx * (0.5 + 0.5 * duck[:, None])
    out = voice + music * (0.32 if job["voice"] else 0.6) + fx * 0.45
    tail = int(0.35 * SR)
    out[-tail:] *= np.linspace(1, 0, tail)[:, None]
    out = np.tanh(out * 1.1) / np.tanh(1.1)
    out = out / (np.abs(out).max() + 1e-9) * 0.89
    with wave.open(path, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((out * 32767).astype(np.int16).tobytes())


# ---------- main ----------

def preview(job):
    work = os.path.join(ROOT, ".work")
    os.makedirs(work, exist_ok=True)
    picks = set(np.linspace(0, job["frames"] - 1, 15).astype(int).tolist())
    thumbs = [Image.fromarray(img).resize((270, 480)) for _, img in render_frames(job, picks)]
    sheet = Image.new("RGB", (270 * 5, 480 * 3))
    for i, th in enumerate(thumbs):
        sheet.paste(th, ((i % 5) * 270, (i // 5) * 480))
    path = os.path.join(work, f"{JOB}-preview.jpg")
    sheet.save(path, quality=88)
    print(f"  preview: {path}")


def main(argv):
    job = load_job()
    print(f"  {job['total']:.1f}s, voiceover: {os.path.basename(job['voice']) if job['voice'] else 'none yet (music only)'}")
    if "--preview" in argv:
        return preview(job)
    work = os.path.join(ROOT, ".work", JOB)
    os.makedirs(work, exist_ok=True)
    video_only = os.path.join(work, "video.mp4")
    audio = os.path.join(work, "mix.wav")
    enc = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
                            "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-crf", "16", "-preset", "medium",
                            "-pix_fmt", "yuv420p", video_only], stdin=subprocess.PIPE)
    for f, img in render_frames(job):
        enc.stdin.write(img.tobytes())
        if f % 60 == 0:
            print(f"  frame {f}/{job['frames']}", flush=True)
    enc.stdin.close()
    enc.wait()
    mix(job, audio)
    out = os.path.join(ROOT, "output", job["settings"].get("output", JOB))
    out = out if out.endswith(".mp4") else out + ".mp4"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", video_only, "-i", audio, "-c:v", "copy",
                    "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", str(SR), "-c:a", "aac", "-b:a", "256k",
                    "-shortest", "-movflags", "+faststart", out], check=True)
    print(f"  done: {out}")


if __name__ == "__main__":
    main(sys.argv[1:])
