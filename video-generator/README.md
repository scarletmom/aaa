# Reel maker

Drop a voiceover, clips and a script into `input/`, run it, get a 1080×1920 reel with animation, music and sound effects in `output/`.

## Make a new video

1. Empty `input/` (move the previous job's files somewhere else).
2. Put these in `input/`:
   - **one voiceover audio file**: mp3, wav, m4a, aac, ogg or flac
   - **clips**: one or more videos (mp4, mov, webm, mkv) and/or images (jpg, png, webp)
   - **`script.txt`**: the voiceover script, 7 parts separated by `[tone]` tags or blank lines:
     hook, question, reveal (contains the name), want-to-see, bio link, code, outro
   - **`settings.json`**:
     ```json
     { "code": "4821" }
     ```
3. Double-click **Make Video.command**, or run `python3 make.py`.
4. The video lands in `output/<name>.mp4`. Earlier videos are never overwritten.

`examples/deepika/` has a complete script and settings file to copy from.

## settings.json

| key | needed | what it does |
|---|---|---|
| `code` | yes | digits shown in the code tiles (any length) |
| `name` | no | name in the big reveal; read from "naam hai …" in the script if left out |
| `question` | no | typed text in the mystery part, default `YE KAUN HAI?` |
| `shots` | no | clip start times in seconds, one per slot (9), to choose shots by hand; e.g. `[12.8, 30.8, …]` or `[["clip2.mp4", 4.0], …]` with several clips. Left out, shots are picked automatically by scene changes |
| `emphasis` | no | extra caption words to highlight in gold |
| `output` | no | output file name |

## Check the look first

`python3 make.py --preview` renders 7 key frames to `.work/preview.jpg` in about 15 seconds.

## How it works

- `engine/timeline.py` finds where each phrase is spoken (silence detection on the voiceover), lines the script up with it, and derives every cue: the whip into the question, the flash, the drop on the name, beat-synced cuts, link-in-bio, code locks, the stamp and the ending.
- `engine/reel.py` crops letterbox bars off the clips, edits them, and draws every frame.
- `engine/sound.py` synthesizes a 120 BPM track and the sound effects, ducks them under the voice, and masters to -14 LUFS.
