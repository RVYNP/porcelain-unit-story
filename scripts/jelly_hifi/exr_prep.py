"""Unpack the linear compare renders for the lab and the compare sheet. Plain Python with OpenImageIO (Blender's bundled
Python has it: run with $BLENDER_PY, no bpy).

python exr_prep.py ROOT

render/out_lin_<cam>_f###/lin_<cam>_####.exr (parts full / plate / haze) -> web/checks/jelly_hifi/lin/<cam>_f###_<layer>.bin
render/out_pano/pano_jelly_0001.exr -> web/checks/jelly_hifi/lin/pano.bin
Each .bin is float16 RGBA, rows top to bottom, with a .json of its size. Also writes <cam>_f###.npz (float32) for
compare_sheet.py. Prints EXR_PREP_OK.
"""
import sys, os, json
import numpy as np
import OpenImageIO as oiio

ROOT = sys.argv[1]
RD = os.path.join(ROOT, "scripts", "jelly_hifi", "render")
OUT = os.path.join(ROOT, "web", "checks", "jelly_hifi", "lin")
os.makedirs(OUT, exist_ok=True)


def parts(path):
    inp = oiio.ImageInput.open(path)
    res, k = {}, 0
    while inp.seek_subimage(k, 0):  # parts: <layer>.Combined (denoised), <layer>.Noisy Image (skipped)
        s = inp.spec()
        ch = s.channelnames[0].split(".")
        if len(ch) < 3 or ch[1] == "Combined":
            name = ch[0] if len(ch) >= 3 else "rgba"
            px = inp.read_image(k, 0, 0, s.nchannels, oiio.FLOAT).reshape(s.height, s.width, s.nchannels)
            if px.shape[2] == 3:
                px = np.concatenate([px, np.ones(px.shape[:2] + (1,), np.float32)], 2)
            res[name] = px.astype(np.float32)
        k += 1
    inp.close()
    return res


def write(name, a):
    a.astype(np.float16).tofile(os.path.join(OUT, name + ".bin"))
    json.dump({"width": a.shape[1], "height": a.shape[0], "type": "float16 RGBA, rows top to bottom"}, open(os.path.join(OUT, name + ".json"), "w"))


for cam in ("P2_B_4x5", "P2_B_16x9"):
    for f in (1, 64):
        p = os.path.join(RD, f"out_lin_{cam}_f{f:03d}", f"lin_{cam}_{f:04d}.exr")
        if not os.path.exists(p):
            print("missing", p)
            continue
        L = parts(p)
        for k, a in L.items():
            write(f"{cam}_f{f:03d}_{k}", a)
        np.savez_compressed(os.path.join(OUT, f"{cam}_f{f:03d}.npz"), **L)
        print(cam, f, {k: (a.shape, float(a[..., :3].mean())) for k, a in L.items()})
pp = os.path.join(RD, "out_pano", "pano_jelly_0001.exr")
if os.path.exists(pp):
    a = parts(pp)
    a = next(iter(a.values()))
    write("pano", a)
    print("pano", a.shape, float(a[..., :3].mean()))
print("EXR_PREP_OK")
