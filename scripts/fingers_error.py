"""Per-finger glove error of a SEALER animation GLB (as three.js deforms it, sealer_glb_emu.py) against the source rig
(blend/sealer_fingers/probe.npz: Blender's evaluated gloves every 1/8 s of both clips).

python fingers_error.py <glb (not meshopt)> <probe.npz> <out.json> [mesh node names, default SEALER_FLEX]
Position error (mm) and shading-normal error (deg) per glove / finger, split into frames that fall on the 12 Hz export
samples and frames between them; also the worst frames."""
import sys, json, os
import numpy as np
from scipy.spatial import cKDTree as KD

sys.path.insert(0, os.path.dirname(__file__))
from sealer_glb_emu import GLB, to_blender

GLBP, NPZ, OUT = sys.argv[1:4]
NODES = sys.argv[4:] or ["SEALER_FLEX", "SEALER_GLOVE_L", "SEALER_GLOVE_R"]
g = GLB(GLBP)
F = np.load(NPZ)
grid_clip, grid_t = F["grid_clip"], F["grid_t"]
FINGERS = ("thumb", "index", "middle", "ring", "pinky", "hand", "forearm")


def finger_of(rows):
    lab = []
    for r in rows:
        acc = {}
        for b, w in r:
            f = next((x for x in FINGERS if x in b), "other")
            acc[f] = acc.get(f, 0) + w
        lab.append(max(acc, key=acc.get) if acc else "other")
    return np.array(lab)


sides = {}
for s in "LR":
    sides[s] = {"p0": F[f"{s}_grid_pos"][0].astype(np.float64), "rest": F[f"{s}_rest"].astype(np.float64),
                "finger": finger_of(json.loads(str(F[f"{s}_wrows"])))}
# every glove vertex of the GLB: (mesh node, primitive, vertex) -> (side, blender vertex)
items = []
for nn in NODES:
    try:
        ni, mesh = g.node_mesh(nn)
    except StopIteration:
        continue
    node = g.G["nodes"][ni]
    sk = g.G["skins"][node["skin"]]
    ibm = g.read(sk["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    for pi, prim in enumerate(mesh["primitives"]):
        pd = g.prim_data(prim)
        bind = to_blender(pd["pos"])
        for s in "LR":
            for key in ("p0", "rest"):
                d, j = KD(sides[s][key]).query(bind)
                sel = np.nonzero(d < 2e-5)[0]
                if len(sel) > 0.5 * min(len(bind), len(sides[s][key])) or (len(sel) and len(sel) == len(sides[s][key])):
                    items.append(dict(node=ni, skin=(sk["joints"], ibm), pd=pd, sel=sel, bv=j[sel], side=s, key=key))
                    break
cover = {s: sorted({int(v) for it in items if it["side"] == s for v in it["bv"]}) for s in "LR"}
rep = {"glb": GLBP, "matched": {s: {"blender_verts": len(sides[s]["p0"]), "covered": len(cover[s]),
                                    "glb_verts": int(sum(len(it["sel"]) for it in items if it["side"] == s)),
                                    "bind": sorted({it["key"] for it in items if it["side"] == s})} for s in "LR"}}
E = {s: [] for s in "LR"}
A = {s: [] for s in "LR"}
for fi, (c, t) in enumerate(zip(grid_clip, grid_t)):
    trs, wts = g.sample(str(c), float(t))
    cache = {}
    for it in items:
        joints, ibm = it["skin"]
        S = np.stack([g.world(j, trs, cache) for j in joints]) @ ibm
        mw = wts.get(it["node"])
        pd = it["pd"]
        sub = {k: (v[it["sel"]] if k not in ("targets", "ntargets") else [x[it["sel"]] for x in v]) for k, v in pd.items()}
        p, n = g.deform(sub, S, mw)
        bp = F[f"{it['side']}_grid_pos"][fi][it["bv"]]
        bn = F[f"{it['side']}_grid_nrm"][fi][it["bv"]]
        e = np.linalg.norm(p - bp, axis=1) * 1e3
        a = np.degrees(np.arccos(np.clip((n * bn).sum(1) / (np.linalg.norm(bn, axis=1) + 1e-12), -1, 1)))
        E[it["side"]].append((fi, it["bv"], e))
        A[it["side"]].append((fi, it["bv"], a))
on_sample = np.array([abs(t * 12 - round(t * 12)) < 1e-4 for t in grid_t])
out = {}
for s in "LR":
    fing = sides[s]["finger"]
    nF = len(grid_t)
    pe = np.zeros((nF, len(fing)))
    ae = np.zeros((nF, len(fing)))
    for (fi, bv, e), (_, _, a) in zip(E[s], A[s]):
        np.maximum.at(pe[fi], bv, e)
        np.maximum.at(ae[fi], bv, a)
    cov = np.array(cover[s])
    res = {}
    for f in list(FINGERS) + ["all"]:
        vm = cov if f == "all" else cov[fing[cov] == f]
        if not len(vm):
            continue
        r = {}
        for part, fm in (("all_frames", np.ones(nF, bool)), ("on_samples", on_sample), ("between", ~on_sample)):
            x = pe[fm][:, vm]
            y = ae[fm][:, vm]
            r[part] = {"max_mm": round(float(x.max()), 2), "p99_mm": round(float(np.percentile(x, 99)), 2),
                       "mean_mm": round(float(x.mean()), 3), "normal_p99_deg": round(float(np.percentile(y, 99)), 1),
                       "normal_max_deg": round(float(y.max()), 1)}
        worst = np.argsort(pe[:, vm].max(1))[-3:][::-1]
        r["worst_frames"] = [f"{grid_clip[i]} t={grid_t[i]:.3f} ({pe[i, vm].max():.1f} mm)" for i in worst]
        res[f] = r
    out[s] = res
    # per-frame max (all glove verts) for plots / beat checks
    rep.setdefault("per_frame_max_mm", {})[s] = [round(float(v), 2) for v in pe[:, cov].max(1)]
rep["fingers"] = out
rep["grid"] = [f"{c}:{t:.3f}" for c, t in zip(grid_clip, grid_t)]
json.dump(rep, open(OUT, "w"), indent=1)
for s in "LR":
    print(s, rep["matched"][s])
    for f, r in out[s].items():
        print(f"  {s} {f:8s} all max {r['all_frames']['max_mm']:7.2f} p99 {r['all_frames']['p99_mm']:6.2f} | samples p99 {r['on_samples']['p99_mm']:6.2f} "
              f"| between p99 {r['between']['p99_mm']:6.2f} max {r['between']['max_mm']:7.2f} | normal p99 {r['all_frames']['normal_p99_deg']:5.1f} max {r['all_frames']['normal_max_deg']:5.1f}")
print("FINGERS_ERR_OK", OUT)
