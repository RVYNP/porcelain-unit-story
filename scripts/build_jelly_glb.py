"""Jelly frames (extract_jelly.py npz) -> web/assets/jelly_v3.glb with PCA morph targets.

python build_jelly_glb.py <npz dir> <out.glb> <report.json> [--k-big 16] [--k-small 8]

Each mesh's sampled frames (every 4th of the 192-frame loop) are centred on their mean and decomposed (SVD). The first
K components become glTF morph targets (POSITION + NORMAL deltas); the per-frame coefficients become a LINEAR "weights"
animation with 48 keys + a closing key equal to the first (8.0 s, loops exactly). Linear blending of the weights is
linear blending of the sampled frames' (reconstructed) positions.
Per-vertex bakes ride along: COLOR_0 = diffuse colour, _TRANS = transmission colour, _EMIT = emission x 4 (RGBA8).
Coordinates: J_StagePivot space, Blender Z-up converted to glTF Y-up, metres (the real jelly, ~2 m tall).
"""
import sys, os, json, glob, struct
import numpy as np

a = sys.argv[1:]
SRC, OUT, REP = a[0], a[1], a[2]
KBIG = int(a[a.index("--k-big") + 1]) if "--k-big" in a else 16
KSMALL = int(a[a.index("--k-small") + 1]) if "--k-small" in a else 8
BIG = {"J_Arms", "J_Tentacles"}
ROLE = {"J_Bell": "jelly_bell", "J_Arms": "jelly_arms", "J_Tentacles": "jelly_tentacles", "J_BD2_Gonads": "jelly_gonads",
        "J_BD2_Canals": "jelly_canals", "J_BD2_Rhopalia": "jelly_rhopalia", "J_Manubrium": "jelly_manubrium"}
FPS = 24.0
LOOP_FRAMES = 192

yup = lambda v: np.stack([v[..., 0], v[..., 2], -v[..., 1]], -1)

bin_ = bytearray()
G = {"asset": {"version": "2.0", "generator": "porcelain-unit threejs_v18 build_jelly_glb.py"}, "scene": 0,
     "scenes": [{"nodes": [0], "name": "jelly"}], "nodes": [{"name": "JELLY", "children": []}], "meshes": [],
     "materials": [], "accessors": [], "bufferViews": [], "buffers": [], "animations": []}


def add(arr, ctype, atype, target=None, normalized=False, minmax=False):
    arr = np.ascontiguousarray(arr)
    while len(bin_) % 4:
        bin_.append(0)
    off = len(bin_)
    bin_.extend(arr.tobytes())
    bv = {"buffer": 0, "byteOffset": off, "byteLength": arr.nbytes}
    if target:
        bv["target"] = target
    G["bufferViews"].append(bv)
    n = arr.shape[0]
    acc = {"bufferView": len(G["bufferViews"]) - 1, "componentType": ctype, "count": int(n), "type": atype}
    if normalized:
        acc["normalized"] = True
    if minmax:
        flat = arr.reshape(n, -1)
        acc["min"] = flat.min(0).astype(float).tolist()
        acc["max"] = flat.max(0).astype(float).tolist()
    G["accessors"].append(acc)
    return len(G["accessors"]) - 1


F32, U8, U32 = 5126, 5121, 5125
rgba8 = lambda c, s=1.0: np.concatenate([np.clip(c * s, 0, 1), np.ones((len(c), 1))], 1).__mul__(255).round().astype(np.uint8)
report = {"k_big": KBIG, "k_small": KSMALL, "objects": {}}
times = None
anim = {"name": "loop", "samplers": [], "channels": []}
for f in sorted(glob.glob(os.path.join(SRC, "*.npz"))):
    name = os.path.basename(f)[:-4]
    d = np.load(f)
    P = d["pos"].astype(np.float64)  # S, N, 3
    Nr = d["nrm"].astype(np.float64)
    S, N, _ = P.shape
    K = KBIG if name in BIG else KSMALL
    M = P.mean(0)
    A = (P - M).reshape(S, -1)
    U, s, Vt = np.linalg.svd(A, full_matrices=False)
    W = U[:, :K] * s[:K]  # S x K coefficients
    B = Vt[:K].reshape(K, N, 3)  # position deltas
    rec = M + (W @ Vt[:K]).reshape(S, N, 3)
    err = np.linalg.norm(rec - P, axis=2)
    Nm = Nr.mean(0)
    Bn, *_ = np.linalg.lstsq(W, (Nr - Nm).reshape(S, -1), rcond=None)
    Bn = Bn.reshape(K, N, 3)
    nrec = Nm + (W @ Bn.reshape(K, -1)).reshape(S, N, 3)
    nrec /= np.linalg.norm(nrec, axis=2, keepdims=True)
    nang = np.degrees(np.arccos(np.clip((nrec * Nr / np.linalg.norm(Nr, axis=2, keepdims=True)).sum(2), -1, 1)))
    # linear interpolation in time between the samples vs every frame (probe vertices)
    frames = d["frames"].astype(np.float64)
    pi, pp = d["probe_idx"], d["probe_pos"].astype(np.float64)  # all 192 frames
    recp = rec[:, pi]
    keyf = np.concatenate([frames, [frames[0] + LOOP_FRAMES]])
    recp = np.concatenate([recp, recp[:1]])
    allf = np.arange(1, LOOP_FRAMES + 1, dtype=np.float64)
    j = np.clip(np.searchsorted(keyf, allf, side="right") - 1, 0, len(keyf) - 2)
    t = ((allf - keyf[j]) / (keyf[j + 1] - keyf[j]))[:, None, None]
    lin = recp[j] * (1 - t) + recp[j + 1] * t
    ierr = np.linalg.norm(lin - pp, axis=2)
    # loop seam: frame 192 -> frame 1 against the frame-to-frame step
    seam = np.linalg.norm(d["seam_pos"][1] - d["seam_pos"][0], axis=1)
    steps = np.linalg.norm(np.diff(pp, axis=0), axis=2)
    report["objects"][name] = {
        "verts": int(N), "tris": int(len(d["tri"])), "K": K, "variance_kept": float((s[:K] ** 2).sum() / (s ** 2).sum()),
        "pca_err_mm": {"max": float(err.max() * 1e3), "p99": float(np.percentile(err, 99) * 1e3), "mean": float(err.mean() * 1e3)},
        "normal_err_deg": {"p99": float(np.percentile(nang, 99)), "mean": float(nang.mean())},
        "in_between_err_mm": {"max": float(ierr.max() * 1e3), "p99": float(np.percentile(ierr, 99) * 1e3), "mean": float(ierr.mean() * 1e3)},
        "seam_mm": {"max": float(seam.max() * 1e3), "mean": float(seam.mean() * 1e3)},
        "frame_step_mm": {"max": float(steps.max() * 1e3), "mean": float(steps.mean() * 1e3)},
        "seam_ratio": float(seam.mean() / steps.mean()),
        "motion_max_mm": float(np.linalg.norm(P - M, axis=2).max() * 1e3)}
    # ---- glTF
    pos = yup(M).astype(np.float32)
    nrm = yup(Nm / np.linalg.norm(Nm, axis=1, keepdims=True)).astype(np.float32)
    attrs = {"POSITION": add(pos, F32, "VEC3", 34962, minmax=True), "NORMAL": add(nrm, F32, "VEC3", 34962)}
    if "bake_diff" in d:
        attrs["COLOR_0"] = add(rgba8(d["bake_diff"]), U8, "VEC4", 34962, normalized=True)
        attrs["_TRANS"] = add(rgba8(d["bake_trans"]), U8, "VEC4", 34962, normalized=True)
        attrs["_EMIT"] = add(rgba8(d["bake_emit"], 4.0), U8, "VEC4", 34962, normalized=True)
    targets = []
    for k in range(K):
        targets.append({"POSITION": add(yup(B[k]).astype(np.float32), F32, "VEC3", 34962, minmax=True),
                        "NORMAL": add(yup(Bn[k]).astype(np.float32), F32, "VEC3", 34962)})
    idx = add(d["tri"].astype(np.uint32).reshape(-1), U32, "SCALAR", 34963)
    G["materials"].append({"name": ROLE[name], "pbrMetallicRoughness": {"baseColorFactor": [1, 1, 1, 1], "metallicFactor": 0, "roughnessFactor": 0.3},
                           "doubleSided": True, "extras": {"source": name}})
    G["meshes"].append({"name": ROLE[name], "primitives": [{"attributes": attrs, "indices": idx, "material": len(G["materials"]) - 1, "targets": targets}],
                        "weights": W[0].astype(float).tolist(), "extras": {"targetNames": [f"pc{k}" for k in range(K)]}})
    G["nodes"].append({"name": ROLE[name], "mesh": len(G["meshes"]) - 1})
    node = len(G["nodes"]) - 1
    G["nodes"][0]["children"].append(node)
    if times is None:
        tk = np.concatenate([(frames - 1) / FPS, [LOOP_FRAMES / FPS]]).astype(np.float32)
        times = add(tk, F32, "SCALAR", minmax=True)
    wk = np.concatenate([W, W[:1]]).astype(np.float32).reshape(-1)  # closing key = first key
    anim["samplers"].append({"input": times, "output": add(wk, F32, "SCALAR"), "interpolation": "LINEAR"})
    anim["channels"].append({"sampler": len(anim["samplers"]) - 1, "target": {"node": node, "path": "weights"}})
    print(name, N, "K", K, {k: round(v["max"], 2) if isinstance(v, dict) and "max" in v else v for k, v in report["objects"][name].items() if k in ("pca_err_mm", "in_between_err_mm", "seam_ratio")})
G["animations"].append(anim)
while len(bin_) % 4:
    bin_.append(0)
G["buffers"].append({"byteLength": len(bin_)})
js = json.dumps(G, separators=(",", ":")).encode()
js += b" " * ((4 - len(js) % 4) % 4)
with open(OUT, "wb") as fo:
    fo.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_)))
    fo.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
    fo.write(struct.pack("<II", len(bin_), 0x004E4942) + bytes(bin_))
report["glb_bytes_raw"] = os.path.getsize(OUT)
report["tris"] = sum(v["tris"] for v in report["objects"].values())
report["verts"] = sum(v["verts"] for v in report["objects"].values())
report["keys"] = int(len(frames) + 1)
report["loop_s"] = LOOP_FRAMES / FPS
json.dump(report, open(REP, "w"), indent=1)
print("JELLY_GLB_OK", OUT, report["glb_bytes_raw"], report["tris"], "tris")
