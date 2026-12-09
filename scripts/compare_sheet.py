"""Blender lookdev renders vs the same shots rebuilt in three.js -> web/checks/compare.jpg (+ compare.json).
Rows: hero, portrait. Columns: Blender (Cycles) | three.js | |difference| x3 (her pixels outlined).
Metrics on her pixels only (three.js flat-white mask, eroded 3 px so edges don't count): mean |dRGB|, mean luma,
CIEDE2000 median/p90; for the default tone mapping (AgX + Medium High Contrast emulation) and plain AgX.
python compare_sheet.py <repo root> <folder with the Blender key renders v18_hero.png, v18_portrait.png>"""
import sys, os, json
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

root = sys.argv[1]
keys = sys.argv[2]
chk = os.path.join(root, "web", "checks")
W, H = 540, 675
font = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 22)


def srgb_to_lab(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    M = np.array([[0.4124564, 0.3575761, 0.1804375], [0.2126729, 0.7151522, 0.0721750], [0.0193339, 0.1191920, 0.9503041]])
    xyz = c @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > (6 / 29) ** 3, np.cbrt(xyz), xyz / (3 * (6 / 29) ** 2) + 4 / 29)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def de2000(l1, l2):
    L1, a1, b1 = l1[..., 0], l1[..., 1], l1[..., 2]
    L2, a2, b2 = l2[..., 0], l2[..., 1], l2[..., 2]
    C1, C2 = np.hypot(a1, b1), np.hypot(a2, b2)
    Cb = (C1 + C2) / 2
    G = 0.5 * (1 - np.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)))
    a1p, a2p = (1 + G) * a1, (1 + G) * a2
    C1p, C2p = np.hypot(a1p, b1), np.hypot(a2p, b2)
    h1p, h2p = np.degrees(np.arctan2(b1, a1p)) % 360, np.degrees(np.arctan2(b2, a2p)) % 360
    dLp, dCp = L2 - L1, C2p - C1p
    dhp = h2p - h1p
    dhp = np.where(dhp > 180, dhp - 360, np.where(dhp < -180, dhp + 360, dhp))
    dhp = np.where(C1p * C2p == 0, 0, dhp)
    dHp = 2 * np.sqrt(C1p * C2p) * np.sin(np.radians(dhp / 2))
    Lbp, Cbp = (L1 + L2) / 2, (C1p + C2p) / 2
    hs = h1p + h2p
    hbp = np.where(C1p * C2p == 0, hs, np.where(np.abs(h1p - h2p) <= 180, hs / 2, np.where(hs < 360, (hs + 360) / 2, (hs - 360) / 2)))
    T = 1 - 0.17 * np.cos(np.radians(hbp - 30)) + 0.24 * np.cos(np.radians(2 * hbp)) + 0.32 * np.cos(np.radians(3 * hbp + 6)) - 0.20 * np.cos(np.radians(4 * hbp - 63))
    SL = 1 + 0.015 * (Lbp - 50) ** 2 / np.sqrt(20 + (Lbp - 50) ** 2)
    SC, SH = 1 + 0.045 * Cbp, 1 + 0.015 * Cbp * T
    RT = -2 * np.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7)) * np.sin(np.radians(60 * np.exp(-((hbp - 275) / 25) ** 2)))
    return np.sqrt((dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH))


rows, metrics = [], {}
for which in ("hero", "portrait"):
    b = Image.open(os.path.join(keys, f"v18_{which}.png")).convert("RGB")
    mask_im = Image.open(os.path.join(chk, f"three_{which}_mask.png")).convert("L").resize(b.size, Image.NEAREST)
    mask = np.asarray(mask_im.filter(ImageFilter.MinFilter(7))) > 128
    A = np.asarray(b).astype(np.float32)
    lum = lambda x: 0.2126 * x[..., 0] + 0.7152 * x[..., 1] + 0.0722 * x[..., 2]
    labA = srgb_to_lab(A[mask])
    m = {"her_pixels": int(mask.sum()), "mean_luma_her_blender": round(float(lum(A[mask]).mean()), 1)}
    for tag, fn in (("agx_mhc", f"three_{which}.png"), ("agx_plain", f"three_{which}_agx_plain.png")):
        B = np.asarray(Image.open(os.path.join(chk, fn)).convert("RGB").resize(b.size, Image.LANCZOS)).astype(np.float32)
        d = np.abs(A - B).mean(2)
        de = de2000(labA, srgb_to_lab(B[mask]))
        m[tag] = {"mean_abs_rgb_her": round(float(d[mask].mean()), 2), "mean_abs_rgb_frame": round(float(d.mean()), 2),
                  "mean_luma_her": round(float(lum(B[mask]).mean()), 1),
                  "dE2000_her_median": round(float(np.median(de)), 2), "dE2000_her_p90": round(float(np.percentile(de, 90)), 2)}
        if tag == "agx_mhc":
            t, dd = Image.fromarray(B.astype(np.uint8)), d
    metrics[which] = m
    heat = Image.fromarray(np.clip(dd * 3, 0, 255).astype(np.uint8)).convert("RGB")
    edge = np.asarray(mask_im.filter(ImageFilter.FIND_EDGES)) > 0
    h = np.asarray(heat).copy()
    h[edge] = (255, 170, 0)
    heat = Image.fromarray(h)
    row = Image.new("RGB", (W * 3, H + 34), (18, 18, 22))
    for i, (im, lab) in enumerate(((b, f"Blender Cycles · v18 {which}"), (t, "three.js r187 · same camera/frame/lights"), (heat, f"|diff| x3 · her dE2000 median {m['agx_mhc']['dE2000_her_median']}"))):
        row.paste(im.resize((W, H), Image.LANCZOS), (i * W, 34))
        ImageDraw.Draw(row).text((i * W + 10, 6), lab, fill=(220, 220, 228), font=font)
    rows.append(row)
sheet = Image.new("RGB", (W * 3, sum(r.height for r in rows)))
y = 0
for r in rows:
    sheet.paste(r, (0, y))
    y += r.height
sheet.save(os.path.join(chk, "compare.jpg"), quality=90)
json.dump(metrics, open(os.path.join(chk, "compare.json"), "w"), indent=1)
print(json.dumps(metrics, indent=1))
print("COMPARE_OK", os.path.join(chk, "compare.jpg"))
