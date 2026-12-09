"""SEALER fingers: numbers for NOTES / the sheets -> blend/sealer_fingers/fingers_report.json
- v1 (three.js, sealer_glb_emu.py) vs Blender's evaluated source gloves: err_v1.json (fingers_error.py)
- stretch per finger over every 12 Hz sample (edge length / rest length): the source deformation vs the fitted glove
- v2's normals vs its own deformed surface, from build_v2.log
python fingers_report.py <threejs_v18 dir>"""
import sys, os, json
import numpy as np

W_ = sys.argv[1]
D = os.path.join(W_, "blend", "sealer_fingers")
F = np.load(os.path.join(D, "probe.npz"))
R = np.load(os.path.join(D, "retarget.npz"))
rep = {"v1_vs_blender": json.load(open(os.path.join(D, "err_v1.json")))["fingers"]}
FING = ("thumb", "index", "middle", "ring", "pinky", "hand", "forearm")
rep["stretch"] = {}
for s in "LR":
    P = F[f"{s}_rest"]
    tri = F[f"{s}_tri"]
    W = R[f"{s}_W"]
    bones = [str(b) for b in R[f"{s}_bones"]]
    lab = np.array([next((f for f in FING if f in bones[j]), "other") for j in W.argmax(1)])
    E = np.unique(np.sort(np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), 1), axis=0)
    l0 = np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1)
    big = l0 > 1e-3  # edges under 1 mm (finger crotches) stretch a lot in relative terms and show nothing
    out = {}
    for name, X in (("source", R[f"{s}_Xsrc"]), ("fitted", R[f"{s}_X"])):
        r = np.linalg.norm(X[:, E[:, 0]] - X[:, E[:, 1]], axis=-1) / l0
        for f in FING:
            m = (lab[E[:, 0]] == f) & big
            out.setdefault(f, {})[name] = {"p99": round(float(np.percentile(r[:, m], 99)), 2), "max": round(float(r[:, m].max()), 2),
                                           "over_1_5x_pct": round(float((r[:, m] > 1.5).mean() * 100), 2)}
    rep["stretch"][s] = out
log = open(os.path.join(D, "build_v2.log")).read()
rep["v2_build"] = json.loads(log[log.index("{"):])
json.dump(rep, open(os.path.join(D, "fingers_report.json"), "w"), indent=1)
for s in "LR":
    for f, v in rep["stretch"][s].items():
        print(s, f"{f:8s}", "source p99 %.2fx max %.2fx >1.5x %.2f%% | fitted p99 %.2fx max %.2fx >1.5x %.2f%%" % (
            v["source"]["p99"], v["source"]["max"], v["source"]["over_1_5x_pct"], v["fitted"]["p99"], v["fitted"]["max"], v["fitted"]["over_1_5x_pct"]))
print("FINGERS_REPORT_OK")
