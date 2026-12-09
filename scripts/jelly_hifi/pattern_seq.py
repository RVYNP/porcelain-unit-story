"""Pre-filter the jelly's animated skin pattern for the web (plain Python, CPU).

python pattern_seq.py OUTDIR [--res 512]

Bell (and arms): the skin reads three 192-frame 16-bit sequences through UVMap (the pattern mask folder,
3840x2160, MIRROR): mask (islands), flush, fringe. The skin blurs the mask with 5 taps (centre x2 + 4 at
0.0012 * edge_taps(3) = 0.0036 UV) before its smoothstep; that blur is done here, at full resolution, with the same
bilinear MIRROR taps, so the web only has to smoothstep. Writes
  OUTDIR/pat_full.npy   (192, H, W, 3) uint8  blurred mask, flush, fringe over the full 0..1 UV square (aspect kept: W = 16/9 H)
Tentacles: their skin reads the per-strand atlas (tentacle atlas folder, tatlas_####.png, 240 x 3685 RGB8: the
blurred mask, flush, fringe per strand, already time-smoothed sigma 4 frames). Writes
  OUTDIR/tatlas.npy     (192, 3685, 240, 3) uint8   (resampled later)
"""
import os, sys, json
import numpy as np
from multiprocessing import Pool
from PIL import Image

MASKS = os.environ["JELLY_PATTERN_MASKS"]  # folder of the 3840x2160 mask / flush / fringe sequences
ATLAS = os.environ["JELLY_TENTACLE_ATLAS"]  # folder of tatlas_####.png
OUT = sys.argv[1]
RES = int(sys.argv[sys.argv.index("--res") + 1]) if "--res" in sys.argv else 512
D = 0.0012 * 3.0


def load16(p):
    a = np.asarray(Image.open(p), dtype=np.float32) / 65535.0
    return a


def bilinear_mirror(img, du, dv):
    """Blender image sample at uv + (du, dv) with MIRROR extension and linear interpolation, for every pixel centre."""
    H, W = img.shape
    # pixel centres: u = (x + .5) / W ; Blender's linear lookup: x' = u * W - .5
    x = np.arange(W, dtype=np.float64) + du * W
    y = np.arange(H, dtype=np.float64) + dv * H
    def idx(c, n):
        c0 = np.floor(c).astype(np.int64)
        f = c - c0
        def m(i):
            p = np.mod(i, 2 * n)
            return np.where(p < n, p, 2 * n - 1 - p)
        return m(c0), m(c0 + 1), f
    x0, x1, fx = idx(x, W)
    y0, y1, fy = idx(y, H)
    a = img[y0][:, x0] * (1 - fx) + img[y0][:, x1] * fx
    b = img[y1][:, x0] * (1 - fx) + img[y1][:, x1] * fx
    return a * (1 - fy)[:, None] + b * fy[:, None]


def frame(f):
    m = load16(os.path.join(MASKS, f"mask_{f:04d}.png"))
    # image row 0 = top; Blender v = 0 is the bottom row -> flip so array row 0 = v 0
    m = m[::-1]
    acc = 2 * m
    for du, dv in ((D, 0), (-D, 0), (0, D), (0, -D)):
        acc = acc + bilinear_mirror(m, du, dv)
    acc /= 6.0
    fl = load16(os.path.join(MASKS, f"flush_{f:04d}.png"))[::-1]
    fr = load16(os.path.join(MASKS, f"fringe_{f:04d}.png"))[::-1]
    st = np.stack([acc, fl, fr], -1)
    H = RES
    W = int(round(RES * 16 / 9))
    im = Image.fromarray(np.clip(st * 255 + 0.5, 0, 255).astype(np.uint8)) if False else None
    # area downsample in float (box), then quantise
    sh = st.shape
    out = np.empty((H, W, 3), np.float32)
    for c in range(3):
        out[..., c] = np.asarray(Image.fromarray(st[..., c].astype(np.float32), mode="F").resize((W, H), Image.BOX))
    ta = np.asarray(Image.open(os.path.join(ATLAS, f"tatlas_{f:04d}.png")).convert("RGB"))[::-1]
    return f, np.clip(out * 255 + 0.5, 0, 255).astype(np.uint8), ta


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    W = int(round(RES * 16 / 9))
    pat = np.lib.format.open_memmap(os.path.join(OUT, "pat_full.npy"), "w+", np.uint8, (192, RES, W, 3))
    ta0 = np.asarray(Image.open(os.path.join(ATLAS, "tatlas_0001.png")).convert("RGB"))
    tat = np.lib.format.open_memmap(os.path.join(OUT, "tatlas.npy"), "w+", np.uint8, (192,) + ta0.shape)
    with Pool(8) as pool:
        for f, p, t in pool.imap_unordered(frame, range(1, 193)):
            pat[f - 1] = p
            tat[f - 1] = t
            print("frame", f, flush=True)
    pat.flush(); tat.flush()
    json.dump({"res": [RES, W], "blur_d": D, "atlas_shape": list(ta0.shape)}, open(os.path.join(OUT, "pattern_seq.json"), "w"))
    print("PATTERN_SEQ_OK")
