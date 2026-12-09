"""Face layers (straight-alpha PNG, FaceProj space) -> WebP for the web scene.
Transparent texels get the colour of the nearest painted texels (push-pull fill), so mipmaps and linear filtering
don't pull black into the face edges; the alpha channel is kept exactly as Blender uses it.
python face_webp.py <assets/face>"""
import sys, os, glob
import numpy as np
from PIL import Image

d = sys.argv[1]


def push_pull(rgb, a):
    w = (a > 0).astype(np.float32)
    levels = [(rgb * w[..., None], w)]
    while min(levels[-1][1].shape) > 1:
        c, ww = levels[-1]
        h, wd = ww.shape
        c = c[: h // 2 * 2, : wd // 2 * 2].reshape(h // 2, 2, wd // 2, 2, 3).sum((1, 3))
        ww = ww[: h // 2 * 2, : wd // 2 * 2].reshape(h // 2, 2, wd // 2, 2).sum((1, 3))
        levels.append((c, ww))
    fill = levels[-1][0] / np.maximum(levels[-1][1], 1e-6)[..., None]
    for c, ww in reversed(levels[:-1]):
        up = np.repeat(np.repeat(fill, 2, 0), 2, 1)
        up = np.pad(up, ((0, ww.shape[0] - up.shape[0]), (0, ww.shape[1] - up.shape[1]), (0, 0)), mode="edge")
        own = c / np.maximum(ww, 1e-6)[..., None]
        fill = np.where((ww > 0)[..., None], own, up)
    return np.where((a > 0)[..., None], rgb, fill)


for p in sorted(glob.glob(os.path.join(d, "*.png"))):
    im = np.asarray(Image.open(p).convert("RGBA")).astype(np.float32)
    rgb, a = im[..., :3], im[..., 3]
    out = np.dstack([push_pull(rgb, a), a]).clip(0, 255).astype(np.uint8)
    q = p[:-4] + ".webp"
    Image.fromarray(out, "RGBA").save(q, "WEBP", quality=92, alpha_quality=100, method=6)
    print(os.path.basename(q), os.path.getsize(p), "->", os.path.getsize(q))
print("FACE_WEBP_OK")
