"""web/checks/sealer_*.png + report_sealer.json -> web/checks/sealer_anim_sheet.jpg
python sealer_sheet.py <threejs_v18 dir>"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont

C = os.path.join(sys.argv[1], "web", "checks")
font = ImageFont.truetype("arial.ttf", 18)
small = ImageFont.truetype("arial.ttf", 15)
POSES = ["1 ref mirror visor", "2 vanity lean", "3 half-sit wide", "4 rack reach", "5 visor chin cradle", "6 hero visor finger"]
FACES = [("gtlt", "> < (source glyph)"), ("happy", "happy arc"), ("heart", "heart"), ("xx", "X X"), ("marquee", "marquee"), ("scan", "scan")]
rows = []
for m, lab in (("modern", "Modern"), ("ps2", "PS2")):
    rows.append((f"{lab} · pose_cycle (18 s: the six keyed poses, 1.5 s holds, 1.5 s eased moves) · studio", [(f"sealer_{m}_pose{k + 1}", POSES[k]) for k in range(6)]))
for m, lab in (("modern", "Modern"), ("ps2", "PS2")):
    rows.append((f"{lab} · float_idle (16 s zero-g loop) at t = 0 / 4 / 8 / 12 s · space", [(f"sealer_{m}_float_t{t}", f"t = {t} s") for t in (0, 4, 8, 12)]))
for m, lab in (("modern", "Modern"), ("ps2", "PS2")):
    rows.append((f"{lab} · LED face (20 x 6 dots behind the visor)", [(f"sealer_{m}_face_{s}", n) for s, n in FACES]))
W = 330
H = W * 1000 // 1600
LAB, HEAD = 22, 26
sheet = Image.new("RGB", (W * 6, 60 + len(rows) * (HEAD + H + LAB) + 150), (16, 14, 22))
d = ImageDraw.Draw(sheet)
d.text((10, 10), "SEALER R8 animated in three.js · sealer_r8_anim.glb · Modern | PS2", font=font, fill=(235, 232, 245))
d.text((10, 34), "pose = node/bone TRS baked from the Blender rig (113 rigid-group bones); cables / bellows fitted to 4-bone skinning; gloves + right elbow bellows add residual morphs", font=small, fill=(170, 165, 190))
y = 60
for title, cells in rows:
    d.text((10, y + 4), title, font=small, fill=(225, 220, 240))
    y += HEAD
    for i, (name, lab) in enumerate(cells):
        im = Image.open(os.path.join(C, name + ".png")).convert("RGB")
        if "face" in name:  # crop to the head
            w, h = im.size
            im = im.crop((int(w * 0.2), 0, int(w * 0.8), int(h * 0.75)))
        sheet.paste(im.resize((W, H), Image.LANCZOS), (i * W, y))
        d.text((i * W + 6, y + H + 3), lab, font=small, fill=(200, 196, 215))
    y += H + LAB
rep = json.load(open(os.path.join(C, "report_sealer.json")))["runs"][0]
d.text((10, y + 8), "loop seams (three.js, bone positions): t = end vs t = 0 · first / last 1/12 s step", font=small, fill=(225, 220, 240))
yy = y + 32
for k, v in rep["seam"].items():
    d.text((10, yy), f"{k:11s} {v['length_s']:.0f} s   end vs start max {v['endVsStartMaxMm']:.3f} mm   first step max {v['firstStepMaxMm']:.2f} mm   last step max {v['lastStepMaxMm']:.2f} mm (mean {v['lastStepMeanMm']:.2f})",
           font=small, fill=(200, 196, 215))
    yy += 22
d.text((10, yy + 6), f"load {rep['loadMs']} ms cold · Modern {rep['fpsModern']:.0f} fps (headless cap), {rep['benchModern']['msPerFrame']:.1f} ms GPU-bound, {rep['statsModern']['triangles']:,} tris, {rep['statsModern']['calls']} calls"
       f" · PS2 {rep['fpsPS2']:.1f} fps (30 cap), {rep['benchPS2']['msPerFrame']:.1f} ms · console errors {len(rep['console']['errors']) + len(rep['console']['failed'])}", font=small, fill=(200, 196, 215))
sheet = sheet.crop((0, 0, sheet.width, yy + 40))
out = os.path.join(C, "sealer_anim_sheet.jpg")
sheet.save(out, quality=88)
print("SEALER_SHEET_OK", out, sheet.size)
