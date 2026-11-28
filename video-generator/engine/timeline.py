"""The current job: files in input/, voice timing, and the cue sheet derived from them."""
import glob
import json
import os
import re
import subprocess

import numpy as np

ENGINE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(ENGINE)
INPUT_DIR = os.environ.get("REEL_INPUT", os.path.join(ROOT, "input"))
OUT_DIR = os.path.join(ROOT, "output")
WORK_DIR = os.path.join(ROOT, ".work")

AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"}
VIDEO_EXT = {".mp4", ".mov", ".webm", ".mkv", ".m4v", ".avi"}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp"}

FPS = 30
W, H = 1080, 1920
SR = 48000
BPM = 120
BEAT = 60 / BPM
TYPE_STEP = 0.08
T_LAND = 0.55
BASE_EMPHASIS = {"VIRAL", "BIO", "LINK", "CODE", "POORA", "MISS", "KAUN"}
PARTS = "hook, question, reveal, want-to-see, bio link, code, outro"


class JobError(Exception):
    pass


# ---------- helpers ----------

def _files(exts):
    return sorted(p for p in glob.glob(os.path.join(INPUT_DIR, "*")) if os.path.splitext(p)[1].lower() in exts)


def probe(path, entries):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", entries,
                          "-of", "default=nw=1:nk=1", path], capture_output=True, text=True).stdout.split()
    return out


def media_duration(path):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path],
                         capture_output=True, text=True).stdout.strip()
    return float(out) if out and out != "N/A" else 0.0


def parse_script(text):
    text = re.sub(r"\[[^\]]*\]", "\n\n", text)
    paras = [" ".join(p.split()) for p in re.split(r"\n\s*\n", text)]
    return [p for p in paras if p]


def split_phrases(para):
    return [p for p in re.split(r"(?<=[.!?])\s+", para) if p]


def speech_segments(path, duration):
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
    if duration - cur > 0.05:
        segs.append([cur, duration])
    return segs


def align(segs, n):
    """Merge the closest speech segments, or split the longest, until there is one per phrase."""
    segs = [list(s) for s in segs] or [[0.0, 1.0]]
    while len(segs) > n:
        gaps = [segs[i + 1][0] - segs[i][1] for i in range(len(segs) - 1)]
        i = int(np.argmin(gaps))
        segs[i][1] = segs[i + 1][1]
        del segs[i + 1]
    while len(segs) < n:
        i = max(range(len(segs)), key=lambda k: segs[k][1] - segs[k][0])
        a, b = segs[i]
        segs[i:i + 1] = [[a, (a + b) / 2], [(a + b) / 2, b]]
    return segs


def detect_name(reveal):
    m = re.search(r"naam\s+(?:hai|he|h)\s+([^!.?]+)", reveal, re.I)
    if m:
        return m.group(1).strip()
    words = re.sub(r"[^\w\s]", "", reveal).split()
    return " ".join(words[-2:])


def picture_area(path, w, h, duration):
    """Largest bright block across sampled frames: drops letterbox bars and title strips."""
    sw, sh = w // 2, h // 2
    n = 10
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-vf",
                          f"fps={n / max(duration, 1):.4f},scale={sw}:{sh},format=gray", "-frames:v", str(n),
                          "-f", "rawvideo", "-"], capture_output=True).stdout
    count = len(raw) // (sw * sh)
    if count == 0:
        return (w, h, 0, 0)
    frames = np.frombuffer(raw[:count * sw * sh], np.uint8).reshape(count, sh, sw).astype(np.float32)

    def longest_run(profile):
        best, start = (0, len(profile)), None
        best_len = 0
        for i, on in enumerate(list(profile > 10) + [False]):
            if on and start is None:
                start = i
            elif not on and start is not None:
                if i - start > best_len:
                    best_len, best = i - start, (start, i)
                start = None
        return best

    y0, y1 = longest_run(np.median(frames.mean(2), 0))
    x0, x1 = longest_run(np.median(frames[:, y0:y1].mean(1), 0))
    inset = 2
    x0, x1, y0, y1 = (x0 + inset) * 2, (x1 - inset) * 2, (y0 + inset) * 2, (y1 - inset) * 2
    if (x1 - x0) < w * 0.3 or (y1 - y0) < h * 0.2:
        return (w, h, 0, 0)
    return (x1 - x0, y1 - y0, x0, y0)


def scene_shots(path, duration, crop):
    """Shots between scene changes, measured inside the picture area so bars and titles don't hide cuts."""
    cw, ch, cx, cy = crop
    log = subprocess.run(["ffmpeg", "-hide_banner", "-i", path, "-vf",
                          f"crop={cw}:{ch}:{cx}:{cy},scale=160:-2,select='gt(scene,0.25)',showinfo",
                          "-an", "-f", "null", "-"], capture_output=True, text=True).stderr
    cuts = [float(x) for x in re.findall(r"pts_time:([\d.]+)", log)]
    bounds = [0.0] + cuts + [duration]
    return [(a + 0.2, b - 0.1) for a, b in zip(bounds[:-1], bounds[1:]) if b - a >= 1.2] or [(0.0, duration)]


# ---------- load the job ----------

def _load():
    g = {}
    audio = _files(AUDIO_EXT)
    if len(audio) != 1:
        raise JobError(f"input/ needs exactly one voiceover audio file, found {len(audio)}")
    scripts = sorted(glob.glob(os.path.join(INPUT_DIR, "*.txt")))
    if not scripts:
        raise JobError("input/ needs the voiceover script as a .txt file")
    clips = _files(VIDEO_EXT | IMAGE_EXT)
    if not clips:
        raise JobError("input/ needs at least one video clip or image")
    settings_path = os.path.join(INPUT_DIR, "settings.json")
    settings = json.load(open(settings_path)) if os.path.exists(settings_path) else {}
    if not settings.get("code"):
        raise JobError('input/settings.json needs a "code", e.g. {"code": "4821"}')

    g["VOICE"] = audio[0]
    g["SETTINGS"] = settings
    g["CODE"] = str(settings["code"]).upper()
    g["QUESTION"] = settings.get("question", "YE KAUN HAI?").upper()

    paras = parse_script(open(scripts[0], encoding="utf-8").read())
    if len(paras) != 7:
        raise JobError(f"the script needs 7 parts ({PARTS}), separated by [tone] tags or blank lines; "
                       f"found {len(paras)}")
    g["NAME"] = settings.get("name") or detect_name(paras[2])

    phrases, para_of = [], []
    for i, p in enumerate(paras):
        for ph in split_phrases(p):
            phrases.append(ph)
            para_of.append(i)
    voice_dur = media_duration(g["VOICE"])
    segs = align(speech_segments(g["VOICE"], voice_dur), len(phrases))
    lines = [(a, b, txt) for (a, b), txt in zip(segs, phrases)]
    g["LINES"] = lines
    words = word_timings(lines)

    def para_lines(i):
        return [ln for ln, p in zip(lines, para_of) if p == i]

    def word_start(i, key):
        spans = {(a, b) for a, b, _ in para_lines(i)}
        for w in words:
            if w["line"] in spans and w["key"] == key:
                return w["start"]
        return None

    first_name = g["NAME"].split()[0].upper()
    t_mystery = para_lines(1)[0][0] - 0.12
    t_jihaan = para_lines(2)[0][0]
    t_name = word_start(2, first_name) or para_lines(2)[-1][0]
    drop = t_name

    def snap(t, step=BEAT):
        return drop + round((t - drop) / step) * step

    t_cta = snap(para_lines(4)[0][0] - 0.2)
    cuts = []
    c = drop + 3 * BEAT
    while c < t_cta - 0.4:
        cuts.append(c)
        c += 2 * BEAT
    t_code = snap(para_lines(5)[0][0])
    code_word = word_start(5, "CODE") or (t_code + 1.0)
    lock0 = snap(max(t_code + 0.9, code_word - 0.25), BEAT / 2)
    locks = [lock0 + i * BEAT / 2 for i in range(len(g["CODE"]))]
    code_lines = para_lines(5)
    t_play = snap(code_lines[1][0]) if len(code_lines) > 1 else snap(locks[-1] + 0.5)
    t_play = max(t_play, locks[-1] + 0.25)
    outro = para_lines(6)
    t_end = snap(outro[0][0])
    t_stamp = outro[-1][0] if len(outro) > 1 else outro[0][0] + 0.5 * (outro[0][1] - outro[0][0])
    voice_end = lines[-1][1]
    t_final = drop + np.ceil((voice_end + 0.3 - drop) / BEAT) * BEAT
    duration = round((t_final + 0.8) * FPS) / FPS

    g.update(T_MYSTERY=t_mystery, T_TYPE=para_lines(1)[-1][1] - len(g["QUESTION"]) * TYPE_STEP - 0.6,
             T_JIHAAN=t_jihaan, T_NAME=t_name, DROP=drop, T_CUTS=cuts, T_CTA=t_cta, T_CODE=t_code,
             T_LOCKS=locks, T_PLAY=t_play, T_END=t_end, T_STAMP=t_stamp, T_FINAL=float(t_final),
             DURATION=duration, T_FADE=duration - 0.6)
    g["EMPHASIS"] = BASE_EMPHASIS | {w.upper() for w in g["NAME"].split()} | \
        {w.upper() for w in settings.get("emphasis", [])}

    bounds = [0.0, t_mystery, t_jihaan, *cuts, t_cta, t_end, duration]
    slots = list(zip(bounds[:-1], bounds[1:]))
    g["EDIT"] = pick_shots(clips, slots, settings.get("shots"))
    name = settings.get("output") or re.sub(r"[^a-z0-9]+", "-", g["NAME"].lower()).strip("-") or "reel"
    g["OUTPUT_PATH"] = unique_path(os.path.join(OUT_DIR, name if name.endswith(".mp4") else name + ".mp4"))
    return g


def pick_shots(clips, slots, manual):
    """One (start, end, file, source_start, crop, is_image) per slot."""
    info = {}
    for path in clips:
        is_image = os.path.splitext(path)[1].lower() in IMAGE_EXT
        w, h = (int(v) for v in probe(path, "stream=width,height")[:2])
        dur = 1e9 if is_image else media_duration(path)
        crop = (w, h, 0, 0) if is_image else picture_area(path, w, h, dur)
        info[path] = dict(dur=dur, crop=crop, image=is_image)

    if manual:
        picks = []
        for m in manual:
            path, start = (os.path.join(INPUT_DIR, m[0]), float(m[1])) if isinstance(m, list) else (clips[0], float(m))
            picks.append((path, start))
    else:
        # lay every shot of every clip on one strip, then sample it evenly so the reel covers all of it
        strip, pos = [], 0.0
        for path in clips:
            meta = info[path]
            shots = [(0.0, 3.0)] if meta["image"] else scene_shots(path, meta["dur"], meta["crop"])
            for a, b in shots:
                span = min(b - a, 4.0)  # long takes count less, so neighbouring slots get different scenes
                strip.append((pos, pos + span, path, a, b))
                pos += span
        picks = []
        for i, (sa, sb) in enumerate(slots):
            target = pos * (i + 0.5) / len(slots)
            v0, v1, path, a, b = next((s for s in strip if s[0] <= target < s[1]), strip[-1])
            local = a + (target - v0) / (v1 - v0) * (b - a)
            picks.append((path, max(a, min(local, b - (sb - sa)))))
    edit = []
    for i, (a, b) in enumerate(slots):
        path, start = picks[i % len(picks)]
        meta = info[path]
        if not meta["image"]:
            start = max(0.0, min(start, meta["dur"] - (b - a) - 0.3))
        edit.append((a, b, path, start, meta["crop"], meta["image"]))
    return edit


def unique_path(path):
    base, ext = os.path.splitext(path)
    k = 2
    while os.path.exists(path):
        path = f"{base}-{k}{ext}"
        k += 1
    return path


def code_target(ch):
    return int(ch) if ch.isdigit() else 0


def beat_phase(t):
    """Seconds since the last beat, or None while the drums are out."""
    if t < T_MYSTERY:
        return t % BEAT
    if t >= DROP:
        return (t - DROP) % BEAT
    return None


def word_timings(lines=None):
    """Spread each line's words over its spoken interval, weighted by length."""
    words = []
    for start, end, text in (lines or LINES):
        tokens = text.split()
        weights = [len(t.strip(".,!?")) + 1.5 for t in tokens]
        total = sum(weights)
        t = start
        for tok, w in zip(tokens, weights):
            d = (end - start) * w / total
            words.append({"text": tok.upper(), "start": t, "end": t + d,
                          "key": tok.strip(".,!?").upper(), "line": (start, end)})
            t += d
    return words


def summary():
    rows = [f"voice     {os.path.basename(VOICE)}",
            f"name      {NAME}    code {CODE}    question {QUESTION}",
            f"length    {DURATION:.1f}s    drop at {T_NAME:.2f}s",
            "lines:"]
    rows += [f"  {a:5.2f}-{b:5.2f}  {txt}" for a, b, txt in LINES]
    rows.append("shots:")
    rows += [f"  {a:5.2f}-{b:5.2f}  {os.path.basename(p)[:40]} @ {s:.1f}s" for a, b, p, s, _, _ in EDIT]
    return "\n".join(rows)


globals().update(_load())
