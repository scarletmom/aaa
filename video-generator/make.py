#!/usr/bin/env python3
"""Make reels from the job folders in input/.

    python3 make.py                    # every folder in input/ that has no video in output/ yet
    python3 make.py caren-1            # just that folder (again, if it was made before)
    python3 make.py caren-1 --preview  # quick contact sheet of key frames in .work/
"""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.abspath(__file__))
INPUT = os.path.join(ROOT, "input")
OUTPUT = os.path.join(ROOT, "output")


def job_folders():
    return sorted(d for d in os.listdir(INPUT) if os.path.isdir(os.path.join(INPUT, d)) and not d.startswith("."))


def settings(job):
    path = os.path.join(INPUT, job, "settings.json")
    return json.load(open(path)) if os.path.exists(path) else {}


def style(job):
    return settings(job).get("style")


def output_name(job):
    name = settings(job).get("output") or job
    return name if name.endswith(".mp4") else name + ".mp4"


def main():
    flags = [a for a in sys.argv[1:] if a.startswith("--")]
    named = [a.strip("/").split("/")[-1] for a in sys.argv[1:] if not a.startswith("--")]
    jobs = named or [j for j in job_folders() if not os.path.exists(os.path.join(OUTPUT, output_name(j)))]
    if not jobs:
        print("Nothing new to make. Add a folder to input/ with a voiceover, clips and script.txt.")
        return
    failed = []
    for job in jobs:
        folder = os.path.join(INPUT, job)
        if not os.path.isdir(folder):
            print(f"no folder input/{job}")
            failed.append(job)
            continue
        print(f"\n=== {job} ===", flush=True)
        env = dict(os.environ, REEL_INPUT=folder)
        engine = "romance.py" if style(job) == "romance" else "run.py"
        if subprocess.run([sys.executable, os.path.join(ROOT, "engine", engine), *flags], env=env).returncode:
            failed.append(job)
    if failed:
        sys.exit(f"\nNot made: {', '.join(failed)}")


if __name__ == "__main__":
    main()
