"""SEALER v2: the gloves with a finger skeleton fitted to them (glove_retarget.py), in their own skin.

v1 fitted the gloves like every other deformer: per vertex the 4 rig motions that carry it best, then PCA residual
morphs for what that missed (Glove.R 52 mm p99). That reproduced the source's shape, and the source's shape is the
problem: the glove's fingers are weighted to finger chains whose knuckles sit 4-7 cm from the glove's own, so in the
fist poses they swing about pivots outside them and stretch up to 4.6x - in Blender too. On top of that v1's morphs
carried no normals (up to 180 deg wrong).

Here: joints = the fitted chains (source local rotations on glove-fitted joints) + DEF-hand / DEF-forearm, keyed at the
same 12 Hz samples; bind = the glove's rest; weights = glove_retarget.py's (one finger per vertex, smooth joint bands,
top 4); a few POSITION + NORMAL morph targets per glove (PCA over the samples) make three's skinned normals the deformed
surface's own and absorb the 4-influence cut.

python build_sealer_gloves_v2.py <v1 finished glb, not meshopt> <probe.npz> <retarget.npz> <out.glb>
(then: gltf-transform prune + meshopt -> web/assets/sealer_r8_anim_v2.glb)
"""
import sys, json, struct
import numpy as np
from scipy.spatial import cKDTree as KD

SRC, NPZ, RTG, OUT = sys.argv[1:5]
RT = np.load(RTG)
data = open(SRC, "rb").read()
jl = struct.unpack_from("<I", data, 12)[0]
G = json.loads(data[20:20 + jl])
bl = struct.unpack_from("<I", data, 20 + jl)[0]
binb = bytearray(data[28 + jl:28 + jl + bl])
CT = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8, 5122: np.int16}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
F = np.load(NPZ)
rep = {}


def read(ai):
    a = G["accessors"][ai]
    bv = G["bufferViews"][a["bufferView"]]
    n = NC[a["type"]]
    dt = np.dtype(CT[a["componentType"]])
    stride = bv.get("byteStride", dt.itemsize * n)
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    raw = np.frombuffer(bytes(binb[off:off + stride * a["count"]]), np.uint8).reshape(a["count"], stride)[:, :dt.itemsize * n]
    return raw.copy().view(dt).reshape(a["count"], n)


def add(arr, ctype, atype, minmax=False, target=None):
    arr = np.ascontiguousarray(arr)
    while len(binb) % 4:
        binb.append(0)
    bv = {"buffer": 0, "byteOffset": len(binb), "byteLength": arr.nbytes}
    if target:
        bv["target"] = target
    G["bufferViews"].append(bv)
    binb.extend(arr.tobytes())
    a = {"bufferView": len(G["bufferViews"]) - 1, "componentType": ctype, "count": int(arr.shape[0]), "type": atype}
    if minmax:
        f = arr.reshape(arr.shape[0], -1)
        a["min"], a["max"] = f.min(0).tolist(), f.max(0).tolist()
    G["accessors"].append(a)
    return len(G["accessors"]) - 1


yup = lambda v: np.stack([v[..., 0], v[..., 2], -v[..., 1]], -1)
C = np.array([[1, 0, 0, 0], [0, 0, 1, 0], [0, -1, 0, 0], [0, 0, 0, 1]], np.float64)  # Blender -> glTF (y up)
Ci = C.T

# ------------------------------------------------------------------------------------------ 1. gloves out of SEALER_FLEX
flex_i = next(i for i, n in enumerate(G["nodes"]) if n.get("name") == "SEALER_FLEX")
fmesh = G["meshes"][G["nodes"][flex_i]["mesh"]]
p0 = np.concatenate([F["L_grid_pos"][0], F["R_grid_pos"][0]]).astype(np.float64)  # pose 1 = v1's bind
tree = KD(yup(p0))
# residual-morph blocks: names sorted as in export_sealer_anim.py's FLEX (bellows .R x2, Glove.L, Glove.R); K from the
# v1 report, the glove blocks go
K = {"SM_ARM_Bellows_ElbBot.R": 2, "SM_ARM_Bellows_ElbTop.R": 2, "SM_GLOVE_Glove.L": 4, "SM_GLOVE_Glove.R": 6}
order = sorted(K)
keep_t, k0 = [], 0
for n in order:
    if "GLOVE" not in n:
        keep_t += list(range(k0, k0 + K[n]))
    k0 += K[n]
assert k0 == len(fmesh["primitives"][0].get("targets", [])), (k0, len(fmesh["primitives"][0].get("targets", [])))
glove_mat = None
new_prims = []
for prim in fmesh["primitives"]:
    pos = read(prim["attributes"]["POSITION"]).astype(np.float64)
    d, _ = tree.query(pos)
    glove = d < 2e-5
    if glove.any():
        glove_mat = prim.get("material")
    keep = np.nonzero(~glove)[0]
    rep.setdefault("flex_prims", []).append({"verts": len(pos), "glove_verts": int(glove.sum())})
    if not len(keep):
        continue
    remap = -np.ones(len(pos), np.int64)
    remap[keep] = np.arange(len(keep))
    idx = read(prim["indices"]).reshape(-1, 3).astype(np.int64)
    tri = remap[idx]
    tri = tri[(tri >= 0).all(1)]
    np_ = {"attributes": {}, "mode": prim.get("mode", 4)}
    if "material" in prim:
        np_["material"] = prim["material"]
    for k, ai in prim["attributes"].items():
        a = G["accessors"][ai]
        v = read(ai)[keep]
        np_["attributes"][k] = add(v, a["componentType"], a["type"], minmax=(k == "POSITION"), target=34962)
        if a.get("normalized"):
            G["accessors"][-1]["normalized"] = True
    np_["indices"] = add(tri.reshape(-1).astype(np.uint32), 5125, "SCALAR", target=34963)
    np_["targets"] = [{"POSITION": add(read(prim["targets"][t]["POSITION"])[keep], 5126, "VEC3", minmax=True)} for t in keep_t]
    new_prims.append(np_)
fmesh["primitives"] = new_prims
fmesh["weights"] = [0.0] * len(keep_t)
fmesh.setdefault("extras", {})["targetNames"] = [f"res{k}" for k in range(len(keep_t))]
for an in G["animations"]:
    for ch in an["channels"]:
        if ch["target"]["node"] == flex_i and ch["target"]["path"] == "weights":
            s = an["samplers"][ch["sampler"]]
            n_in = G["accessors"][s["input"]]["count"]
            w = read(s["output"]).reshape(n_in, -1)[:, keep_t]
            s["output"] = add(w.reshape(-1).astype(np.float32), 5126, "SCALAR")
rep["flex_targets_kept"] = len(keep_t)

# ------------------------------------------------------------------------------------------ 2. the glove skin
bones = [str(b) for b in RT["L_bones"]] + [str(b) for b in RT["R_bones"]]
rest = np.concatenate([RT["L_rest"], RT["R_rest"]])  # (B,4,4) root space, fitted
posem = np.concatenate([RT["L_pose"], RT["R_pose"]], 1)  # (S,B,4,4)
smp_clip, smp_t = RT["smp_clip"], RT["smp_t"]
assert (smp_t == F["smp_t"]).all()
arm_i = next(i for i, n in enumerate(G["nodes"]) if n.get("name") == "SEALER_ANIM")
joint_nodes = []


def trs(M):
    t = M[:3, 3].copy()
    A = M[:3, :3]
    U, s, Vt = np.linalg.svd(A)  # polar: A = R S
    R = U @ Vt
    if np.linalg.det(R) < 0:
        U[:, -1] *= -1
        R = U @ Vt
    Sm = R.T @ A
    sc = np.diag(Sm).copy()
    shear = float(np.abs(Sm - np.diag(sc)).max())
    w = np.sqrt(max(0.0, 1 + R[0, 0] + R[1, 1] + R[2, 2])) / 2
    if w > 0.1:
        q = np.array([(R[2, 1] - R[1, 2]) / (4 * w), (R[0, 2] - R[2, 0]) / (4 * w), (R[1, 0] - R[0, 1]) / (4 * w), w])
    else:  # near 180 deg: from the largest diagonal term
        i = int(np.argmax(np.diag(R)))
        j, k = (i + 1) % 3, (i + 2) % 3
        s_ = np.sqrt(1 + R[i, i] - R[j, j] - R[k, k]) * 2
        q = np.zeros(4)
        q[i] = s_ / 4
        q[j] = (R[j, i] + R[i, j]) / s_
        q[k] = (R[k, i] + R[i, k]) / s_
        q[3] = (R[k, j] - R[j, k]) / s_
    return t, q / np.linalg.norm(q), sc, shear


max_shear = 0.0
for j, b in enumerate(bones):
    t, q, sc, sh = trs(C @ posem[0, j] @ Ci)
    node = {"name": "GLV_" + b, "translation": t.tolist(), "rotation": q.tolist()}
    if np.abs(sc - 1).max() > 1e-6:
        node["scale"] = sc.tolist()
    G["nodes"].append(node)
    joint_nodes.append(len(G["nodes"]) - 1)
    G["nodes"][arm_i].setdefault("children", []).append(joint_nodes[-1])
ibm = np.stack([np.linalg.inv(C @ rest[j] @ Ci) for j in range(len(bones))])
ibm_i = add(ibm.transpose(0, 2, 1).reshape(len(bones), 16).astype(np.float32), 5126, "MAT4")
G["skins"].append({"name": "SEALER_GLOVES", "joints": joint_nodes, "inverseBindMatrices": ibm_i})
skin_i = len(G["skins"]) - 1
# keys: the same 12 Hz sample times as the rest of the rig (v1's clips start at 0, so do the probe's samples)
for an in G["animations"]:
    sel = np.nonzero(smp_clip == an["name"])[0]
    ti = add(smp_t[sel].astype(np.float32), 5126, "SCALAR", minmax=True)
    for j, b in enumerate(bones):
        T, Q, Sc = [], [], []
        prev = None
        for si in sel:
            t, q, sc, sh = trs(C @ posem[si, j] @ Ci)
            max_shear = max(max_shear, sh)
            if prev is not None and np.dot(prev, q) < 0:
                q = -q
            prev = q
            T.append(t)
            Q.append(q)
            Sc.append(sc)
        for path, vals, typ in (("translation", T, "VEC3"), ("rotation", Q, "VEC4"), ("scale", Sc, "VEC3")):
            if path == "scale" and np.abs(np.array(vals) - 1).max() < 1e-6:
                continue
            oi = add(np.array(vals, np.float32), 5126, typ)
            an["samplers"].append({"input": ti, "output": oi, "interpolation": "LINEAR"})
            an["channels"].append({"sampler": len(an["samplers"]) - 1, "target": {"node": joint_nodes[j], "path": path}})
rep["glove_joints"] = len(bones)
rep["max_shear"] = max_shear

# ------------------------------------------------------------------------------------------ 3. the glove meshes (rest pose)
# Positions: three's 4-influence LBS of the source weights (Blender uses up to 7). Normals: three skins the bind normal
# with the blended matrix, which the source weights break where a fingertip bone shares vertices with the hand at up
# to 164 deg of relative rotation (the curled fist): the blend collapses and the normal points anywhere. Blender
# recomputes normals from the deformed surface. So each glove gets a few morph targets (POSITION + NORMAL, bind space)
# from a PCA over the 410 samples of: the 4-influence position residual, and the bind-space normal that three's
# blended matrix turns into the deformed surface's own normal. Weights keyed at the samples like the bones.
bidx = {b: j for j, b in enumerate(bones)}
Sk = posem @ np.linalg.inv(rest)[None]  # (S,B,4,4) skin matrices, root space


def vnormals(P, tri):
    """angle-weighted vertex normals (Blender's weighting) from the loop triangles"""
    a, b, c = P[tri[:, 0]], P[tri[:, 1]], P[tri[:, 2]]
    fn = np.cross(b - a, c - a)
    fn /= np.linalg.norm(fn, axis=1, keepdims=True) + 1e-20

    def ang(u, v):
        u = u / (np.linalg.norm(u, axis=1, keepdims=True) + 1e-20)
        v = v / (np.linalg.norm(v, axis=1, keepdims=True) + 1e-20)
        return np.arccos(np.clip((u * v).sum(1), -1, 1))
    N = np.zeros_like(P)
    for k, w in ((0, ang(b - a, c - a)), (1, ang(c - b, a - b)), (2, ang(a - c, b - c))):
        np.add.at(N, tri[:, k], fn * w[:, None])
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-20)


NORMAL_P99_DEG = 2.0
trunc, morph_rep = {}, {}
for s in "LR":
    R0 = F[f"{s}_rest"].astype(np.float64)
    tri = F[f"{s}_tri"].astype(np.int64)
    Wside = RT[f"{s}_W"]
    sb = [str(b) for b in RT[f"{s}_bones"]]
    rows = [[(sb[j], float(Wside[v, j])) for j in np.nonzero(Wside[v] > 0)[0]] for v in range(len(Wside))]
    n = len(rows)
    Wf = np.zeros((n, len(bones)))
    W4 = np.zeros((n, len(bones)))
    jw = np.zeros((n, 4), np.int64)
    ww = np.zeros((n, 4))
    lost = np.zeros(n)
    for v, r in enumerate(rows):
        r = sorted(r, key=lambda x: -x[1])
        tot = sum(w for _, w in r)
        lost[v] = sum(w for _, w in r[4:]) / tot
        for b, w in r:
            Wf[v, bidx[b]] = w / tot
        t4 = sum(w for _, w in r[:4])
        for k, (b, w) in enumerate(r[:4]):
            jw[v, k] = bidx[b]
            ww[v, k] = w / t4
            W4[v, bidx[b]] = w / t4
    trunc[s] = {"verts_over_4": int((np.array([len(r) for r in rows]) > 4).sum()), "max_weight_dropped": round(float(lost.max()), 3)}
    Rh = np.concatenate([R0, np.ones((n, 1))], 1)
    S_ = len(Sk)
    X = np.einsum("vb,sbij,vj->svi", Wf, Sk, Rh)[..., :3]  # the source's own deformation (up to 7 influences)
    Nn = np.stack([vnormals(X[i], tri) for i in range(S_)])
    nb = vnormals(R0, tri)
    M4 = np.einsum("vb,sbij->svij", W4, Sk)
    Minv = np.linalg.inv(M4)
    r = np.einsum("svij,svj->svi", Minv, np.concatenate([X, np.ones((S_, n, 1))], -1))[..., :3] - R0[None]
    u = np.einsum("svij,svj->svi", Minv[..., :3, :3], Nn)
    u /= np.linalg.norm(u, axis=-1, keepdims=True)
    dn = u - nb[None]
    WPOS = 20.0  # 1 mm of position residual weighs like 0.02 of normal delta in the PCA
    A = np.concatenate([r.reshape(S_, -1) * WPOS, dn.reshape(S_, -1)], 1)
    U, sv, Vt_ = np.linalg.svd(A, full_matrices=False)
    n0 = np.einsum("svij,vj->svi", M4[..., :3, :3], nb)
    n0 /= np.linalg.norm(n0, axis=-1, keepdims=True)
    a0 = np.degrees(np.arccos(np.clip((n0 * Nn).sum(-1), -1, 1)))
    for K in (4, 8, 12, 16, 20, 24, 32):
        rec = (U[:, :K] * sv[:K]) @ Vt_[:K]
        rp = rec[:, :n * 3].reshape(S_, n, 3) / WPOS
        rn = rec[:, n * 3:].reshape(S_, n, 3)
        xp = np.einsum("svij,svj->svi", M4, np.concatenate([R0[None] + rp, np.ones((S_, n, 1))], -1))[..., :3]
        ep = np.linalg.norm(xp - X, axis=-1) * 1e3
        nn = np.einsum("svij,svj->svi", M4[..., :3, :3], nb[None] + rn)
        nn /= np.linalg.norm(nn, axis=-1, keepdims=True)
        an = np.degrees(np.arccos(np.clip((nn * Nn).sum(-1), -1, 1)))
        if np.percentile(an, 99) <= NORMAL_P99_DEG and np.percentile(ep, 99) < 0.1:
            break
    morph_rep[s] = {"K": K, "samples_pos_mm": {"p99": round(float(np.percentile(ep, 99)), 3), "max": round(float(ep.max()), 2)},
                    "samples_normal_deg": {"p99": round(float(np.percentile(an, 99)), 2), "p999": round(float(np.percentile(an, 99.9)), 1), "max": round(float(an.max()), 1)},
                    "no_morph_normal_deg": {"p99": round(float(np.percentile(a0, 99)), 2), "p999": round(float(np.percentile(a0, 99.9)), 1), "max": round(float(a0.max()), 1)}}
    pos_targets = True  # three only defines USE_MORPHTARGETS (which morph normals need) when POSITION targets exist
    basis = Vt_[:K]
    coef = (U[:, :K] * sv[:K]).astype(np.float32)
    bp = basis[:, :n * 3].reshape(K, n, 3) / WPOS
    bn_ = basis[:, n * 3:].reshape(K, n, 3)
    prim = {"attributes": {"POSITION": add(yup(R0).astype(np.float32), 5126, "VEC3", minmax=True, target=34962),
                           "NORMAL": add(yup(nb).astype(np.float32), 5126, "VEC3", target=34962),
                           "JOINTS_0": add(jw.astype(np.uint16), 5123, "VEC4", target=34962),
                           "WEIGHTS_0": add(ww.astype(np.float32), 5126, "VEC4", target=34962)},
            "indices": add(tri.reshape(-1).astype(np.uint32), 5125, "SCALAR", target=34963), "mode": 4,
            "targets": [({"POSITION": add(yup(bp[k]).astype(np.float32), 5126, "VEC3", minmax=True)} if pos_targets else {}) |
                        {"NORMAL": add(yup(bn_[k]).astype(np.float32), 5126, "VEC3")} for k in range(K)]}
    if glove_mat is not None:
        prim["material"] = glove_mat
    G["meshes"].append({"name": f"SEALER_GLOVE_{s}", "primitives": [prim], "weights": [0.0] * K,
                        "extras": {"targetNames": [f"glove{s}{k}" for k in range(K)]}})
    G["nodes"].append({"name": f"SEALER_GLOVE_{s}", "mesh": len(G["meshes"]) - 1, "skin": skin_i})
    node_i = len(G["nodes"]) - 1
    G["nodes"][arm_i]["children"].append(node_i)
    for an_ in G["animations"]:
        sel = np.nonzero(smp_clip == an_["name"])[0]
        ti = add(smp_t[sel].astype(np.float32), 5126, "SCALAR", minmax=True)
        oi = add(coef[sel].reshape(-1), 5126, "SCALAR")
        an_["samplers"].append({"input": ti, "output": oi, "interpolation": "LINEAR"})
        an_["channels"].append({"sampler": len(an_["samplers"]) - 1, "target": {"node": node_i, "path": "weights"}})
    morph_rep[s]["verts"], morph_rep[s]["tris"] = n, len(tri)
rep["weights_truncated"] = trunc
rep["glove_morphs"] = morph_rep
rep["glove_material"] = G["materials"][glove_mat]["name"] if glove_mat is not None else None

# main.js stands the SEALER on the floor by its pose-1 bounds; v1's were set by its (stretched) gloves. The value three
# measured for v1 rides along so the robot stands exactly where it did (gloves don't move the body).
G["scenes"][0].setdefault("extras", {})["sealerPlaceOffset"] = [-0.15058410167694092, -0.0020000414548415613, -1.1969840654630501]

while len(binb) % 4:
    binb.append(0)
G["buffers"][0]["byteLength"] = len(binb)
js = json.dumps(G, separators=(",", ":")).encode()
js += b" " * ((4 - len(js) % 4) % 4)
with open(OUT, "wb") as fo:
    fo.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binb)))
    fo.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
    fo.write(struct.pack("<II", len(binb), 0x004E4942) + bytes(binb))
print("GLOVES_V2_OK", OUT, json.dumps(rep))
