#!/bin/bash
cd "$(dirname "$0")"
python3 make.py
echo
read -n 1 -s -r -p "Finished. Press any key to close."
