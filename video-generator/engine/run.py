"""Render one job; REEL_INPUT points at its folder."""
import sys

try:
    import timeline  # noqa: F401
except Exception as e:
    if type(e).__name__ != "JobError":
        raise
    sys.exit(f"  can't make this one: {e}")

import reel

reel.main(sys.argv[1:])
