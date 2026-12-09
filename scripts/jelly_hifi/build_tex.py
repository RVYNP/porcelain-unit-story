"""Pack the hi-fi jelly's colour for the web (plain Python). Run after bake_channels.py and pattern_seq.py.

python build_tex.py BAKE PAT OUT_ASSETS_DIR

1. Channel textures (RGBA8, raw + gzip): the baked shader inputs per part, at pattern state S0 plus the flush deltas
   and the glow weights; see CHANNELS below. Colour channels are stored sRGB-encoded (sampled as SRGB8_ALPHA8),
   everything else linear with a per-channel scale/offset in tex.json.
2. Pattern sequences (RGBA8 texture arrays):
   pat_skin  the bell + arms pattern over UVMap u 0.15..0.8325 (the range both read), 96 layers: R = blurred mask of
             frame 2L, G = flush 2L, B = fringe 2L, A = blurred mask of frame 2L+1 (the mask keeps all 192 frames)
   pat_tent  the tentacle atlas, 48 layers (time-smoothed sigma 4 in the source): R,G,B = frame 4L, A = mask of 4L+2;
             rows resampled 3685 -> 921 (1.6 mm along the strand)
Writes tex.json + tex_*.bin.gz + pat_*.bin.gz. Prints BUILD_TEX_OK.
"""
import sys, os, json, gzip
import numpy as np
from PIL import Image

BAKE, PAT, OUT = sys.argv[1:4]
os.makedirs(OUT, exist_ok=True)
BJ = {}
for fn in os.listdir(BAKE):
    if fn.startswith("bake_channels") and fn.endswith(".json"):
        j = json.load(open(os.path.join(BAKE, fn)))
        for k, v in j["parts"].items():
            if k not in BJ or len(fn) < len(BJ[k]["_src"]):      # the single-part re-bakes win (bake_channels_bell.json)
                BJ[k] = dict(v, _src=fn)
MAN = {"textures": {}, "consts": {}, "patterns": {}}
SIZE = {"file": 0, "gpu": 0}


def ch(part, key, state="S0", comp=None):
    a = np.load(os.path.join(BAKE, BJ[part]["channels"][key]["files"][state])).astype(np.float32)
    return a if comp is None else a[..., comp]


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - 0.055)


def half(a):
    H, W = a.shape[:2]
    return a.reshape(H // 2, 2, W // 2, 2, -1).mean((1, 3))


def write_u8(name, arr):
    fn = f"{name}.bin.gz"
    with gzip.open(os.path.join(OUT, fn), "wb", compresslevel=9) as f:
        f.write(np.ascontiguousarray(arr).tobytes())
    sz = os.path.getsize(os.path.join(OUT, fn))
    SIZE["file"] += sz
    return fn, sz


def tex(part, name, chans, res="full", srgb_rgb=False):
    """chans: 4 entries, each (array HxW or HxWx3 slice) or None; vector entries take 3 slots."""
    cols, desc = [], []
    for c in chans:
        if c is None:
            continue
        lab, a = c
        a = a if a.ndim == 3 else a[..., None]
        if res == "half":
            a = half(a)
        for i in range(a.shape[-1]):
            v = a[..., i]
            if srgb_rgb and len(cols) < 3:
                q = srgb(v); sc, of = 1.0, 0.0
                desc.append({"ch": lab + ("" if a.shape[-1] == 1 else "xyz"[i]), "srgb": True})
            else:
                lo, hi = float(v.min()), float(v.max())
                if hi - lo < 1e-6:
                    hi = lo + 1e-6
                if lo >= 0 and hi <= 1:
                    lo, hi = 0.0, 1.0
                q = (v - lo) / (hi - lo); sc, of = hi - lo, lo
                desc.append({"ch": lab + ("" if a.shape[-1] == 1 else "xyz"[i]), "scale": sc, "offset": of})
            cols.append(np.clip(np.round(q * 255), 0, 255).astype(np.uint8))
    while len(cols) < 4:
        cols.append(np.zeros_like(cols[0]))
        desc.append({"ch": None})
    img = np.stack(cols, -1)
    key = f"{part}_{name}"
    fn, sz = write_u8("tex_" + key, img)
    MAN["textures"][key] = {"file": fn, "width": img.shape[1], "height": img.shape[0], "srgb": srgb_rgb, "channels": desc, "file_bytes": sz}
    SIZE["gpu"] += img.nbytes * 4 // 3
    print("tex", key, img.shape, sz / 1e6, "MB", flush=True)


def glow_weights(part, pre, side=None, back_col=None):
    """Emission at SF / SR = colour x per-texel weight: returns [(col, k, residual)] for SF, SR; with `side` (bool
    HxW, True = bell subumbrella) the colour is fitted per side and returned as [col_front, col_back]. back_col: the
    subumbrella's Emission Color is a constant (inner_color) and was baked as 0; its strength channel carries the glow."""
    out = []
    for st in ("SF", "SR"):
        strength = ch(part, pre + "Emission Strength", st)[..., :1]
        e = ch(part, pre + "Emission Color", st) * strength
        if back_col is not None:
            e = np.where(side[..., None], np.asarray(back_col, np.float32)[None, None] * strength, e)
        masks = [np.ones(e.shape[:2], bool)] if side is None else [~side, side]
        k = np.zeros(e.shape[:2], np.float32)
        cols, res = [], 0.0
        for m in masks:
            flat = e[m]
            col = flat[np.argmax(flat.sum(1))] if flat.sum() > 0 else np.zeros(3, np.float32)
            kk = (flat @ col) / max(float(col @ col), 1e-12)
            k[m] = kk
            res = max(res, float(np.abs(flat - kk[:, None] * col[None]).max()))
            cols.append(np.asarray(col).tolist())
        out.append((cols[0] if side is None else cols, k, res))
    return out


def skin(part, pre, isl_pre, extra=(), side=None, back_col=None):
    base0 = ch(part, pre + "Base Color"); dbase = ch(part, pre + "Base Color", "SF") - base0
    coat0 = ch(part, pre + "Coat Tint"); dcoat = ch(part, pre + "Coat Tint", "SF") - coat0
    (colF, kF, rF), (colR, kR, rR) = glow_weights(part, pre, side, back_col)
    one = lambda key: ch(part, key, comp=0)  # noqa: E731
    tex(part, "A", [("base", base0), ("trans", one(pre + "Transmission Weight"))], srgb_rgb=True)
    tex(part, "B", [("coatTint", coat0), ("coat", one(pre + "Coat Weight"))], res="half", srgb_rgb=True)
    tex(part, "C", [("dBaseF", dbase), ("sss", one(pre + "Subsurface Weight"))], res="half")
    tex(part, "D", [("dCoatF", dcoat), ("spec", one(pre + "Specular IOR Level"))], res="half")
    tex(part, "E", [("nrm", ch(part, pre + "Normal")), ("kF", kF)])
    tex(part, "F", [("nrmIsl", ch(part, isl_pre + "Normal")), ("kR", kR)])
    g = [("rough", one(pre + "Roughness")) if pre + "Roughness" in BJ[part]["channels"] else None,
         ("coatRough", one(pre + "Coat Roughness")) if pre + "Coat Roughness" in BJ[part]["channels"] else None,
         ("islSpec", one(isl_pre + "Specular IOR Level"))] + list(extra)
    tex(part, "G", [x for x in g if x is not None][:4], res="half")
    MAN["consts"][part] = {"glowF": colF, "glowR": colR, "glow_fit_residual": [rF, rR]}


def isl_amount(part, key):
    return float(ch(part, key, "SI", 0).max())


# ------------------------------------------------------------------ bell / arms / tentacles / manubrium
_W = BJ["bell"]["res"][0]
_side = np.zeros((BJ["bell"]["res"][1], _W), bool)
_side[:, _W // 2:] = True                                    # BakeUV: exumbrella left half, subumbrella right half
skin("bell", "L0:", "L1:", side=_side, back_col=[0.9047, 0.4508, 0.6038])   # JV3_bell_Back: Emission Color = inner_color
MAN["consts"]["bell"].update(isl_amount=isl_amount("bell", "fac:JV3_Skin/Mix Shader.001"))
skin("arms", "L0:", "L1:")
MAN["consts"]["arms"].update(isl_amount=isl_amount("arms", "fac:JV3_Skin/Mix Shader.001"))
tex("arms", "H", [("cream", ch("arms", "fac:Mix Shader.002", comp=0)), ("creamGlow", ch("arms", "L7:Strength", comp=0))], res="half")
tex("arms", "I", [("nrmCream", ch("arms", "L4:Normal"))])
skin("tent", "L1:", "L2:", extra=[("skin", ch("tent", "fac:JV3_Skin/Mix Shader.001", comp=0))])
MAN["consts"]["tent"].update(isl_amount=isl_amount("tent", "fac:JV3_Skin/Mix Shader"))
tex("manu", "A", [("nrm", ch("manu", "L0:Normal")), ("sss", ch("manu", "L0:Subsurface Weight", comp=0))])
tex("manu", "B", [("trans", ch("manu", "L0:Transmission Weight", comp=0)), ("glow", ch("manu", "L0:Emission Strength", comp=0))])

# ------------------------------------------------------------------ pattern sequences
pj = json.load(open(os.path.join(PAT, "pattern_seq.json")))
pat = np.load(os.path.join(PAT, "pat_full.npy"), mmap_mode="r")         # (192, 512, 910, 3), row 0 = v 0
H0, W0 = pat.shape[1:3]
U0, U1 = 0.15, 0.8325
x0, x1 = int(np.floor(U0 * W0)), int(np.ceil(U1 * W0))
H, Wc = 448, int(round((x1 - x0) * 448 / H0))
lay = np.empty((96, H, Wc, 4), np.uint8)
for L in range(96):
    for k, f in ((0, 2 * L), (1, 2 * L + 1)):
        crop = np.asarray(pat[f, :, x0:x1]).astype(np.float32)
        rs = np.stack([np.asarray(Image.fromarray(crop[..., c], mode="F").resize((Wc, H), Image.BOX)) for c in range(3)], -1)
        q = np.clip(np.round(rs), 0, 255).astype(np.uint8)
        if k == 0:
            lay[L, ..., :3] = q
        else:
            lay[L, ..., 3] = q[..., 0]
d = lay.copy(); d[1:] = lay[1:] - lay[:-1]                               # frame delta (mod 256)
fn, sz = write_u8("pat_skin", d)
MAN["patterns"]["skin"] = {"file": fn, "layers": 96, "width": Wc, "height": H, "u0": x0 / W0, "u1": x1 / W0, "delta": True,
                           "frames_per_layer": 2, "file_bytes": sz, "note": "RGB = mask/flush/fringe of frame 2L, A = mask of 2L+1"}
SIZE["gpu"] += lay.nbytes
print("pat_skin", lay.shape, sz / 1e6, "MB", flush=True)
ta = np.load(os.path.join(PAT, "tatlas.npy"), mmap_mode="r")             # (192, 3685, 240, 3), row 0 = v 0
R2 = 921
lay = np.empty((48, R2, ta.shape[2], 4), np.uint8)
for L in range(48):
    for k, f in ((0, 4 * L), (1, 4 * L + 2)):
        a = np.asarray(ta[f]).astype(np.float32)
        rs = np.stack([np.asarray(Image.fromarray(a[..., c], mode="F").resize((ta.shape[2], R2), Image.BOX)) for c in range(3)], -1)
        q = np.clip(np.round(rs), 0, 255).astype(np.uint8)
        if k == 0:
            lay[L, ..., :3] = q
        else:
            lay[L, ..., 3] = q[..., 0]
d = lay.copy(); d[1:] = lay[1:] - lay[:-1]
fn, sz = write_u8("pat_tent", d)
MAN["patterns"]["tent"] = {"file": fn, "layers": 48, "width": int(ta.shape[2]), "height": R2, "delta": True, "frames_per_layer": 4,
                           "file_bytes": sz, "atlas": {"rows": 3685, "rows_per_m": 2500.0, "ns": 24, "r": 8, "cols": 240},
                           "note": "RGB = frame 4L, A = mask of frame 4L+2"}
SIZE["gpu"] += lay.nbytes
print("pat_tent", lay.shape, sz / 1e6, "MB", flush=True)
MAN["bytes"] = SIZE
json.dump(MAN, open(os.path.join(OUT, "tex.json"), "w"), indent=1)
print("BUILD_TEX_OK", SIZE)
