"""The lite tier of the hi-fi jelly (?jelly=lite): the same jelly and shaders in about a quarter of the download.

python build_lite.py ROOT SRC BAKE        (ROOT = threejs_v18; SRC / BAKE = export_vat_src.py / bake_channels.py output)

Reads the full tier from ROOT/web/assets/jelly_hifi/ (never changes it) and writes ROOT/web/assets/jelly_hifi/lite/:
  arms       the viewport level instead of the render level: Solidify of the 41,242-vert pc2 cache (82,484 verts,
             164,952 tris) = each cache vertex +- its Solidify offset along the vertex normal (one stencil term), the
             cache normals computed on the GPU (corner-angle fan). Replaces the 329,912-vert subsurf stencil.
  motion     96 of the 192 frames (every 2nd; the GPU interpolates linearly as before), positions only (normals from the
             mesh on the GPU), quantised to 0.05 mm world, coded as 2nd-order frame deltas predicted from the parent
             vertex on a spanning tree of the mesh (codec "d2tree"); tentacle ring frames oct 10:10
  pattern    skin 48 layers at half resolution (272 x 224), tentacles 24 layers at half length resolution
  textures   every channel texture at half resolution
  geometry   the other parts' draw meshes and GPU tables as in the full tier, index / corner tables in uint16 where they fit
Prints errors vs the full tier and BUILD_LITE_OK.
"""
import sys, os, json, gzip
import numpy as np
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import minimum_spanning_tree, breadth_first_order

ROOT, SRC, BAKE = sys.argv[1:4]
FULL = os.path.join(ROOT, "web", "assets", "jelly_hifi")
OUT = os.path.join(FULL, "lite")
os.makedirs(OUT, exist_ok=True)
W_TEX, NF_FULL, NF = 4096, 192, 96
WORLD = 1.4
STEP_WORLD_M = 0.05e-3
G = json.load(open(os.path.join(FULL, "geom.json")))
X = json.load(open(os.path.join(FULL, "tex.json")))
GB = gzip.open(os.path.join(FULL, G["geom_file"])).read()
MAN = {"tier": "lite", "frames": NF, "fps": 12, "tex_width": W_TEX, "parts": {}, "buffers": {}, "vats": {}, "space": G["space"]}
BIN, OFF = [], [0]
REP = {}


def fbuf(name):
    b = G["buffers"][name]
    return np.frombuffer(GB, np.dtype(b["dtype"]), b["bytes"] // np.dtype(b["dtype"]).itemsize, b["offset"]).reshape(b["shape"])


def add(name, arr):
    arr = np.ascontiguousarray(arr)
    if arr.dtype == np.uint32 and arr.size and arr.max() < 65536 and not name.endswith(("hdr", "terms", "bind", "frame")):
        arr = arr.astype(np.uint16)  # widened to uint32 in jelly_hifi.js where a data texture needs it
    pad = (-OFF[0]) % 16
    if pad:
        BIN.append(b"\0" * pad); OFF[0] += pad
    MAN["buffers"][name] = {"offset": OFF[0], "bytes": int(arr.nbytes), "dtype": str(arr.dtype), "shape": list(arr.shape)}
    BIN.append(arr.tobytes()); OFF[0] += arr.nbytes
    return name


def copy_part(part, draw_names):
    """a full-tier part as is (its draw mesh + tables), buffers re-added (uint16 where they fit)"""
    P = json.loads(json.dumps(G["parts"][part]))
    def walk(o):
        if isinstance(o, dict):
            return {k: walk(v) for k, v in o.items()}
        if isinstance(o, str) and o in G["buffers"]:
            return add(o, fbuf(o))
        return o
    return walk(P)


def decode_full_vat(name):
    v = G["vats"][name]
    b = np.frombuffer(gzip.open(os.path.join(FULL, v["file"])).read(), np.uint8)
    S = v["rows_per_frame"] * W_TEX * 4
    n = NF_FULL * S
    z = (b[:n].astype(np.int64) | (b[n:2 * n].astype(np.int64) << 8) | (b[2 * n:].astype(np.int64) << 16)).reshape(NF_FULL, S)
    d = (z >> 1) ^ -(z & 1)
    pos = np.concatenate([d[:1], d[:1] + np.cumsum(np.cumsum(d[1:], 0), 0)], 0)
    return pos.reshape(NF_FULL, -1, 4)[:, :v["texels"]]


def tree(edges, nv, pos):
    """parent of each vertex on a minimum spanning tree of the mesh edges (-1 = root) + an order with parents first"""
    w = np.linalg.norm(pos[edges[:, 0]] - pos[edges[:, 1]], axis=1) + 1e-9
    T = minimum_spanning_tree(coo_matrix((w, (edges[:, 0], edges[:, 1])), shape=(nv, nv)).tocsr())
    T = T + T.T
    par = np.full(nv, -1, np.int64); seen = np.zeros(nv, bool); order = []
    for r in range(nv):
        if seen[r]:
            continue
        o, p = breadth_first_order(T, r, directed=False, return_predecessors=True)
        seen[o] = True; order.append(o); par[o[1:]] = p[o[1:]]
    return par, np.concatenate(order)


def poly_edges(lv, ps):
    st = np.concatenate([[0], np.cumsum(ps)[:-1]]); nxt = np.empty_like(lv)
    for k in np.unique(ps):
        base = st[ps == k][:, None] + np.arange(k)[None]
        nxt[base] = lv[np.roll(base, -1, axis=1)]
    return np.unique(np.sort(np.stack([lv, nxt], 1), 1), axis=0)


def corner_fans(lv, ps, nverts):
    st = np.concatenate([[0], np.cumsum(ps)[:-1]]); nxt = np.empty_like(lv); prv = np.empty_like(lv)
    for k in np.unique(ps):
        base = st[ps == k][:, None] + np.arange(k)[None]
        nxt[base] = lv[np.roll(base, -1, axis=1)]; prv[base] = lv[np.roll(base, 1, axis=1)]
    order = np.argsort(lv, kind="stable")
    cnt = np.bincount(lv, minlength=nverts); s0 = np.concatenate([[0], np.cumsum(cnt)[:-1]])
    return (s0.astype(np.uint32) | (cnt.astype(np.uint32) << 24)), np.stack([nxt[order], prv[order]], 1).astype(np.uint32), int(cnt.max())


def fan_normals(P, lv, ps):  # = the GPU 'fan' kernel (corner angle x corner normal)
    st = np.concatenate([[0], np.cumsum(ps)[:-1]]); nxt = np.empty_like(lv); prv = np.empty_like(lv)
    for k in np.unique(ps):
        base = st[ps == k][:, None] + np.arange(k)[None]
        nxt[base] = lv[np.roll(base, -1, axis=1)]; prv[base] = lv[np.roll(base, 1, axis=1)]
    a = P[nxt] - P[lv]; b = P[prv] - P[lv]; cr = np.cross(a, b)
    ang = np.arccos(np.clip((a * b).sum(1) / np.maximum(np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1), 1e-30), -1, 1))
    n = np.zeros_like(P); np.add.at(n, lv, cr / np.maximum(np.linalg.norm(cr, axis=1, keepdims=True), 1e-20) * ang[:, None])
    return n / np.linalg.norm(n, axis=1, keepdims=True)


def vat_lite(name, q, parent, order):
    """q (NF, n, 4) int -> 2nd-order frame deltas, minus the parent texel's (spanning tree), zigzag, byte planes, gzip"""
    F, n, _ = q.shape
    assert q.min() >= 0 and q.max() < 65536
    rpf = -(-n // W_TEX)
    a = q.astype(np.int64)
    d = a.copy(); d[1:] = a[1:] - a[:-1]
    d2 = d.copy(); d2[2:] = d[2:] - d[1:-1]
    r = d2.copy(); m = parent >= 0
    r[:, m] = d2[:, m] - d2[:, parent[m]]
    z = ((r << 1) ^ (r >> 63)).astype(np.uint64)
    nb = 1 if z.max() < 256 else 2 if z.max() < 65536 else 3
    planes = np.concatenate([((z >> (8 * k)) & 0xff).astype(np.uint8).ravel() for k in range(nb)])
    fn = f"vat_{name}.bin.gz"
    with gzip.open(os.path.join(OUT, fn), "wb", compresslevel=9) as f:
        f.write(planes.tobytes())
    MAN["vats"][name] = {"file": fn, "texels": int(n), "rows_per_frame": rpf, "width": W_TEX, "height": rpf * F, "codec": "d2tree",
                         "planes": nb, "parent": add(f"vat_{name}.parent", parent.astype(np.int32)), "order": add(f"vat_{name}.order", order.astype(np.int32)),
                         "gpu_bytes": int(rpf * W_TEX * 4 * 2 * F), "file_bytes": os.path.getsize(os.path.join(OUT, fn))}
    print("vat", name, n, "texels", nb, "planes", MAN["vats"][name]["file_bytes"] / 1e6, "MB", flush=True)
    return name


def quantise(P):
    lo = P.reshape(-1, 3).min(0)
    st = np.full(3, STEP_WORLD_M / WORLD)
    q = np.round((P - lo) / st).astype(np.int64)
    return q, lo, st


def pos4(q):
    return np.concatenate([q, np.zeros(q.shape[:2] + (1,), np.int64)], -1)


def full_pos(name, part):
    V = decode_full_vat(name)
    P = G["parts"][part] if part else None
    return V, V[..., :3].astype(np.float64) * np.array(P["step"]) + np.array(P["lo"])


EVEN = np.arange(0, NF_FULL, 2)


def interp_err(P):  # world mm of the odd frames vs the linear blend of their even neighbours
    mid = (P[EVEN] + np.roll(P[EVEN], -1, 0)) / 2
    return np.linalg.norm(mid - P[1::2], axis=-1) * WORLD * 1e3

# ------------------------------------------------------------------ bell: positions VAT, normals from the mesh (fan)
Vb, Pb = full_pos("bell", "bell")
tb = np.load(os.path.join(SRC, "bell_topo.npz"))
par, order = tree(poly_edges(tb["loop_vert"], tb["poly_size"]), Pb.shape[1], Pb[0])
q, lo, st = quantise(Pb[EVEN])
bell = copy_part("bell", None)
h, c, mx = corner_fans(tb["loop_vert"], tb["poly_size"], Pb.shape[1])
bell.update({"vat": vat_lite("bell", pos4(q), par, order), "lo": lo.tolist(), "step": st.tolist(),
             "fan": {"hdr": add("bell.fanhdr", h), "corners": add("bell.corners", c), "max": mx}})
MAN["parts"]["bell"] = bell
w = Vb[0, :, 3].astype(np.int64)
o = np.stack([w >> 8, w & 255], -1) / 255 * 2 - 1
z = 1 - np.abs(o[..., 0]) - np.abs(o[..., 1]); t = np.clip(-z, 0, None)
nv = np.stack([o[..., 0] + np.where(o[..., 0] >= 0, -t, t), o[..., 1] + np.where(o[..., 1] >= 0, -t, t), z], -1)
nv /= np.linalg.norm(nv, axis=-1, keepdims=True)
nf = fan_normals(Pb[0], tb["loop_vert"], tb["poly_size"])
ie = interp_err(Pb)
REP["bell"] = {"interp96_world_mm": {"p50": float(np.median(ie)), "p99": float(np.percentile(ie, 99)), "max": float(ie.max())},
               "normal_vs_blender_deg_p99": float(np.percentile(np.degrees(np.arccos(np.clip((nv * nf).sum(1), -1, 1))), 99))}
del Vb, Pb

# ------------------------------------------------------------------ arms: cache VAT + Solidify (one stencil term) at the viewport level
Va, Pa = full_pos("arms", "arms")
bt = np.load(os.path.join(SRC, "arms_base_topo.npz"))
nc = Pa.shape[1]
par, order = tree(bt["edges"].astype(np.int64), nc, Pa[0])
q, lo, st = quantise(Pa[EVEN])
st_ = np.load(os.path.join(SRC, "arms_solid_topo.npz"))
sol1 = np.load(os.path.join(SRC, "arms_solid_pos_f001.npy")).astype(np.float64)
sol64 = np.load(os.path.join(SRC, "arms_solid_pos_f064.npy")).astype(np.float64)
ns = len(sol1)
cidx = np.arange(ns) % nc
assert ns == 2 * nc
N1 = fan_normals(Pa[0], bt["loop_vert"], bt["poly_size"])
beta = ((sol1 - Pa[0][cidx]) * N1[cidx]).sum(1)
N64 = fan_normals(Pa[63], bt["loop_vert"], bt["poly_size"])
e64 = np.linalg.norm(Pa[63][cidx] + beta[:, None] * N64[cidx] - sol64, axis=1) * WORLD * 1e3
hdr = (np.arange(ns, dtype=np.uint32) | (np.uint32(1) << 24))
terms = np.stack([cidx.astype(np.uint32), beta.astype(np.float16).view(np.uint16).astype(np.uint32) << 16], 1)
hb, cb, mb = corner_fans(bt["loop_vert"], bt["poly_size"], nc)
hs, cs, ms = corner_fans(st_["loop_vert"], st_["poly_size"], ns)
# draw: the solid mesh's own UVMap (pattern) and the render mesh's BakeUV at the matching corner (render quad k of a
# solid quad starts at that solid corner: render loop 4 i + i % 4)
bu = np.load(os.path.join(BAKE, "arms_bakeuv.npz"))["bakeuv"]
li = np.arange(len(st_["loop_vert"]))
bake_s = bu[4 * li + li % 4]
lv = st_["loop_vert"]
K = np.concatenate([lv.astype(np.float64)[:, None], st_["uv_UVMap"].astype(np.float64), bake_s.astype(np.float64)], 1)
_, first, inv = np.unique(K, axis=0, return_index=True, return_inverse=True)
inv = inv.ravel()
idx = inv[st_["tri_loops"]].astype(np.uint32)
draw = {"vid": add("arms.vid", lv[first].astype(np.float32)), "index": add("arms.index", idx.ravel()), "verts": int(len(first)), "tris": int(len(idx)),
        "attrs": {"uvP": add("arms.uvP", st_["uv_UVMap"][first].astype(np.float32)), "bakeUV": add("arms.bakeUV", bake_s[first].astype(np.float32))}}
MAN["parts"]["arms"] = {"kind": "stencil", "n": int(ns), "drivers": int(nc), "vat": vat_lite("arms", pos4(q), par, order), "lo": lo.tolist(), "step": st.tolist(),
                        "driver_fan": {"hdr": add("armsc.fanhdr", hb), "corners": add("armsc.corners", cb), "max": mb},
                        "stencil": {"hdr": add("arms.hdr", hdr), "terms": add("arms.terms", terms), "terms_n": int(ns), "max_terms": 1, "exceptions": 0},
                        "fan": {"hdr": add("arms.fanhdr", hs), "corners": add("arms.corners", cs), "max": ms}, "draw": draw}
R = np.load(os.path.join(SRC, "arms_pos.npy"), mmap_mode="r")
lim64 = np.asarray(R[63, :ns], np.float64)
ie = interp_err(Pa)
REP["arms"] = {"viewport_verts": ns, "tris": int(len(idx)), "full_render_verts": G["parts"]["arms"]["n"],
               "solidify_vs_blender_viewport_world_mm_f64": {"p50": float(np.median(e64)), "p99": float(np.percentile(e64, 99)), "max": float(e64.max())},
               "viewport_vs_render_limit_world_mm_f64": {"p50": float(np.median(np.linalg.norm(sol64 - lim64, axis=1) * WORLD * 1e3)),
                                                         "p99": float(np.percentile(np.linalg.norm(sol64 - lim64, axis=1) * WORLD * 1e3, 99)),
                                                         "max": float(np.linalg.norm(sol64 - lim64, axis=1).max() * WORLD * 1e3)},
               "interp96_world_mm": {"p50": float(np.median(ie)), "p99": float(np.percentile(ie, 99)), "max": float(ie.max())}}
del Va, Pa, R

# ------------------------------------------------------------------ tentacles: ring centres + ring frames (oct 10:10)
Vt = decode_full_vat("tent")
Pt = G["parts"]["tent"]
C = Vt[:, 0::2, :3].astype(np.float64) * np.array(Pt["step"]) + np.array(Pt["lo"])
nr = C.shape[1]
gap = np.linalg.norm(C[0, 1:] - C[0, :-1], axis=1)
parR = np.arange(nr) - 1
parR[np.r_[True, gap > 0.02]] = -1  # a new strand
q, lo, st = quantise(C[EVEN])
NB = np.round(Vt[EVEN][:, 1::2, :].astype(np.float64) / 65535 * 1023).astype(np.int64)
tex = np.stack([pos4(q), NB], 2).reshape(NF, nr * 2, 4)
parT = np.full(nr * 2, -1, np.int64)
parT[0::2] = np.where(parR >= 0, 2 * parR, -1); parT[1::2] = np.where(parR >= 0, 2 * parR + 1, -1)
tent = copy_part("tent", None)
tent.update({"vat": vat_lite("tent", tex, parT, np.arange(nr * 2)), "lo": lo.tolist(), "step": st.tolist(), "oct_max": 1023})
MAN["parts"]["tent"] = tent
ie = interp_err(C)
REP["tent"] = {"interp96_world_mm": {"p50": float(np.median(ie)), "p99": float(np.percentile(ie, 99)), "max": float(ie.max())}}
del Vt

# ------------------------------------------------------------------ gonads, canals, rhopalia: as in the full tier (bound to the bell)
for p in ("gonads", "canals", "rhopalia"):
    MAN["parts"][p] = copy_part(p, None)

# ------------------------------------------------------------------ manubrium: base VAT (positions) + its stencil
Vm = decode_full_vat("manu")
Pm = G["parts"]["manu"]
Pmb = Vm[..., :3].astype(np.float64) * np.array(Pm["step"]) + np.array(Pm["lo"])
mt = np.load(os.path.join(SRC, "manu_base_topo.npz"))
par, order = tree(poly_edges(mt["loop_vert"], mt["poly_size"]), Pmb.shape[1], Pmb[0])
q, lo, st = quantise(Pmb[EVEN])
manu = copy_part("manu", None)
manu.update({"vat": vat_lite("manu", pos4(q), par, order), "lo": lo.tolist(), "step": st.tolist()})
MAN["parts"]["manu"] = manu

with gzip.open(os.path.join(OUT, "geom.bin.gz"), "wb", compresslevel=9) as f:
    f.write(b"".join(BIN))
MAN["geom_file"] = "geom.bin.gz"
MAN["geom_bytes"] = OFF[0]
MAN["geom_file_bytes"] = os.path.getsize(os.path.join(OUT, "geom.bin.gz"))
json.dump(MAN, open(os.path.join(OUT, "geom.json"), "w"), indent=1)

# ------------------------------------------------------------------ textures (half resolution) + patterns
XT = {"textures": {}, "consts": X["consts"], "patterns": {}}


def wgz(fn, arr):
    with gzip.open(os.path.join(OUT, fn), "wb", compresslevel=9) as f:
        f.write(np.ascontiguousarray(arr).tobytes())
    return os.path.getsize(os.path.join(OUT, fn))


def half_u8(a, srgb_rgb):
    a = a.astype(np.float64)
    if srgb_rgb:  # average the colour in linear light
        rgb = a[..., :3] / 255
        rgb = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
        a = np.concatenate([rgb, a[..., 3:] / 255], -1)
    else:
        a = a / 255
    H, W = a.shape[:2]
    a = a.reshape(H // 2, 2, W // 2, 2, 4).mean((1, 3))
    if srgb_rgb:
        rgb = a[..., :3]
        a[..., :3] = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(rgb, 1 / 2.4) - 0.055)
    return np.clip(np.round(a * 255), 0, 255).astype(np.uint8)


for k, v in X["textures"].items():
    a = np.frombuffer(gzip.open(os.path.join(FULL, v["file"])).read(), np.uint8).reshape(v["height"], v["width"], 4)
    hh = half_u8(a, v.get("srgb", False))
    fn = f"tex_{k}.bin.gz"
    XT["textures"][k] = dict(v, file=fn, width=hh.shape[1], height=hh.shape[0], file_bytes=wgz(fn, hh))


def undelta(b, layer):
    b = b.copy()
    for o in range(layer, len(b), layer):
        b[o:o + layer] += b[o - layer:o]
    return b


def delta(a):  # (L, ...) uint8 -> frame delta mod 256
    d = a.copy()
    d[1:] = a[1:] - a[:-1]
    return d


for k, v in X["patterns"].items():
    L, H, W = v["layers"], v["height"], v["width"]
    a = undelta(np.frombuffer(gzip.open(os.path.join(FULL, v["file"])).read(), np.uint8), H * W * 4).reshape(L, H, W, 4)
    # full: layer l = RGB of frame F l, A = mask of frame F l + F/2 (skin: F = 2, A = the odd frame's mask)
    # lite: layer l = RGB of full layer 2 l, A = the mask of full layer 2 l + 1 (its R): the frame half a lite layer on
    lite = np.empty((L // 2,) + a.shape[1:], np.uint8)
    lite[..., :3] = a[0::2, ..., :3]
    lite[..., 3] = a[1::2, ..., 0]
    f = lite.astype(np.float64)
    if k == "skin":
        f = f.reshape(L // 2, H // 2, 2, W // 2, 2, 4).mean((2, 4))
    else:  # tentacle atlas: columns are the 8 sides of each strand, keep them; half the rows along the strand
        f = f.reshape(L // 2, H // 2, 2, W, 4).mean(2) if H % 2 == 0 else np.concatenate([f[:, :-1].reshape(L // 2, H // 2, 2, W, 4).mean(2)], 1)
    lite = np.clip(np.round(f), 0, 255).astype(np.uint8)
    fn = f"pat_{k}.bin.gz"
    nv_ = dict(v, file=fn, layers=lite.shape[0], height=lite.shape[1], width=lite.shape[2], frames_per_layer=v["frames_per_layer"] * 2, mid_mask=True,
               note=f"RGB = frame {v['frames_per_layer'] * 2}L, A = mask of frame {v['frames_per_layer'] * 2}L + {v['frames_per_layer']}")
    nv_["file_bytes"] = wgz(fn, delta(lite))
    XT["patterns"][k] = nv_
XT["bytes"] = {"file": sum(t["file_bytes"] for t in XT["textures"].values()) + sum(p["file_bytes"] for p in XT["patterns"].values())}
json.dump(XT, open(os.path.join(OUT, "tex.json"), "w"), indent=1)

files = sorted(os.listdir(OUT))
tot = sum(os.path.getsize(os.path.join(OUT, f)) for f in files)
REP["download_bytes"] = {"total": tot, "geom": MAN["geom_file_bytes"], "vat": sum(v["file_bytes"] for v in MAN["vats"].values()),
                         "textures": sum(t["file_bytes"] for t in XT["textures"].values()), "patterns": sum(p["file_bytes"] for p in XT["patterns"].values()),
                         "per_vat": {k: v["file_bytes"] for k, v in MAN["vats"].items()}}
json.dump(REP, open(os.path.join(ROOT, "scripts", "jelly_hifi", "lite_report.json"), "w"), indent=1)
print(json.dumps(REP, indent=1))
print("BUILD_LITE_OK", tot / 1e6, "MB")
