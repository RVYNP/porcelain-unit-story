"""The main page with the hi-fi jelly: pair + wide in Modern / PS2 / ASCII per tier on the default sky, the pair camera in
Modern on four more skies, and the per-tier load numbers.

python main_sheet.py ROOT        (ROOT = threejs_v18; shots from web/tools/shoot_jelly_main.mjs verify sheet)

Reads web/checks/main_jelly_hifi/*.png + web/checks/main_jelly_hifi_report.json, writes web/checks/main_jelly_hifi.jpg.
"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont

ROOT = sys.argv[1]
D = os.path.join(ROOT, "web", "checks", "main_jelly_hifi")
REP = json.load(open(os.path.join(ROOT, "web", "checks", "main_jelly_hifi_report.json")))
TW, TH, PAD, LH = 480, 300, 8, 22
try:
    font = ImageFont.truetype("arial.ttf", 15)
    big = ImageFont.truetype("arial.ttf", 18)
except OSError:
    font = big = ImageFont.load_default()
TIERS = ["lite", "full"]
VIEWS = [(m, c) for m in ("modern", "ps2", "ascii") for c in ("pair", "wide")]
SKIES = ["ringed-planet", "eso-milky-way", "ps2-painted", "flat-ff2d95"]
rows = []
for t in TIERS:
    rows.append([(f"{t} · {m} · {c}", os.path.join(D, f"{t}_{m}_{c}.png")) for m, c in VIEWS])
for t in TIERS:
    rows.append([(f"{t} · modern · pair · {s}", os.path.join(D, f"{t}_sky_{s}.png")) for s in SKIES])
perf = {}
for r in REP.get("verify", {}).get("runs", []):
    perf.setdefault(r["tier"], {})[r["mode"]] = r
lines = ["Per tier, cold load of the default page (cache off, 1600x1000, RTX 4070 SUPER headless): download (all page requests), load s, "
         "GPU ms/frame at the pair camera (synchronous frames, 1-px readback), console errors + failed requests"]
for t in TIERS + ["old"]:
    p = perf.get(t, {})
    if not p:
        continue
    lines.append(f"{t}: " + " · ".join(f"{m} {p[m]['downloadMB']} MB, {p[m]['loadMs'] / 1000:.2f} s, {p[m]['bench']['msPerFrame']:.2f} ms, "
                                      f"{len(p[m]['errors']) + len(p[m]['failed'])} err" for m in ("modern", "ps2", "ascii") if m in p))
W = 6 * (TW + PAD) + PAD
H = 40 + len(rows) * (TH + LH + PAD) + len(lines) * 22 + 20
sheet = Image.new("RGB", (W, H), (14, 14, 16))
d = ImageDraw.Draw(sheet)
d.text((PAD, 10), "Main page, hi-fi jelly (?jelly=lite default | full): space scene, ?shot&t=12, default sky (nebula-teal) then four more skies", fill=(235, 235, 240), font=big)
y = 40
for row in rows:
    x = PAD
    for label, p in row:
        if os.path.exists(p):
            sheet.paste(Image.open(p).convert("RGB").resize((TW, TH), Image.LANCZOS), (x, y + LH))
        d.text((x, y + 3), label, fill=(220, 220, 225), font=font)
        x += TW + PAD
    y += TH + LH + PAD
for ln in lines:
    d.text((PAD, y), ln, fill=(220, 220, 225), font=font)
    y += 22
out = os.path.join(ROOT, "web", "checks", "main_jelly_hifi.jpg")
sheet.save(out, quality=88)
print("MAIN_SHEET_OK", out)
