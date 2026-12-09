"""Blender | web new (full) | web lite | web old for the hi-fi jelly, at the studio cameras P2_B_4x5 / P2_B_16x9, frames 1 and 64.

python compare_sheet.py ROOT        (ROOT = threejs_v18)

Blender: the linear Cycles render (prep_linear.py "full" layer, exr_prep.py -> web/checks/jelly_hifi/lin/<cam>_f###.npz)
through three.js's AgX: the same render as render/out_cmp_* before its compositor (bloom over 1.0 + a vignette), at the
plate's own exposure. Silhouette: render/mask_<cam>_f###.png (Workbench). Web: web/checks/jelly_hifi/cmp_{new,lite,old}_<cam>_f###.png
(the lab over the linear Blender plate with Blender's haze, one AgX) and mask_{new,lite,old}_<cam>_f###.png.
Metrics on the jelly (Blender silhouette eroded 2 px): IoU (masks > 50 %), CIEDE2000 median / p90, mean chroma C*ab and
mean L*; lite also vs full (median dE between the two web renders). Writes web/checks/jelly_hifi_compare.jpg + .json.
"""
import sys, os, json
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from scipy import ndimage
from skimage.color import rgb2lab, deltaE_ciede2000

ROOT = sys.argv[1]
RD = os.path.join(ROOT, "scripts", "jelly_hifi", "render")
WC = os.path.join(ROOT, "web", "checks", "jelly_hifi")
OUT = os.path.join(ROOT, "web", "checks")
CAMS = ["P2_B_4x5", "P2_B_16x9"]
FR = [1, 64]
JELLIES = ("new", "lite", "old")
LABEL = {"new": "web new (full)", "lite": "web new (lite)", "old": "web old (GLB)"}


def M3(*cols):
    return np.array(cols).T


S2R = M3([0.6274, 0.0691, 0.0164], [0.3293, 0.9195, 0.0880], [0.0433, 0.0113, 0.8956])
R2S = M3([1.6605, -0.1246, -0.0182], [-0.5876, 1.1329, -0.1006], [-0.0728, -0.0083, 1.1187])
INS = M3([0.856627153315983, 0.137318972929847, 0.11189821299995], [0.0951212405381588, 0.761241990602591, 0.0767994186031903],
         [0.0482516061458583, 0.101439036467562, 0.811302368396859])
OUTS = M3([1.1271005818144368, -0.1413297634984383, -0.14132976349843826], [-0.11060664309660323, 1.157823702216272, -0.11060664309660294],
          [-0.016493938717834573, -0.016493938717834257, 1.2519364065950405])


def agx(c):
    """three.js r187 AgXToneMapping + sRGB encode (what the lab applies once to its linear frame)"""
    c = c[..., :3].astype(np.float64) @ (INS @ S2R).T
    c = np.clip((np.log2(np.maximum(c, 1e-10)) + 12.47393) / (4.026069 + 12.47393), 0, 1)
    x2 = c * c; x4 = x2 * x2
    c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + 0.4298 * x2 + 0.1191 * c - 0.00232
    c = np.clip(np.power(np.maximum(c @ OUTS.T, 0), 2.2) @ R2S.T, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def img(p):
    return np.asarray(Image.open(p).convert("RGB")).astype(np.float32) / 255.0


def mask(p):
    return np.asarray(Image.open(p).convert("L")).astype(np.float32) / 255.0 > 0.5


def luma(a):
    return float((a @ np.array([0.2126, 0.7152, 0.0722])).mean() * 255)


def chroma(lab):
    return float(np.hypot(lab[:, 1], lab[:, 2]).mean())


rows, R = [], {"blender": "linear Cycles render (prep_linear.py 'full') through three.js AgX, before the compositor", "runs": []}
for cam in CAMS:
    for f in FR:
        tag = f"{cam}_f{f:03d}"
        bl = agx(np.load(os.path.join(WC, "lin", f"{tag}.npz"))["full"]).astype(np.float32)
        png = img(os.path.join(RD, f"out_cmp_{cam}_f{f:03d}", f"cmp_{cam}_{f:04d}.png"))
        bm = mask(os.path.join(RD, f"mask_{tag}.png"))
        core = ndimage.binary_erosion(bm, iterations=2)
        labB = rgb2lab(bl[core])
        run = {"cam": cam, "frame": f, "blender_luma": luma(bl[core]), "blender_C": chroma(labB), "blender_L": float(labB[:, 0].mean()),
               "blender_vs_its_composited_png_dE_median": float(np.median(deltaE_ciede2000(labB, rgb2lab(png[core]))))}
        tiles = [("Blender (Cycles, locked)", bl)]
        webs = {}
        for j in JELLIES:
            w = img(os.path.join(WC, f"cmp_{j}_{tag}.png"))
            wm = mask(os.path.join(WC, f"mask_{j}_{tag}.png"))
            webs[j] = w
            labW = rgb2lab(w[core])
            de = deltaE_ciede2000(labB, labW)
            run[j] = {"iou": float((bm & wm).sum() / max((bm | wm).sum(), 1)), "dE_median": float(np.median(de)), "dE_p90": float(np.percentile(de, 90)),
                      "luma": luma(w[core]), "C": chroma(labW), "L": float(labW[:, 0].mean()), "mask_px": int(wm.sum()), "blender_mask_px": int(bm.sum())}
            tiles.append((LABEL[j], w))
        run["lite"]["vs_full_dE_median"] = float(np.median(deltaE_ciede2000(rgb2lab(webs["new"][core]), rgb2lab(webs["lite"][core]))))
        run["lite"]["vs_full_dE_p90"] = float(np.percentile(deltaE_ciede2000(rgb2lab(webs["new"][core]), rgb2lab(webs["lite"][core])), 90))
        R["runs"].append(run)
        ys, xs = np.nonzero(bm)
        H, W = bm.shape
        cx, cy = (xs.min() + xs.max()) / 2, (ys.min() + ys.max()) / 2
        h = (ys.max() - ys.min()) * 1.08
        w_ = h * 0.62
        x0, x1 = int(max(0, cx - w_ / 2)), int(min(W, cx + w_ / 2))
        y0, y1 = int(max(0, cy - h / 2)), int(min(H, cy + h / 2))
        rows.append((tag, run, [(lab, t[y0:y1, x0:x1]) for lab, t in tiles]))

TH = 760
font = ImageFont.load_default()
try:
    small = ImageFont.truetype("arial.ttf", 15)
except OSError:
    small = font
cells = []
for tag, run, tiles in rows:
    ims = []
    for lab, t in tiles:
        im = Image.fromarray((np.clip(t, 0, 1) * 255).astype(np.uint8))
        im = im.resize((int(im.width * TH / im.height), TH), Image.LANCZOS)
        ims.append((lab, im))
    cells.append((tag, run, ims))
cw = max(sum(im.width for _, im in ims) for _, _, ims in cells) + 50
sheet = Image.new("RGB", (cw, len(cells) * (TH + 70) + 60), (14, 14, 16))
d = ImageDraw.Draw(sheet)
d.text((12, 12), "Hi-fi web jelly vs Blender: STUDIO_LOCKED stack3, studio cameras, frames 1 and 64, the plate's own exposure. Web: the lab over the "
       "linear Blender plate + Blender's haze (holdout pass), lit by the set's lamps + the set panorama, one AgX. Metrics on the jelly.", fill=(230, 230, 235), font=small)
y = 50
for tag, run, ims in cells:
    x = 10
    for lab, im in ims:
        sheet.paste(im, (x, y + 30))
        j = next((k for k in JELLIES if LABEL[k] == lab), None)
        if j is None:
            txt = f"{lab} · {tag} · C* {run['blender_C']:.1f} · L* {run['blender_L']:.0f}"
        else:
            r = run[j]
            txt = f"{lab}: IoU {r['iou']:.3f} · dE {r['dE_median']:.1f}/{r['dE_p90']:.1f} · C* {r['C']:.1f} · L* {r['L']:.0f}"
        d.text((x + 4, y + 6), txt, fill=(235, 235, 240), font=small)
        x += im.width + 10
    y += TH + 70
sheet.save(os.path.join(OUT, "jelly_hifi_compare.jpg"), quality=90)
json.dump(R, open(os.path.join(OUT, "jelly_hifi_compare.json"), "w"), indent=1)
for r in R["runs"]:
    print(r["cam"], r["frame"], "Blender C %.1f L %.1f" % (r["blender_C"], r["blender_L"]),
          *["| %s IoU %.3f dE %.2f/%.2f C %.1f L %.1f" % (j, r[j]["iou"], r[j]["dE_median"], r[j]["dE_p90"], r[j]["C"], r[j]["L"]) for j in JELLIES],
          "| lite vs full dE %.2f" % r["lite"]["vs_full_dE_median"])
print("COMPARE_OK")
