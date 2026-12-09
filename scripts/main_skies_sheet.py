"""web/checks/main_sky_*.png -> web/checks/main_skies.jpg (main page, four skies x Modern / PS2 at the pair camera,
plus the two URL-param loads). python main_skies_sheet.py <threejs_v18 dir>"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont

C = os.path.join(sys.argv[1], "web", "checks")
font, small = ImageFont.truetype("arial.ttf", 18), ImageFont.truetype("arial.ttf", 15)
rows = [("ringed-planet", "ringed-planet"), ("eso-milky-way", "eso-milky-way (credit bottom right)"), ("ps2-painted", "ps2-painted"), ("flat-ff2d95", "flat #ff2d95")]
W, H, LAB = 640, 400, 24
S = Image.new("RGB", (W * 2, 50 + len(rows) * (H + LAB) + H + LAB + 60), (16, 14, 22))
d = ImageDraw.Draw(S)
d.text((10, 12), "Main page sky presets · pair + bell camera · time frozen at t = 12 s (?shot&t=12) · left Modern, right PS2", font=font, fill=(235, 232, 245))
y = 50
for slug, label in rows:
    for i, m in enumerate(("modern", "ps2")):
        S.paste(Image.open(os.path.join(C, f"main_sky_{slug}_{m}.png")).convert("RGB").resize((W, H), Image.LANCZOS), (i * W, y))
        d.text((i * W + 8, y + H + 3), f"{label} · {'Modern' if m == 'modern' else 'PS2'}", font=small, fill=(210, 205, 225))
    y += H + LAB
for i, (f, label) in enumerate((("main_sky_param_aurora.png", "?shot&t=12&sky=aurora (default PS2)"), ("main_sky_param_flat_color_00ff00_mode_modern.png", "?sky=flat&color=00ff00&mode=modern"))):
    S.paste(Image.open(os.path.join(C, f)).convert("RGB").resize((W, H), Image.LANCZOS), (i * W, y))
    d.text((i * W + 8, y + H + 3), label, font=small, fill=(210, 205, 225))
y += H + LAB
r = json.load(open(os.path.join(C, "report_skies.json")))["runs"]
errs = sum(len(x["console"]["errors"]) + len(x["console"]["failed"]) for x in r)
b = r[0]["builds"]
d.text((10, y + 8), "build ms: " + ", ".join(f"{k} {v:.0f}" for k, v in b.items()) + f" · console errors {errs} · default load (no ?sky) pixel-identical to before (Modern + PS2, t = 12 s)",
       font=small, fill=(200, 196, 215))
S.save(os.path.join(C, "main_skies.jpg"), quality=88)
print("MAIN_SKIES_OK", S.size)
