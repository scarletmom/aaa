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
SCRIPT_EXT = {".txt", ".textclipping"}

FPS = 30
W, H = 1080, 1920
SR = 48000
BPM = 120
BEAT = 60 / BPM
TYPE_STEP = 0.08
T_LAND = 0.55
BASE_EMPHASIS = {"VIRAL", "BIO", "LINK", "CODE", "POORA", "MISS", "KAUN"}
SPECTRUM_CARD = "spectrum-card.png"
PARTS = "hook, question, reveal, want-to-see, bio link, code, outro"


class JobError(Exception):
    pass


# ---------- helpers ----------

def _files(exts):
    return sorted(p for p in glob.glob(os.path.join(INPUT_DIR, "*")) if os.path.splitext(p)[1].lower() in exts)


def read_script(path):
    """Plain text, or a macOS text clipping (a binary plist made by dragging or pasting text into Finder)."""
    raw = open(path, "rb").read()
    if raw.startswith(b"bplist"):
        import plistlib
        data = plistlib.loads(raw).get("UTI-Data", {})
        text = data.get("public.utf8-plain-text") or data.get("public.utf16-plain-text")
        if not text:
            raise JobError(f"{os.path.basename(path)} is a clipping with no plain text in it")
        return text
    return raw.decode("utf-8")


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
    """One group of speech segments per phrase: merge across the shortest pauses, or split the longest group."""
    groups = [[list(x)] for x in segs] or [[[0.0, 1.0]]]
    while len(groups) > n:
        gaps = [groups[i + 1][0][0] - groups[i][-1][1] for i in range(len(groups) - 1)]
        i = int(np.argmin(gaps))
        groups[i] += groups.pop(i + 1)
    while len(groups) < n:
        i = max(range(len(groups)), key=lambda k: groups[k][-1][1] - groups[k][0][0])
        grp = groups[i]
        if len(grp) > 1:
            j = max(range(1, len(grp)), key=lambda k: grp[k][0] - grp[k - 1][1])
            groups[i:i + 1] = [grp[:j], grp[j:]]
        else:
            a, b = grp[0]
            groups[i:i + 1] = [[[a, (a + b) / 2]], [[(a + b) / 2, b]]]
    return groups


def detect_keyword(paras, name):
    for p in (paras[3], paras[-1], paras[4]):
        for tok in re.findall(r"\b[A-Z][A-Z0-9]{2,}\b", p):
            if tok not in {"DM", "CTA", "BIO", "LINK"}:
                return tok
    return name.split()[0].upper()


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
    scripts = sorted(_files(SCRIPT_EXT), key=lambda p: not p.lower().endswith(".txt"))
    if not scripts:
        raise JobError("input/ needs the voiceover script as a .txt file or text clipping")
    clips = _files(VIDEO_EXT | IMAGE_EXT)
    if not clips:
        raise JobError("input/ needs at least one video clip or image")
    settings_path = os.path.join(INPUT_DIR, "settings.json")
    settings = json.load(open(settings_path)) if os.path.exists(settings_path) else {}
    paras = parse_script(read_script(scripts[0]))
    if len(paras) not in (5, 6, 7):
        raise JobError(f"the script needs 7 parts ({PARTS}), separated by [tone] tags or blank lines; "
                       f"found {len(paras)}")

    g["VOICE"] = audio[0]
    g["SETTINGS"] = settings
    g["NAME"] = settings.get("name") or detect_name(paras[2])
    mode = settings.get("cta") or ("code" if settings.get("code") else
                                   "comment" if re.search(r"\bcomment", " ".join(paras[3:]), re.I) else "")
    if mode not in ("code", "comment"):
        raise JobError('add "code" to settings.json, or a script that asks people to comment')
    if mode == "code" and not settings.get("code"):
        raise JobError('settings.json needs a "code", e.g. {"code": "4821"}')
    if len(paras) < 7 and mode != "comment":
        raise JobError(f"the script needs 7 parts ({PARTS}); only comment scripts may leave out the outro")
    g["MODE"] = mode
    g["CODE"] = str(settings.get("code", "")).upper() if mode == "code" else ""
    g["KEYWORD"] = str(settings.get("keyword") or detect_keyword(paras, g["NAME"])).upper()
    g["QUESTION"] = settings.get("question", "YE KAUN HAI?").upper()
    g["MYSTERY"] = settings.get("mystery", True)

    phrases, para_of = [], []
    for i, p in enumerate(paras):
        for ph in split_phrases(p):
            phrases.append(ph)
            para_of.append(i)
    voice_dur = media_duration(g["VOICE"])
    groups = align(speech_segments(g["VOICE"], voice_dur), len(phrases))
    lines = [(grp[0][0], grp[-1][1], txt) for grp, txt in zip(groups, phrases)]
    g["LINES"], g["SPANS"] = lines, groups
    words = word_timings(lines, groups)

    def para_lines(i):
        return [ln for ln, p in zip(lines, para_of) if p == i]

    def para_spans(i):
        return [sp for grp, p in zip(groups, para_of) if p == i for sp in grp]

    def word_start(i, key, after=-1.0):
        spans = {(a, b) for a, b, _ in para_lines(i)}
        for w in words:
            if w["line"] in spans and w["key"] == key and w["start"] > after:
                return w["start"]
        return None

    first_name = g["NAME"].split()[0].upper()
    t_mystery = para_lines(1)[0][0] - 0.12
    t_jihaan = para_lines(2)[0][0]
    t_name = word_start(2, first_name) or para_lines(2)[-1][0]
    drop = t_name

    def snap(t, step=BEAT):
        return drop + round((t - drop) / step) * step

    kw = g["KEYWORD"]
    if mode == "comment":
        # comment box comes in on "comment ..." in the want-to-see part
        t_cta = snap((word_start(3, "COMMENT") or para_lines(3)[-1][0]) - 0.2)
        t_kw = max(t_cta + 0.4, word_start(3, kw, after=t_cta) or t_cta + 0.6)
        t_post = snap(max(t_kw + len(kw) * TYPE_STEP + 0.3, para_lines(3)[-1][1] - 0.1), BEAT / 2)
        if len(paras) == 5:
            # follow was asked for inside the want part, so the DM line carries both cards
            dm_line = para_lines(4)
            t_dm = snap(dm_line[0][0] + 0.3, BEAT / 2)
            t_follow = snap(max(t_dm + 1.0, (dm_line[0][0] + dm_line[-1][1]) / 2), BEAT / 2)
            t_tap = snap(t_follow + 0.5, BEAT / 2)
        else:
            t_dm = snap(word_start(4, "DM") or para_lines(4)[0][0] + 0.5, BEAT / 2)
            t_follow = snap(para_lines(5)[0][0])
            t_tap = max(t_follow + 0.5, snap(word_start(5, "FOLLOW") or t_follow + 0.8, BEAT / 2))
        g.update(T_KW=t_kw, T_POST=t_post, T_DM=t_dm, T_FOLLOW=t_follow, T_TAP=t_tap)
        t_shrink = t_cta
    else:
        t_cta = snap(para_lines(4)[0][0] - 0.2)
        t_code = snap(para_lines(5)[0][0])
        code_word = word_start(5, "CODE") or (t_code + 1.0)
        lock0 = snap(max(t_code + 0.9, code_word - 0.25), BEAT / 2)
        locks = [lock0 + i * BEAT / 2 for i in range(len(g["CODE"]))]
        code_lines = para_lines(5)
        t_play = snap(code_lines[1][0]) if len(code_lines) > 1 else snap(locks[-1] + 0.5)
        g.update(T_CODE=t_code, T_LOCKS=locks, T_PLAY=max(t_play, locks[-1] + 0.25))
        t_shrink = t_code
    cuts = []
    c = drop + 3 * BEAT
    while c < t_cta - 0.4:
        cuts.append(c)
        c += 2 * BEAT
    if len(paras) == 7:
        outro = para_spans(6)
        t_end = snap(outro[0][0])
    elif len(paras) == 5:
        t_end = snap(t_tap + 0.6)
        outro = [[t_end, t_end + 0.8]]
    else:
        # no outro part: the follow line doubles as one, ending on the words spoken after "follow"
        follow_end = para_lines(5)[-1][1]
        said = word_start(5, "FOLLOW") or t_tap
        rest = [w["start"] for w in words if said < w["start"] < follow_end]
        outro = [[rest[0] if rest else t_tap + 0.4, follow_end]]
        t_end = snap(max(outro[0][0], t_tap + 0.4))
    t_stamp = outro[-1][0] if len(outro) > 1 else outro[0][0] + 0.5 * (outro[0][1] - outro[0][0])
    tail = " ".join(w["text"] for w in words if w["start"] >= t_stamp - 0.05)
    if len(tail.split()) < 2:
        tail = " ".join(paras[-1].upper().split()[-3:])
    g["STAMP_TEXT"] = (settings.get("stamp") or (tail if 3 <= len(tail) <= 20 else
                       f'COMMENT "{kw}"' if mode == "comment" else "MISS MAT KARNA!")).upper()
    voice_end = lines[-1][1]
    last_cue = voice_end + 0.3 if len(paras) > 5 else max(voice_end + 0.3, t_stamp + 0.6)
    t_final = drop + np.ceil((last_cue - drop) / BEAT) * BEAT
    duration = round((t_final + 0.8) * FPS) / FPS

    g.update(T_MYSTERY=t_mystery, T_TYPE=max(t_mystery + 0.15, para_lines(1)[-1][1] - len(g["QUESTION"]) * TYPE_STEP - 0.6),
             T_JIHAAN=t_jihaan, T_NAME=t_name, DROP=drop, T_CUTS=cuts, T_CTA=t_cta, T_SHRINK=t_shrink,
             T_END=t_end, T_STAMP=t_stamp, T_FINAL=float(t_final), DURATION=duration, T_FADE=duration - 0.6)
    g["EMPHASIS"] = BASE_EMPHASIS | {kw, "DM", "FOLLOW"} | {w.upper() for w in g["NAME"].split()} | \
        {w.upper() for w in settings.get("emphasis", [])}

    bounds = [0.0, t_mystery, t_jihaan, *cuts, t_cta, *([g["T_FOLLOW"]] if mode == "comment" else []),
              t_end, duration]
    for key in settings.get("cut_on", []):
        t = next((w["start"] for w in words if w["key"] == key.upper()), None)
        if t is None:
            raise JobError(f'cut_on word "{key}" is not in the script')
        if min(abs(t - b) for b in bounds) > 0.15:
            bounds.append(t)
    bounds.sort()
    slots = list(zip(bounds[:-1], bounds[1:]))
    g["EDIT"] = pick_shots(clips, slots, settings.get("shots"), settings.get("crops", {}))
    g["CARD_ASPECT"] = card_aspect(g["EDIT"])
    folder = os.path.basename(os.path.normpath(INPUT_DIR))
    default = folder if folder != "input" else re.sub(r"[^a-z0-9]+", "-", g["NAME"].lower()).strip("-")
    name = settings.get("output") or default or "reel"
    g["OUTPUT_PATH"] = unique_path(os.path.join(OUT_DIR, name if name.endswith(".mp4") else name + ".mp4"))
    return g


def spectrum_card():
    """Dark card the voice spectrum is drawn on, for slots that show no footage."""
    from PIL import Image
    path = os.path.join(WORK_DIR, SPECTRUM_CARD)
    if not os.path.exists(path):
        os.makedirs(WORK_DIR, exist_ok=True)
        y, x = np.mgrid[0:1080, 0:1080] / 1080
        top, bot = np.array([58, 18, 72]), np.array([12, 8, 22])
        img = (top * (1 - y[..., None]) + bot * y[..., None]) * (1.15 - 0.6 * np.hypot(x - 0.5, y - 0.5))[..., None]
        Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(path)
    return path


def pick_shots(clips, slots, manual, crops=None):
    """One (start, end, file, source_start, crop, is_image) per slot."""
    if manual and "spectrum" in manual:
        clips = clips + [spectrum_card()]
    info = {}
    for path in clips:
        is_image = os.path.splitext(path)[1].lower() in IMAGE_EXT
        w, h = (int(v) for v in probe(path, "stream=width,height")[:2])
        dur = 1e9 if is_image else media_duration(path)
        crop = (w, h, 0, 0) if is_image else picture_area(path, w, h, dur)
        if os.path.basename(path) in (crops or {}):
            crop = tuple(int(v) for v in crops[os.path.basename(path)])
        info[path] = dict(dur=dur, crop=crop, image=is_image)

    if manual:
        # each entry: start | [start, end] | [file, start] | [file, start, end]
        picks = []
        for m in manual:
            if m == "spectrum":
                picks.append((spectrum_card(), 0.0, None))
                continue
            m = m if isinstance(m, list) else [m]
            path = os.path.join(INPUT_DIR, m[0]) if isinstance(m[0], str) else clips[0]
            nums = [float(v) for v in m if not isinstance(v, str)]
            picks.append((path, nums[0], nums[1] if len(nums) > 1 else None))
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
            picks.append((path, max(a, min(local, b - (sb - sa))), None))
    edit = []
    for i, (a, b) in enumerate(slots):
        path, start, stop = picks[i % len(picks)]
        meta = info[path]
        # a short hand-picked range is slowed down (up to 1.6x) to fill its slot instead of running past a cut
        speed = min(1.6, max(1.0, (b - a) / (stop - start))) if stop else 1.0
        if not meta["image"]:
            start = max(0.0, min(start, meta["dur"] - (b - a) / speed - 0.3))
        edit.append((a, b, path, start, meta["crop"], meta["image"], speed))
    return edit


def card_aspect(edit):
    """Shape of the card: the picture shape covering most of the reel's time, so nothing gets cropped away."""
    items = sorted((crop[0] / crop[1], b - a) for a, b, _, _, crop, *_ in edit)
    half, acc = sum(d for _, d in items) / 2, 0.0
    for aspect, d in items:
        acc += d
        if acc >= half:
            return max(0.62, min(1.3, aspect))
    return 1.0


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


def word_timings(lines=None, spans=None):
    """Spread each phrase's words over its spoken parts (skipping pauses), weighted by length."""
    words = []
    for (start, end, text), parts in zip(lines or LINES, spans or SPANS):
        tokens = text.split()
        weights = [len(t.strip(".,!?")) + 1.5 for t in tokens]
        total = sum(weights)
        speak = sum(b - a for a, b in parts)

        def clock(frac, starting):
            x = frac * speak
            for a, b in parts:
                if x < b - a or (not starting and x <= b - a):
                    return a + x
                x -= b - a
            return parts[-1][1]

        acc = 0.0
        for tok, w in zip(tokens, weights):
            t0 = clock(acc / total, True)
            acc += w
            words.append({"text": tok.upper(), "start": t0, "end": clock(acc / total, False),
                          "key": tok.strip(".,!?").upper(), "line": (start, end)})
    return words


def summary():
    rows = [f"voice     {os.path.basename(VOICE)}",
            f"name      {NAME}    {'code ' + CODE if MODE == 'code' else 'comment ' + KEYWORD}"
            f"    question {QUESTION}    stamp {STAMP_TEXT}",
            f"length    {DURATION:.1f}s    drop at {T_NAME:.2f}s",
            "lines:"]
    rows += [f"  {a:5.2f}-{b:5.2f}  {txt}" for a, b, txt in LINES]
    rows.append("shots:")
    rows += [f"  {a:5.2f}-{b:5.2f}  {os.path.basename(p)[:40]} @ {s:.1f}s" for a, b, p, s, *_ in EDIT]
    return "\n".join(rows)


globals().update(_load())
