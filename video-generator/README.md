# Reel maker

One folder per video in `input/`, finished 1080×1920 reels (animation, music, sound effects) in `output/`.

## Make a new video

1. Create a folder in `input/`, e.g. `input/caren-2/`, and put in it:
   - **one voiceover audio file**: mp3, wav, m4a, aac, ogg or flac
   - **clips**: one or more videos (mp4, mov, webm, mkv) and/or images (jpg, png, webp)
   - **`script.txt`** (or a text clipping dragged in from Finder): the voiceover script, 7 parts separated by `[tone]` tags or blank lines:
     hook, question, reveal (contains "naam hai <name>"), want-to-see, CTA, CTA, outro
   - **`settings.json`** (optional, see below)
2. Double-click **Make Video.command**, or run `python3 make.py`.
   It makes every folder in `input/` that doesn't have a video in `output/` yet.
3. The video lands in `output/<folder name>.mp4`.

`python3 make.py caren-2` makes just that folder; add `--preview` for a 10-second contact sheet of key frames in `.work/`.

## Two endings

The ending is picked from the script:

- **comment**: the script asks people to comment a word (e.g. "comment mein CAREN likh do"). You get a comment box typing the word, a paper plane and "LINK IN DM", a FOLLOW button that gets tapped, and a closing stamp. The word is the ALL-CAPS word in the script. Example: `examples/caren-1/`.
- **code**: `settings.json` has a `"code"`. You get "LINK IN BIO", rolling code tiles, a play button and a stamp. Example: `examples/deepika/`.

## settings.json

Every key is optional.

| key | what it does |
|---|---|
| `code` | digits for the code tiles (switches to the code ending) |
| `keyword` | word to comment, if it isn't written in ALL CAPS in the script |
| `name` | name in the big reveal; read from "naam hai …" if left out |
| `question` | typed text in the mystery part, default `YE KAUN HAI?` |
| `stamp` | text of the closing stamp; default is the last words spoken |
| `shots` | pick shots by hand, one entry per slot: `start`, `[start, end]` (a short range is slowed down to fit), or `["clip.mp4", start]`, or `"spectrum"` for a voice spectrum instead of footage. Left out, shots are picked automatically by scene changes |
| `crops` | picture area per clip, `{"clip.mp4": [w, h, x, y]}`, for bars the automatic crop misses (e.g. blurred bars) |
| `mystery` | `false` keeps the footage clear in the question part: no blur, purple tint or big "?" |
| `cut_on` | words to cut on as they're spoken, e.g. `["JEANS", "SAME"]`; each adds a slot to `shots` |
| `headlines` | `false` hides the big top text ("COMMENT …", "FOLLOW KARO", "LINK IN BIO") |
| `repeat_cta` | `false` keeps the comment headline and box from coming back at the ending |
| `emphasis` | extra caption words to highlight in gold |
| `music` | `pop` (default: four-on-the-floor, Am–G–F–E plucks) or `latin` (dembow beat, tresillo bass, marimba over Bm–G–D–A) |
| `output` | output file name |
| `style` | `romance`: a short cinematic cut of one clip instead (slow motion, warm grade, serif hook title, soft piano score, ending that loops into the start). Needs `hook`, `keyword`, `emphasis` and `parts` (each with a planned `end` and `shots` as `[start, end, crop_center]`), and a 4-part script: hook, value, payoff, CTA. The voiceover is optional; add it later and re-run to time the cut to it. Example: `input/tanvinegi/` |

## How it works

- `engine/timeline.py` finds where each phrase is spoken (silence detection on the voiceover), lines the script up with it, and derives every cue: the whip into the question, the flash, the drop on the name, beat-synced cuts and the ending's moments.
- `engine/reel.py` crops letterbox bars off the clips, edits them, and draws every frame.
- `engine/sound.py` synthesizes a 120 BPM track in the chosen `music` style and the sound effects, ducks them under the voice, and masters to -14 LUFS.
