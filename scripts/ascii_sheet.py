"""web/checks/ascii_*.png -> web/checks/ascii_sheet.jpg (ASCII mode: 4 space cameras + the studio x mono / colour /
edges, then three skies). python ascii_sheet.py <threejs_v18 dir>"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont

C = os.path.join(sys.argv[1], "web", "checks")
font, small = ImageFont.truetype("arial.ttf", 18), ImageFont.truetype("arial.ttf", 14)
W, H, LAB = 560, 350, 22
looks = [("mono", "mono green phosphor, edges off"), ("colour", "scene colour on the sky, edges off"), ("edges", "mono + edges  / | \\ _")]
rows = [("wide", "space: wide"), ("pair", "space: pair + bell"), ("face", "space: face + lens"), ("visor", "SEALER visor"),
        ("visor6", "SEALER visor · cell 6"), ("studio", "studio: both")]
skies = [("sky_ringed_twotone", "ringed-planet · two-tone sky + edges"), ("sky_flat_ff2d95_blocks", "flat #ff2d95 · blocks ramp, scene colour"),
         ("sky_eso_amber", "eso-milky-way · amber + edges + scanlines")]
S = Image.new("RGB", (W * 3, 50 + (len(rows) + 1) * (H + LAB) + 40), (14, 14, 18))
d = ImageDraw.Draw(S)
d.text((10, 14), "ASCII mode (?mode=ascii) · cell 10 px · 1600x1000 · time frozen at t = 12 s", font=font, fill=(235, 235, 240))
y = 50
for slug, label in rows:
    for i, (look, ll) in enumerate(looks):
        name = f"ascii_studio_{look}.png" if slug == "studio" else f"ascii_{slug}_{look}.png"
        S.paste(Image.open(os.path.join(C, name)).convert("RGB").resize((W, H), Image.LANCZOS), (i * W, y))
        d.text((i * W + 6, y + H + 3), f"{label} · {ll}", font=small, fill=(205, 205, 215))
    y += H + LAB
for i, (f, label) in enumerate(skies):
    S.paste(Image.open(os.path.join(C, f"ascii_{f}.png")).convert("RGB").resize((W, H), Image.LANCZOS), (i * W, y))
    d.text((i * W + 6, y + H + 3), label, font=small, fill=(205, 205, 215))
y += H + LAB
r = [x for x in json.load(open(os.path.join(C, "report_ascii.json")))["runs"] if x["kind"] == "ascii"][0]
b = r["bench"]
d.text((10, y + 8), "GPU-bound frame time (pair camera): Modern %.2f ms · ASCII cell 6 / 10 / 16: %.2f / %.2f / %.2f ms · console errors %d"
       % (b["modern"]["msPerFrame"], b["ascii6"]["msPerFrame"], b["ascii10"]["msPerFrame"], b["ascii16"]["msPerFrame"],
          len(r["console"]["errors"]) + len(r["console"]["failed"])), font=small, fill=(200, 200, 210))
S.save(os.path.join(C, "ascii_sheet.jpg"), quality=90)
print("ASCII_SHEET_OK", S.size)

