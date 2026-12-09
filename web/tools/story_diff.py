"""Pixel diff of two story_beat_stops.mjs runs: python tools/story_diff.py <dir a> <dir b>"""
import sys, os
import numpy as np
from PIL import Image
a, b = sys.argv[1], sys.argv[2]
total = 0
for n in sorted(os.listdir(a)):
    x = np.asarray(Image.open(os.path.join(a, n)).convert('RGB')).astype(int)
    y = np.asarray(Image.open(os.path.join(b, n)).convert('RGB')).astype(int)
    d = np.abs(x - y).max(2)
    total += int((d > 0).sum())
    print(f"{n}: {int((d > 0).sum())} px differ, max {int(d.max())}")
print("TOTAL_PX_DIFF", total)
