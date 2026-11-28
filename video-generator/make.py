#!/usr/bin/env python3
"""Turn the files in input/ into a finished reel in output/.

    python3 make.py            # render the full video
    python3 make.py --preview  # quick contact sheet of key frames in .work/preview.jpg
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "engine"))

try:
    import timeline
except Exception as e:
    if type(e).__name__ != "JobError":
        raise
    sys.exit(f"Can't start: {e}")

import reel

if __name__ == "__main__":
    reel.main(sys.argv[1:])
