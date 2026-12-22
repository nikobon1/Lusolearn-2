#!/usr/bin/env python3
"""
Ranked word forms for an APPROXIMATE frequency rank of words outside the curated dictionary.

Source: OpenSubtitles (pt) word-form frequency list, https://github.com/hermitdave/FrequencyWords
(content/2018/pt/pt_50k.txt, CC BY-SA 4.0). Keeps clean lowercase Portuguese-looking forms in
frequency order; line N of the output is the N-th most frequent kept form.

Usage:
    python3 scripts/frequency/build_wordforms.py path/to/pt_50k.txt
Result: data/wordformRanks.txt
"""
import re
import sys
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "data" / "wordformRanks.txt"
WORD = re.compile(r"^[a-zà-ÿç]+(-[a-zà-ÿç]+)*$")

seen, out = set(), []
for line in open(sys.argv[1], encoding="utf-8"):
    parts = line.split()
    if not parts:
        continue
    w = parts[0].lower()
    if w in seen or not WORD.match(w):
        out.append("")  # keep the rank of the following forms
        continue
    seen.add(w)
    out.append(w)
OUT.write_text("\n".join(out) + "\n", encoding="utf-8")
print(f"{len(seen)} forms → {OUT}")
