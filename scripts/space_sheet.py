"""web/checks/space_*.png + report_space.json (or report.json) -> web/checks/space_jelly_sheet.jpg
python space_sheet.py <threejs_v18 dir>"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont

ROOT = sys.argv[1]
C = os.path.join(ROOT, "web", "checks")
W = 720  # cell width; shots are 1600x1000
H = W * 1000 // 1600
LAB = 30
font = ImageFont.truetype("arial.ttf", 19)
small = ImageFont.truetype("arial.ttf", 16)

rows = [("wide (jelly dwarfing them)", "wide"), ("the pair, bell behind", "pair"), ("under the tentacles, looking up", "under"),
        ("face close-up, jelly in her lens", "lens")]
extra = [("Modern · bell 'glow (additive)'", "space_modern_pair_glowbell"), ("Modern · eyes closed, mouth A", "space_modern_lens_closed_A"),
         ("Modern · floating pose (full body)", "space_modern_float_pose")]
rep = None
cands = [os.path.join(C, n) for n in ("report_space.json", "report.json") if os.path.exists(os.path.join(C, n))]
for p in sorted(cands, key=os.path.getmtime, reverse=True):  # the newest run that has the space section
    runs = [r for r in json.load(open(p))["runs"] if r["kind"] == "space"]
    if runs:
        rep = runs[0]
        break

cols = 3
sheet_w = W * cols
head = 64
body_rows = len(rows) + 1
foot = 120
S = Image.new("RGB", (sheet_w, head + body_rows * (H + LAB) + foot), (14, 12, 20))
d = ImageDraw.Draw(S)
d.text((12, 10), "Porcelain Unit v18 + SEALER R8 + jelly v3 in space · three.js r187 · Modern | PS2", font=font, fill=(235, 232, 245))
d.text((12, 36), "left: Modern (PBR)   middle: PS2 mode (640x448, RGB565, interlace)   right: the jelly loop / extras", font=small, fill=(170, 165, 190))


def cell(path, x, y, label):
    im = Image.open(path).convert("RGB").resize((W, H), Image.LANCZOS)
    S.paste(im, (x, y + LAB))
    d.text((x + 8, y + 6), label, font=small, fill=(225, 220, 240))


y = head
for i, (label, slug) in enumerate(rows):
    cell(os.path.join(C, f"space_modern_{slug}.png"), 0, y, f"Modern · {label}")
    cell(os.path.join(C, f"space_ps2_{slug}.png"), W, y, f"PS2 · {label}")
    if i < len(extra):
        cell(os.path.join(C, extra[i][1] + ".png"), 2 * W, y, extra[i][0])
    y += H + LAB
# last row: the jelly loop seam numbers
d.text((12, y + 6), "jelly loop (8 s, 192 frames as 48 PCA keys + closing key, LINEAR): frame 192 -> 1 vs frame 1 -> 2, three.js-evaluated positions", font=small, fill=(225, 220, 240))
if rep:
    yy = y + 34
    for k, v in rep["jellySeam"].items():
        d.text((12, yy), f"{k:16s} seam {v['seamMeanMm']:.2f} mm (max {v['seamMaxMm']:.2f})   step {v['stepMeanMm']:.2f} mm (max {v['stepMaxMm']:.2f})   ratio {v['ratio']:.2f}   t=8 s vs t=0: {v['endVsStartMm']:.4f} mm",
               font=small, fill=(200, 196, 215))
        yy += 22
    perf = (f"load {rep['loadMs']} ms (cold, localhost)   Modern {rep['fpsModern']:.0f} fps (rAF cap) / {rep['benchModern']['msPerFrame']:.1f} ms GPU-bound, {rep['statsModern']['triangles']:,} tris"
            f"   PS2 {rep['fpsPS2']:.1f} fps (30 cap) / {rep['benchPS2']['msPerFrame']:.1f} ms   console errors {len(rep['console']['errors']) + len(rep['console']['failed'])}")
    d.text((12, yy + 8), perf, font=small, fill=(200, 196, 215))
S = S.crop((0, 0, sheet_w, min(S.height, yy + 40 if rep else y + 60)))
out = os.path.join(C, "space_jelly_sheet.jpg")
S.save(out, quality=88)
print("SPACE_SHEET_OK", out, S.size)
