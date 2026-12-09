"""Blender's raw animated SEALER GLB -> add the residual morph targets to SEALER_FLEX (bind-space PCA from
export_sealer_anim.py, matched to the exported vertices by rest position) and their weights tracks to both clips; make
every clip start at t = 0. Plain Python; meshopt compression is a separate gltf-transform step.

python finish_sealer_anim.py <raw.glb> <flex.npz> <out.glb>
"""
import sys, json, struct
import numpy as np

RAW, FLEXNPZ, OUT = sys.argv[1:4]
data = open(RAW, "rb").read()
jl = struct.unpack_from("<I", data, 12)[0]
G = json.loads(data[20:20 + jl])
bl = struct.unpack_from("<I", data, 20 + jl)[0]
binb = bytearray(data[28 + jl:28 + jl + bl])
CT = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8, 5122: np.int16}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read(ai):
    a = G["accessors"][ai]
    bv = G["bufferViews"][a["bufferView"]]
    n = NC[a["type"]]
    dt = np.dtype(CT[a["componentType"]])
    stride = bv.get("byteStride", dt.itemsize * n)
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    raw = np.frombuffer(bytes(binb[off:off + stride * a["count"]]), np.uint8).reshape(a["count"], stride)[:, :dt.itemsize * n]
    return raw.copy().view(dt).reshape(a["count"], n)


def add(arr, ctype, atype, minmax=False):
    arr = np.ascontiguousarray(arr)
    while len(binb) % 4:
        binb.append(0)
    G["bufferViews"].append({"buffer": 0, "byteOffset": len(binb), "byteLength": arr.nbytes})
    binb.extend(arr.tobytes())
    a = {"bufferView": len(G["bufferViews"]) - 1, "componentType": ctype, "count": int(arr.shape[0]), "type": atype}
    if minmax:
        f = arr.reshape(arr.shape[0], -1)
        a["min"], a["max"] = f.min(0).tolist(), f.max(0).tolist()
    G["accessors"].append(a)
    return len(G["accessors"]) - 1


rep = {}
# ---- only our two clips (the exporter also writes the source rig's leftover actions, matched by bone name)
dropped = [an["name"] for an in G["animations"] if an["name"] not in ("pose_cycle", "float_idle")]
G["animations"] = [an for an in G["animations"] if an["name"] in ("pose_cycle", "float_idle")]
rep["dropped_animations"] = dropped
# ---- clip times start at 0
for an in G["animations"]:
    ins = sorted({s["input"] for s in an["samplers"]})
    t0 = min(G["accessors"][i]["min"][0] for i in ins)
    for i in ins:
        if abs(t0) > 1e-6:
            a = G["accessors"][i]
            t = read(i)[:, 0] - t0
            ni = add(t.astype(np.float32), 5126, "SCALAR", minmax=True)
            for s in an["samplers"]:
                if s["input"] == i:
                    s["input"] = ni
    rep[an["name"]] = {"t0_removed": t0, "channels": len(an["channels"]),
                       "length_s": max(G["accessors"][s["input"]]["max"][0] for s in an["samplers"])}

# ---- residual morphs
F = np.load(FLEXNPZ, allow_pickle=False)
names = [str(n) for n in F["names"]]
if names:
    yup = lambda v: np.stack([v[..., 0], v[..., 2], -v[..., 1]], -1)
    P0 = np.concatenate([yup(F[n + "__p0"]) for n in names])
    Ks = [F[n + "__basis"].shape[0] for n in names]
    S = len(F["sample_t"])
    # each object has its own PCA: its targets form their own block (objects don't share weights)
    Ktot = sum(Ks)
    basis = np.zeros((Ktot, len(P0), 3), np.float32)
    coef = np.zeros((S, Ktot), np.float32)
    o = k0 = 0
    for n, k in zip(names, Ks):
        m = len(F[n + "__p0"])
        basis[k0:k0 + k, o:o + m] = yup(F[n + "__basis"])
        coef[:, k0:k0 + k] = F[n + "__coef"]
        o += m
        k0 += k
    node_i = next(i for i, nd in enumerate(G["nodes"]) if nd.get("name") == "SEALER_FLEX")
    mesh = G["meshes"][G["nodes"][node_i]["mesh"]]
    from scipy.spatial import cKDTree as KD
    tree = KD(P0)
    worst = 0.0
    for prim in mesh["primitives"]:
        pos = read(prim["attributes"]["POSITION"]).astype(np.float64)
        d, j = tree.query(pos)
        worst = max(worst, float(d.max()))
        prim["targets"] = [{"POSITION": add(basis[k][j].astype(np.float32), 5126, "VEC3", minmax=True)} for k in range(Ktot)]
    mesh["weights"] = [0.0] * Ktot
    mesh.setdefault("extras", {})["targetNames"] = [f"res{k}" for k in range(Ktot)]
    rep["flex"] = {"objects": names, "targets": Ktot, "match_max_dist_m": worst}
    clips = F["sample_clip"]
    ts = F["sample_t"]
    for an in G["animations"]:
        sel = np.nonzero(clips == an["name"])[0]
        if not len(sel):
            continue
        ti = add(ts[sel].astype(np.float32), 5126, "SCALAR", minmax=True)
        oi = add(coef[sel].reshape(-1).astype(np.float32), 5126, "SCALAR")
        an["samplers"].append({"input": ti, "output": oi, "interpolation": "LINEAR"})
        an["channels"].append({"sampler": len(an["samplers"]) - 1, "target": {"node": node_i, "path": "weights"}})

while len(binb) % 4:
    binb.append(0)
G["buffers"][0]["byteLength"] = len(binb)
js = json.dumps(G, separators=(",", ":")).encode()
js += b" " * ((4 - len(js) % 4) % 4)
with open(OUT, "wb") as fo:
    fo.write(struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binb)))
    fo.write(struct.pack("<II", len(js), 0x4E4F534A) + js)
    fo.write(struct.pack("<II", len(binb), 0x004E4942) + bytes(binb))
print("FINISH_OK", OUT, json.dumps(rep))
