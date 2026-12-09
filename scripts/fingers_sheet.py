"""SEALER fingers sheets: web/checks/sealer_fingers_<before|after>.jpg
Every check time (pose cycle hold 1-6, mid-move 1-6, float idle 0-14 s), both hands: Blender (the source rig, EEVEE,
same camera) next to three.js Modern on a flat #808080 sky; then PS2 at the hand-to-visor frames, the SEALER visor
camera (Modern + PS2) and story beat 05 (story.html?beat=5&t=12); the numbers at the bottom.
python fingers_sheet.py <threejs_v18 dir> <before|after>"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont

W_, TAG = sys.argv[1:3]
C = os.path.join(W_, "web", "checks", "fingers")
B = os.path.join(W_, "blend", "sealer_fingers")
J = json.load(open(os.path.join(B, "probe.json")))
rep = json.load(open(os.path.join(B, "fingers_report.json")))
font, small = ImageFont.truetype("arial.ttf", 20), ImageFont.truetype("arial.ttf", 14)
T = 240
tags = sorted({k[:-2] for k in J["cams"]}, key=lambda k: (k.startswith("idle"), J["cams"][k + "_R"]["t"]))
label = lambda k: (f"pose cycle {J['cams'][k + '_R']['t']:.2f} s\n" + ("hold pose %s" % k[-1] if "_p" in k else "moving %s→%s" % (k[-1], int(k[-1]) % 6 + 1))) \
    if k.startswith("cyc") else f"float idle {J['cams'][k + '_R']['t']:.1f} s"
H = 60 + len(tags) * (T + 20) + 2 * (T + 20) + 360 + 420
S = Image.new("RGB", (4 * T + 220, H), (16, 16, 20))
d = ImageDraw.Draw(S)
title = {"before": "BEFORE (v1, sealer_r8_anim.glb): three.js reproduces the source glove, which melts in the fist poses; v1 also loses its normals",
         "after": "AFTER (v2, sealer_r8_anim_v2.glb): gloves on a finger skeleton fitted to the glove, the source's finger rotations, clean weights"}[TAG]
d.text((10, 12), title, font=font, fill=(235, 235, 240))
d.text((10, 38), "columns: Blender source L · three.js L · Blender source R · three.js R (same camera, Modern, flat #808080 sky; Blender = EEVEE, grey world)", font=small, fill=(190, 190, 200))
y = 60
for k in tags:
    for i, (src, side) in enumerate(((os.path.join(B, f"blender_{k}_L.png"), "L"), (os.path.join(C, f"{TAG}_modern_{k}_L.png"), "L"),
                                     (os.path.join(B, f"blender_{k}_R.png"), "R"), (os.path.join(C, f"{TAG}_modern_{k}_R.png"), "R"))):
        S.paste(Image.open(src).convert("RGB").resize((T, T), Image.LANCZOS), (i * T, y))
    d.text((4 * T + 8, y + 8), label(k), font=small, fill=(220, 220, 230))
    y += T + 20
# PS2 + visor + story
row = [f"{TAG}_ps2_{k}.png" for k in ("cyc_p1_R", "cyc_p6_R", "idle_08_0_R", "cyc_p5_R")]
for i, f in enumerate(row):
    S.paste(Image.open(os.path.join(C, f)).convert("RGB").resize((T, T), Image.LANCZOS), (i * T, y))
d.text((4 * T + 8, y + 8), "PS2: pose 1 R, pose 6 R,\nfloat 8 s R, pose 5 R", font=small, fill=(220, 220, 230))
y += T + 20
for i, f in enumerate((f"{TAG}_visorcam_modern.png", f"{TAG}_visorcam_ps2.png")):
    S.paste(Image.open(os.path.join(C, f)).convert("RGB").resize((T, T), Image.LANCZOS), (i * T, y))
S.paste(Image.open(os.path.join(C, f"{TAG}_story_beat05.png")).convert("RGB").resize((2 * T, int(2 * T * 720 / 1280)), Image.LANCZOS), (2 * T, y))
d.text((4 * T + 8, y + 8), "SEALER visor camera\n(float idle 8 s) Modern, PS2;\nstory beat 05\n(story.html?beat=5&t=12)", font=small, fill=(220, 220, 230))
y += int(2 * T * 720 / 1280) + 24
# numbers
lines = []
if TAG == "before":
    lines.append("v1 (three.js, CPU replica of its skinning) vs Blender's evaluated source gloves, every 1/8 s of both clips (274 frames), mm / deg:")
    for s in "LR":
        for f, r in rep["v1_vs_blender"][s].items():
            if f == "all":
                continue
            a, sm, bt = r["all_frames"], r["on_samples"], r["between"]
            lines.append(f"  {s} {f:8s} position max {a['max_mm']:5.1f} p99 {a['p99_mm']:4.1f} (on the 12 Hz samples p99 {sm['p99_mm']:.2f}, between {bt['p99_mm']:.1f})   normal p99 {a['normal_p99_deg']:5.1f} max {a['normal_max_deg']:5.1f}")
    lines.append("Positions follow Blender (the between-sample 4-6 mm is the 12 Hz keying of the whole rig); the normals don't: up to 180 deg (morph targets without normals).")
else:
    lines.append("Stretch per finger over all 410 samples (edge length / rest length, edges over 1 mm): source deformation (= Blender = v1) vs v2:")
    for s in "LR":
        for f, v in rep["stretch"][s].items():
            lines.append(f"  {s} {f:8s} source p99 {v['source']['p99']:.2f}x max {v['source']['max']:.2f}x  >1.5x {v['source']['over_1_5x_pct']:5.2f}%   |   v2 p99 {v['fitted']['p99']:.2f}x max {v['fitted']['max']:.2f}x  >1.5x {v['fitted']['over_1_5x_pct']:5.2f}%")
    m = rep["v2_build"]["glove_morphs"]
    lines.append("v2 normals vs its own deformed surface at the samples (after %d / %d normal morphs L / R): p99 %.1f / %.1f deg (without them %.0f / %.0f)" % (
        m["L"]["K"], m["R"]["K"], m["L"]["samples_normal_deg"]["p99"], m["R"]["samples_normal_deg"]["p99"], m["L"]["no_morph_normal_deg"]["p99"], m["R"]["no_morph_normal_deg"]["p99"]))
for i, l in enumerate(lines):
    d.text((10, y + i * 19), l, font=small, fill=(205, 205, 215))
S = S.crop((0, 0, S.width, y + len(lines) * 19 + 20))
S.save(os.path.join(W_, "web", "checks", f"sealer_fingers_{TAG}.jpg"), quality=88)
print("FINGERS_SHEET_OK", TAG, S.size)
