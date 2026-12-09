"""silver3 checks: pixel diff of the default pages (base vs after) and the comparison sheet.
python tools/silver3_sheet.py   (after tools/shoot_silver3.mjs base / after / sheet)
-> checks/silver3/default_diff.json, checks/silver3_sheet.jpg
"""
import json, os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

WEB = Path(__file__).resolve().parents[1]
S3 = WEB / 'checks' / 'silver3'
REF = Path( os.environ.get( 'SILVER3_REF_SHEET', 'silver3_variants_sheet.png' ) ) # optional: the playground's reference sheet

# --- default pages: before vs after the silver3 hook
diff = {}
for f in sorted((S3 / 'base').glob('*.png')):
    g = S3 / 'after' / f.name
    if not g.exists():
        continue
    a = np.asarray(Image.open(f).convert('RGB'), dtype=np.int16)
    b = np.asarray(Image.open(g).convert('RGB'), dtype=np.int16)
    d = np.abs(a - b).max(axis=2)
    diff[f.stem] = {'pixels_differ': int((d > 0).sum()), 'max': int(d.max())}
(S3 / 'default_diff.json').write_text(json.dumps(diff, indent=1))
print(json.dumps(diff))

# --- sheet
TW, TH = 480, 300
try:
    FONT = ImageFont.truetype('consola.ttf', 15)
    BIG = ImageFont.truetype('consolab.ttf', 17)
except OSError:
    FONT = BIG = ImageFont.load_default()


def tile(img, label):
    img = img.convert('RGB')
    w, h = img.size
    s = max(TW / w, TH / h)  # cover, centre crop
    img = img.resize((round(w * s), round(h * s)), Image.LANCZOS)
    x, y = (img.width - TW) // 2, (img.height - TH) // 2
    img = img.crop((x, y, x + TW, y + TH))
    d = ImageDraw.Draw(img)
    tw = d.textlength(label, font=FONT)
    d.rectangle((0, 0, tw + 10, 22), fill=(20, 20, 24))
    d.text((5, 3), label, font=FONT, fill=(240, 240, 240))
    return img


def sheet_img(name):
    p = S3 / 'sheet' / f'{name}.png'
    return Image.open(p) if p.exists() else Image.new('RGB', (TW, TH), (60, 0, 0))


ref_sheet = Image.open(REF)
cw, ch = ref_sheet.width / 5, ref_sheet.height / 4  # 5 x 4 cells; cell 0 = 'silver3 (original)'
ref = ref_sheet.crop((0, 24, round(cw), round(ch)))

rows = [
    ('studio, Modern', 'studio_modern'),
    ('space (nebula-teal), Modern', 'space_modern'),
    ('space, PS2 (default mode)', 'space_ps2'),
    ('face close-up, Modern', 'face_modern'),
    ('ASCII', 'ascii'),
    ('story beat 4 (flat green), PS2', 'story4'),
    ('story beat 6 (flat green), PS2', 'story6'),
    ('story beat 4, Modern', 'story4_modern'),
]
cols = [('orig', 'original'), ('s3', 'silver3'), ('s3post', 'silver3 + post grade')]
pad, head = 8, 64
W = pad + (TW + pad) * 4
H = head + (TH + pad) * (len(rows) + 1) + pad
out = Image.new('RGB', (W, H), (14, 14, 16))
d = ImageDraw.Draw(out)
d.text((pad, 10), 'silver3 (the Neural Life preset) on Porcelain Unit + SEALER  ·  ?mat=silver3  ·  &s3post=1 adds the post grade', font=BIG, fill=(235, 235, 235))
d.text((pad, 36), 'left column: playground reference (notes/silver3_variants_sheet.png, "silver3 (original)") and the row names; 1600x1000 frames, t=12', font=FONT, fill=(170, 170, 170))
y = head
out.paste(tile(ref, 'playground silver3 (reference)'), (pad, y))
for k, sky in enumerate(['nebula-ember', 'eso-milky-way', 'flat']):
    out.paste(tile(sheet_img(f'sky_{sky}_s3'), f'silver3 · sky {sky}'), (pad + (TW + pad) * (k + 1), y))
y += TH + pad
for label, key in rows:
    lab = Image.new('RGB', (TW, TH), (24, 24, 28))
    ImageDraw.Draw(lab).text((14, TH // 2 - 10), label, font=BIG, fill=(235, 235, 235))
    out.paste(lab, (pad, y))
    for c, (tag, name) in enumerate(cols):
        out.paste(tile(sheet_img(f'{key}_{tag}'), name), (pad + (TW + pad) * (c + 1), y))
    y += TH + pad
dst = WEB / 'checks' / 'silver3_sheet.jpg'
out.save(dst, quality=88)
print(dst, out.size)
