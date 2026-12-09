"""SEALER gloves: a finger skeleton fitted to the glove, driven by the source rig's finger rotations, plus clean weights.

Why: the source glove (SM_GLOVE_Glove.L/.R) does not sit on the rig's hand. Its fingers are weighted to DEF finger
chains whose knuckles are 42-69 mm from the glove's own knuckles, and its paint gives fingertip vertices weight on
DEF-hand. When the rig curls a finger into a fist (poses 1 / 5 / 6, float idle 6-10 s), the glove's fingers swing about
pivots outside them, against hand weight up to 164 deg away: in Blender itself the right glove's middle finger
stretches up to 4.6x (edge length) and the hand fuses into a mitten with one long digit. three.js v1 reproduced that
shape (and lost the normals).

Fix (no change to the motion): the glove's own fingers are found from its geometry (geodesic distance from the cuff,
fingertips = persistent maxima, finger = merge-tree branch above its crotch); per finger the source chain is turned onto
the glove finger's centreline (slice centroids), its knuckle put below the crotch and its length scaled to the tip;
every bone keeps its source local rotation at every sample (B'_k = B'_parent * restlocal'_k * delta_k, delta_k =
restlocal_k^-1 * poselocal_k); DEF-hand / DEF-forearm unchanged. Weights: one finger per vertex, smooth blends across
each joint along the child bone (hand -> .01 -> .02 -> .03), palm vertices take their nearest finger's knuckle band,
forearm -> hand across the wrist.

python glove_retarget.py <probe.npz> <handbones.npz> <out.npz> [knuckle half-width m, joint half-width share]
(report: <out>.json)
"""
import sys, json, itertools
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import dijkstra

PROBE, HB, OUT = sys.argv[1:4]
MCP_H = float(sys.argv[4]) if len(sys.argv) > 4 else 0.012  # knuckle (hand -> .01) blend half-width, m
JOINT_H = float(sys.argv[5]) if len(sys.argv) > 5 else 0.45  # finger joints: half-width as a share of the shorter bone
F = np.load(PROBE)
H = np.load(HB)
names = [str(b) for b in H["bones"]]
bi = {b: i for i, b in enumerate(names)}
REST, HEAD, TAIL, POSE = H["rest"], H["head"], H["tail"], H["pose"]
parent = {b: str(p) for b, p in zip(names, H["parent"])}
FINGERS = {"thumb": ["DEF-thumb.01", "DEF-thumb.02", "DEF-thumb.03"]} | \
          {f: [f"DEF-f_{f}.01", f"DEF-f_{f}.02", f"DEF-f_{f}.03"] for f in ("index", "middle", "ring", "pinky")}


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


def rot_between(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    v, c = np.cross(a, b), float(a @ b)
    if np.linalg.norm(v) < 1e-9:
        return np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K * (1 / (1 + c))


out, rep = {}, {}
for s in "LR":
    P = F[f"{s}_rest"].astype(np.float64)
    nV = len(P)
    sfx = "." + s
    hand, fore = "DEF-hand" + sfx, "DEF-forearm" + sfx
    # ---- 1. the glove's own fingers: geodesic distance from the cuff, fingertips = persistent maxima, finger regions =
    # merge-tree branches above their crotch (a component holding exactly one fingertip), the rest is hand / forearm
    tri = F[f"{s}_tri"]
    E = np.unique(np.sort(np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), 1), axis=0)
    l0 = np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1)
    G_ = coo_matrix((np.concatenate([l0, l0]), (np.concatenate([E[:, 0], E[:, 1]]), np.concatenate([E[:, 1], E[:, 0]]))), shape=(nV, nV)).tocsr()
    wr = HEAD[bi[hand]]
    uf = TAIL[bi[fore]] - HEAD[bi[fore]]
    uf /= np.linalg.norm(uf)
    sw = (P - wr) @ uf
    seeds = np.nonzero(sw < sw.min() + 0.005)[0]
    g = dijkstra(G_, indices=seeds, min_only=True)
    nbr = [[] for _ in range(nV)]
    for a_, b_ in E:
        nbr[a_].append(b_)
        nbr[b_].append(a_)
    order = np.argsort(-g)
    par = np.arange(nV)

    def find(x):
        while par[x] != x:
            par[x] = par[par[x]]
            x = par[x]
        return x
    added = np.zeros(nV, bool)
    peak = {}
    pers = {}
    for v in order:  # pass 1: persistence of every maximum (elder rule)
        added[v] = True
        roots = {find(n) for n in nbr[v] if added[n]}
        if not roots:
            peak[v] = v
            continue
        rs = sorted(roots, key=lambda r: -g[peak[r]])
        for r in rs[1:]:
            pers[peak[r]] = g[peak[r]] - g[v]
            par[r] = rs[0]
        par[v] = rs[0]
    top = peak[find(order[0])]
    pers[top] = np.inf
    tips = sorted([p for p, q in pers.items() if q > 0.012], key=lambda p: -g[p])
    if len(tips) != 5:
        raise RuntimeError(f"{s}: {len(tips)} fingertips (persistence > 12 mm): {[round(pers[p] * 1e3) for p in tips]}")
    par = np.arange(nV)
    added[:] = False
    owns = {}
    label = np.full(nV, -1)
    crotch = {}
    for v in order:  # pass 2: a vertex is a finger's while its component holds just that fingertip
        added[v] = True
        roots = {find(n) for n in nbr[v] if added[n]}
        tset = {v} & set(tips)
        for r in roots:
            tset |= owns.pop(r, set())
        for r in roots:
            par[r] = v
        owns[v] = tset
        if len(tset) == 1:
            label[v] = tips.index(next(iter(tset)))
        elif len(tset) > 1:
            for t_ in tset:
                crotch.setdefault(t_, g[v])
    # which source finger each glove fingertip is: nearest extended source chain tip (best permutation)
    flist = list(FINGERS)
    chains = {f: [c + sfx for c in ch] for f, ch in FINGERS.items()}
    src_tip = {f: HEAD[bi[chains[f][0]]] + (TAIL[bi[chains[f][2]]] - HEAD[bi[chains[f][0]]]) * 1.4 for f in flist}
    best_perm = min(itertools.permutations(range(5)), key=lambda pm: sum(np.linalg.norm(P[tips[pm[k]]] - src_tip[f]) for k, f in enumerate(flist)))
    fit = {}
    for k, f in enumerate(flist):
        ti = best_perm[k]
        reg = np.nonzero(label == ti)[0]
        gc0, gt0 = crotch[tips[ti]], g[tips[ti]]
        cents, rad = [], []
        for lo in np.arange(gc0, gt0, 0.004):
            mm = reg[(g[reg] >= lo) & (g[reg] < lo + 0.004)]
            if len(mm) >= 8:
                c = P[mm].mean(0)
                cents.append(c)
                rad.append(np.median(np.linalg.norm(P[mm] - c, axis=1)))
        cents = np.array(cents)
        cc = cents.mean(0)
        _, _, vt = np.linalg.svd(cents - cc)
        ug = vt[0] if (P[tips[ti]] - cc) @ vt[0] > 0 else -vt[0]
        rd = float(np.median(rad))
        tip = cc + ug * ((P[tips[ti]] - cc) @ ug - 0.6 * rd)  # the bone ends inside the fingertip pad
        crt = cc + ug * ((cents[0] - cc) @ ug)  # the crotch on the centreline
        ch = chains[f]
        Ls = [np.linalg.norm(TAIL[bi[b]] - HEAD[bi[b]]) for b in ch]
        BEYOND = 0.5 if f == "thumb" else 0.4  # share of the first bone below the crotch (MCP inside the palm)
        scale = np.linalg.norm(tip - crt) / ((1 - BEYOND) * Ls[0] + Ls[1] + Ls[2])
        base = crt - ug * BEYOND * Ls[0] * scale
        u_src = TAIL[bi[ch[2]]] - HEAD[bi[ch[0]]]
        fit[f] = dict(base=base, tip=tip, scale=scale, rot=rot_between(u_src, ug), radius=rd, u=ug, region=reg)
        rep.setdefault(s, {})[f] = {"scale": round(float(scale), 3), "axis_turn_deg": round(float(np.degrees(np.arccos(np.clip(u_src @ ug / np.linalg.norm(u_src), -1, 1)))), 1),
                                    "knuckle_shift_mm": round(float(np.linalg.norm(base - HEAD[bi[ch[0]]]) * 1e3), 1), "radius_mm": round(rd * 1e3, 1),
                                    "glove_finger_mm": round(float(np.linalg.norm(tip - crt) * 1e3), 1), "region_verts": int(len(reg)),
                                    "tip_persistence_mm": round(float(min(pers[tips[ti]], 1) * 1e3), 1)}
    # fitted rest matrices: bone frames turned by the finger's alignment, heads on the glove centreline, lengths scaled
    bones = [fore, hand] + [b for f in FINGERS for b in chains[f]]
    R2 = {fore: REST[bi[fore]].copy(), hand: REST[bi[hand]].copy()}
    joints = {}
    for f, ch in chains.items():
        ft = fit[f]
        head_ = ft["base"].copy()
        for b in ch:
            M = np.eye(4)
            M[:3, :3] = ft["rot"] @ REST[bi[b]][:3, :3]
            M[:3, 3] = head_
            R2[b] = M
            vec = ft["u"] * np.linalg.norm(TAIL[bi[b]] - HEAD[bi[b]]) * ft["scale"]
            joints[b] = (head_.copy(), vec)
            head_ = head_ + vec
    # ---- 2. pose: every chain bone keeps its source local transform (relative to its parent's rest-local frame)
    B2 = {fore: POSE[:, bi[fore]], hand: POSE[:, bi[hand]]}
    for f, ch in chains.items():
        for b in ch:
            p = parent[b]
            rest_local = np.linalg.inv(REST[bi[p]]) @ REST[bi[b]]
            pose_local = np.linalg.inv(POSE[:, bi[p]]) @ POSE[:, bi[b]]
            delta = np.linalg.inv(rest_local)[None] @ pose_local
            delta[:, :3, 3] *= fit[f]["scale"]
            rest_local2 = np.linalg.inv(R2[p]) @ R2[b]
            B2[b] = B2[p] @ rest_local2[None] @ delta
    # ---- 3. weights: a finger region bends along its own chain only; hand vertices take the nearest finger's knuckle
    # band (skin over the knuckles); forearm -> hand across the wrist
    W = np.zeros((nV, len(bones)))
    col = {b: i for i, b in enumerate(bones)}
    lat = np.stack([np.linalg.norm((P - fit[f]["base"]) - (((P - fit[f]["base"]) @ fit[f]["u"])[:, None] * fit[f]["u"]), axis=1) for f in flist], 1)
    near = lat.argmin(1)
    for k, f in enumerate(flist):
        near[fit[f]["region"]] = k
    for k, f in enumerate(flist):
        m = near == k
        ch = chains[f]
        a_all = []
        for j, b in enumerate(ch):
            head_, vec = joints[b]
            d = vec / np.linalg.norm(vec)
            Lb = np.linalg.norm(vec)
            Lp = np.linalg.norm(joints[ch[j - 1]][1]) if j else Lb
            h = (0.010 if f == "thumb" else MCP_H) if j == 0 else JOINT_H * min(Lb, Lp)
            a_all.append(smooth(-h, h, (P[m] - head_) @ d))
        a0, a1, a2 = a_all
        W[m, col[hand]] += 1 - a0
        W[m, col[ch[0]]] += a0 * (1 - a1)
        W[m, col[ch[1]]] += a0 * a1 * (1 - a2)
        W[m, col[ch[2]]] += a0 * a1 * a2
    aw = smooth(-0.012, 0.012, sw)
    W *= aw[:, None]
    W[:, col[fore]] += 1 - aw
    W[W < 1e-3] = 0
    W /= W.sum(1, keepdims=True)
    # ---- report: stretch (edge strain) of the source vs the fitted skin at every sample
    Sk2 = np.stack([B2[b] @ np.linalg.inv(R2[b])[None] for b in bones], 1)  # (S,B,4,4)
    Ph = np.concatenate([P, np.ones((nV, 1))], 1)
    X2 = np.einsum("vb,sbij,vj->svi", W, Sk2, Ph)[..., :3]
    lab = np.array(["hand" if W[v].argmax() == col[hand] else "forearm" if W[v].argmax() == col[fore] else
                    next(f for f in flist if bones[W[v].argmax()] in chains[f]) for v in range(nV)])
    st2 = np.abs(np.linalg.norm(X2[:, E[:, 0]] - X2[:, E[:, 1]], axis=-1) / l0 - 1)
    # the source's own deformation at the same samples (its weights, its bones) for the same metric
    rows = json.loads(str(F[f"{s}_wrows"]))
    pb = json.load(open(PROBE.replace("probe.npz", "probe.json")))["bones"]
    pbi = {b: i for i, b in enumerate(pb)}
    Wsrc = np.zeros((nV, len(pb)))
    for v, r in enumerate(rows):
        tot = sum(w for _, w in r)
        for b, w in r:
            Wsrc[v, pbi[b]] = w / tot
    Sks = F["bone_pose"] @ np.linalg.inv(F["bone_rest"])[None]
    Xs = np.einsum("vb,sbij,vj->svi", Wsrc, Sks, Ph)[..., :3]
    sts = np.abs(np.linalg.norm(Xs[:, E[:, 0]] - Xs[:, E[:, 1]], axis=-1) / l0 - 1)
    rep.setdefault(s, {})["strain"] = {}
    for f in flist + ["hand", "forearm"]:
        m = lab[E[:, 0]] == f
        rep[s]["strain"][f] = {"source_p99_pct": round(float(np.percentile(sts[:, m], 99) * 100), 1), "source_max_pct": round(float(sts[:, m].max() * 100), 1),
                               "fitted_p99_pct": round(float(np.percentile(st2[:, m], 99) * 100), 1), "fitted_max_pct": round(float(st2[:, m].max() * 100), 1)}
    rep[s]["deviation_from_source_mm"] = {f: {"p50": round(float(np.median(np.linalg.norm(X2 - Xs, axis=-1)[:, lab == f]) * 1e3), 1),
                                              "max": round(float(np.linalg.norm(X2 - Xs, axis=-1)[:, lab == f].max() * 1e3), 1)} for f in flist + ["hand", "forearm"]}
    rep[s]["influences_max"] = int((W > 0).sum(1).max())
    out[f"{s}_bones"] = np.array(bones)
    out[f"{s}_rest"] = np.stack([R2[b] for b in bones])
    out[f"{s}_pose"] = np.stack([B2[b] for b in bones], 1)
    out[f"{s}_W"] = W
    out[f"{s}_X"] = X2.astype(np.float32)
    out[f"{s}_Xsrc"] = Xs.astype(np.float32)
    print(s, json.dumps(rep[s]["strain"]), "max influences", rep[s]["influences_max"])
out["smp_clip"], out["smp_t"] = H["smp_clip"], H["smp_t"]
np.savez_compressed(OUT, **out)
json.dump(rep, open(OUT.replace(".npz", ".json"), "w"), indent=1)
print("GLOVE_RETARGET_OK", OUT)
