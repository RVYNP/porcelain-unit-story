"""Pack the hi-fi jelly's motion for the web (plain Python). Run after export_vat_src.py, fit_stencils.py, bake_channels.py.

python build_geom.py SRC BUILD BAKE OUT_ASSETS_DIR

Writes into OUT_ASSETS_DIR (web/assets/jelly_hifi):
  geom.json        manifest: parts, counts, quantisation, texture layouts, buffer table
  geom.bin.gz      every static array (draw meshes, stencils, corner fans, bind data), gzip
  vat_<name>.bin.gz  the per-frame driver textures (RGBA16UI, frames on rows), 2nd-order frame deltas, zigzag,
                   byte planes, gzip (decoded in jelly_hifi.js)
Driver textures, all 192 frames, uint16 positions over the part's bounding box (all frames):
  bell    34,050 verts: xyz + Blender normal (oct 8:8) - gonads, canals and rhopalia are rebuilt from it on the GPU
          with their own Geometry Nodes formulas (BD2_BindSurface / BD2_BindFrame)
  arms    41,242 pc2 cache verts: xyz + cache normal (oct 8:8); the 329,912 render verts are a linear stencil of them
          (fit_stencils.py) + 1,979 exception verts shipped as their own rows (arms_exc)
  tent    7,402 tube rings: texel 0 = centre xyz, texel 1 = ring frame N, B (oct 16:16 each); the 8 verts of a ring
          are centre + r (cos k45 N + sin k45 B), exactly how Curve to Mesh builds them
  manu    3,330 surface-deformed base verts; 13,442 render verts are a linear stencil of them
"""
import sys, os, json, gzip, struct
import numpy as np

SRC, BLD, BAKE, OUT = sys.argv[1:5]
os.makedirs(OUT, exist_ok=True)
NF = 192
W_TEX = 4096
MAN = {"frames": NF, "fps": 24, "tex_width": W_TEX, "parts": {}, "buffers": {}, "vats": {},
       "space": "J_StagePivot, Blender Z-up metres (the group rotates it to Y-up); world = x1.4 in the studio"}
BIN = []
OFF = [0]


def add(name, arr):
    arr = np.ascontiguousarray(arr)
    pad = (-OFF[0]) % 16
    if pad:
        BIN.append(b"\0" * pad); OFF[0] += pad
    MAN["buffers"][name] = {"offset": OFF[0], "bytes": int(arr.nbytes), "dtype": str(arr.dtype), "shape": list(arr.shape)}
    BIN.append(arr.tobytes()); OFF[0] += arr.nbytes
    return name


def oct_enc(n):
    n = n / np.abs(n).sum(-1, keepdims=True)
    x, y, z = n[..., 0], n[..., 1], n[..., 2]
    sx = np.where(x >= 0, 1.0, -1.0); sy = np.where(y >= 0, 1.0, -1.0)
    return np.stack([np.where(z >= 0, x, (1 - np.abs(y)) * sx), np.where(z >= 0, y, (1 - np.abs(x)) * sy)], -1)


def oct88(n):
    o = np.clip(np.round((oct_enc(n.astype(np.float64)) * 0.5 + 0.5) * 255), 0, 255).astype(np.uint16)
    return (o[..., 0] << 8) | o[..., 1]


def oct16(n):
    return np.clip(np.round((oct_enc(n.astype(np.float64)) * 0.5 + 0.5) * 65535), 0, 65535).astype(np.uint16)


def quant(P):
    lo = P.reshape(-1, 3).min(0).astype(np.float64)
    hi = P.reshape(-1, 3).max(0).astype(np.float64)
    st = (hi - lo) / 65535.0
    return np.clip(np.round((P - lo) / st), 0, 65535).astype(np.uint16), lo, st


def vat(name, texels):
    """texels (F, n_texels, 4) uint16 -> padded rows of W_TEX, encoded file."""
    F, n, _ = texels.shape
    rpf = -(-n // W_TEX)
    full = np.zeros((F, rpf * W_TEX, 4), np.uint16)
    full[:, :n] = texels
    a = full.astype(np.int64)
    d = a.copy()
    d[1:] = a[1:] - a[:-1]
    d2 = d.copy()
    d2[2:] = d[2:] - d[1:-1]
    z = ((d2 << 1) ^ (d2 >> 63)).astype(np.uint64)
    assert z.max() < (1 << 24)
    planes = np.concatenate([(z & 0xff).astype(np.uint8).ravel(), ((z >> 8) & 0xff).astype(np.uint8).ravel(), ((z >> 16) & 0xff).astype(np.uint8).ravel()])
    fn = f"vat_{name}.bin.gz"
    with gzip.open(os.path.join(OUT, fn), "wb", compresslevel=9) as f:
        f.write(planes.tobytes())
    MAN["vats"][name] = {"file": fn, "texels": int(n), "rows_per_frame": rpf, "width": W_TEX, "height": rpf * F,
                         "gpu_bytes": int(full.nbytes), "file_bytes": os.path.getsize(os.path.join(OUT, fn))}
    print("vat", name, n, "texels", rpf, "rows/frame", full.nbytes / 1e6, "MB gpu", MAN["vats"][name]["file_bytes"] / 1e6, "MB file", flush=True)
    return name


def corner_fans(loop_vert, poly_size, nverts):
    """Per vertex: its polygon corners (next, prev) - the GPU sums angle x corner normal, Blender's vertex normal."""
    starts = np.concatenate([[0], np.cumsum(poly_size)[:-1]])
    nxt = np.empty_like(loop_vert); prv = np.empty_like(loop_vert)
    for s, n in zip(starts, poly_size):
        idx = np.arange(s, s + n)
        nxt[idx] = loop_vert[np.roll(idx, -1)]
        prv[idx] = loop_vert[np.roll(idx, 1)]
    order = np.argsort(loop_vert, kind="stable")
    cnt = np.bincount(loop_vert, minlength=nverts)
    st = np.concatenate([[0], np.cumsum(cnt)[:-1]])
    assert cnt.max() < 256 and len(loop_vert) < (1 << 24)
    hdr = (st.astype(np.uint32) | (cnt.astype(np.uint32) << 24))
    corners = np.stack([nxt[order], prv[order]], 1).astype(np.uint32)
    return hdr, corners, int(cnt.max())


def draw_mesh(part, topo, loop_attrs, vert_attrs, tri_sel=None):
    """Draw vertices = unique (vertex, loop attributes). Returns dict of buffer names."""
    lv = topo["loop_vert"]
    keys = [lv.astype(np.float64)[:, None]] + [a.reshape(len(lv), -1).astype(np.float64) for a in loop_attrs.values()]
    K = np.concatenate(keys, 1)
    _, first, inv = np.unique(K, axis=0, return_index=True, return_inverse=True)
    inv = inv.ravel()
    tl = topo["tri_loops"] if tri_sel is None else topo["tri_loops"][tri_sel]
    idx = inv[tl].astype(np.uint32)
    d = {"vid": add(f"{part}.vid", lv[first].astype(np.float32)), "index": add(f"{part}.index", idx.ravel()),
         "verts": int(len(first)), "tris": int(len(tl)), "attrs": {}}
    for k, a in loop_attrs.items():
        d["attrs"][k] = add(f"{part}.{k}", a[first].astype(np.float32))
    for k, a in vert_attrs.items():
        d["attrs"][k] = add(f"{part}.{k}", a[lv[first]].astype(np.float32))
    return d


def topo(name):
    return np.load(os.path.join(SRC, f"{name}_topo.npz"))


def bakeuv(name, t):
    b = np.load(os.path.join(BAKE, f"{name}_bakeuv.npz"))
    assert (b["loop_vert"] == t["loop_vert"]).all(), name
    return b["bakeuv"]


# ------------------------------------------------------------------ bell (VAT)
Pb = np.load(os.path.join(SRC, "bell_pos.npy"))
Nb = np.load(os.path.join(SRC, "bell_nrm.npy")).astype(np.float32)
q, lo, st = quant(Pb)
tex = np.concatenate([q, oct88(Nb)[..., None]], -1)
tb = topo("bell")
buv = bakeuv("bell", tb)
MAN["parts"]["bell"] = {"kind": "vat", "n": int(Pb.shape[1]), "vat": vat("bell", tex), "lo": lo.tolist(), "step": st.tolist()}
for slot, nm in ((0, "bell_front"), (1, "bell_back")):
    sel = np.nonzero(tb["mat"] == slot)[0]
    MAN["parts"]["bell"][nm] = draw_mesh(nm, tb, {"uvP": tb["uv_UVMap"], "bakeUV": buv}, {}, tri_sel=sel)
del Pb, Nb, q, tex

# ------------------------------------------------------------------ arms (cache VAT + stencil + exceptions)
fit = np.load(os.path.join(BLD, "arms_fit.npz"))
sup, alpha, beta, exc = fit["sup"], fit["alpha"], fit["beta"], fit["exc"]
with open(os.environ["JELLY_ARMS_PC2"], "rb") as f:  # the jelly's arms point cache (arms.pc2)
    hd = f.read(32)
    pc = np.frombuffer(f.read(), np.float32).reshape(struct.unpack("<i", hd[28:32])[0], struct.unpack("<i", hd[16:20])[0], 3)
Nc = np.load(os.path.join(BLD, "cache_nrm.npy"))
q, lo, st = quant(pc)
assert np.allclose(lo, fit["qlo"]) and np.allclose(st, fit["qstep"])
MAN["parts"]["arms"] = {"kind": "stencil", "n": int(sup.shape[0]), "drivers": int(pc.shape[1]),
                        "vat": vat("arms", np.concatenate([q, oct88(Nc)[..., None]], -1)), "lo": lo.tolist(), "step": st.tolist()}
del q, Nc
# stencil terms: term 0 = (ref, beta_0), terms k>=1 = (idx_k, alpha_k, beta_k); exceptions: count 0, start = row
NR, KM = sup.shape
isexc = np.zeros(NR, bool); isexc[exc] = True
excrow = np.full(NR, -1, np.int64); excrow[exc] = np.arange(len(exc))
terms_idx, terms_a, terms_b, hdr = [], [], [], np.zeros(NR, np.uint32)
dist = np.linalg.norm(pc[0][np.clip(sup, 0, None)] - pc[0][sup[:, :1]], axis=-1)
keep_a = np.concatenate([np.ones((NR, 1), bool), (np.abs(alpha) * dist[:, 1:] * 1.4e3 > 0.0005) & (sup[:, 1:] >= 0)], 1)
keep_b = (np.abs(beta) * 1.4e3 > 0.0005) & (sup >= 0)
keep = keep_a | keep_b
keep[isexc] = False
cnt = keep.sum(1)
starts = np.concatenate([[0], np.cumsum(cnt)[:-1]])
hdr = np.where(isexc, excrow, starts).astype(np.uint32) | (np.where(isexc, 0, cnt).astype(np.uint32) << 24)
rows, cols = np.nonzero(keep)
A = np.concatenate([np.zeros((NR, 1), np.float32), alpha], 1)
ti = sup[rows, cols].astype(np.uint32)
ta = A[rows, cols].astype(np.float16).view(np.uint16).astype(np.uint32)
tb_ = beta[rows, cols].astype(np.float16).view(np.uint16).astype(np.uint32)
terms = np.stack([ti, ta | (tb_ << 16)], 1)
MAN["parts"]["arms"]["stencil"] = {"hdr": add("arms.hdr", hdr), "terms": add("arms.terms", terms), "terms_n": int(len(terms)),
                                   "max_terms": int(cnt.max()), "exceptions": int(len(exc))}
R = np.load(os.path.join(SRC, "arms_pos.npy"), mmap_mode="r")
Pe = np.asarray(R[:, exc])
q, lo, st = quant(Pe)
MAN["parts"]["arms"]["exc"] = {"vat": vat("arms_exc", np.concatenate([q, np.zeros(q.shape[:2] + (1,), np.uint16)], -1)), "lo": lo.tolist(), "step": st.tolist(), "n": int(len(exc))}
ta_ = topo("arms")
h, c, mx = corner_fans(ta_["loop_vert"], ta_["poly_size"], NR)
MAN["parts"]["arms"]["fan"] = {"hdr": add("arms.fanhdr", h), "corners": add("arms.corners", c), "max": mx}
MAN["parts"]["arms"]["draw"] = draw_mesh("arms", ta_, {"uvP": ta_["uv_UVMap"], "bakeUV": bakeuv("arms", ta_)}, {})
del R, Pe, pc

# ------------------------------------------------------------------ tentacles (ring frames)
Tp = np.load(os.path.join(SRC, "tent_pos.npy"))
nr = Tp.shape[1] // 8
rings = Tp.reshape(NF, nr, 8, 3).astype(np.float64)
C = rings.mean(2)
v0 = rings[:, :, 0] - C; v2 = rings[:, :, 2] - C
r = np.linalg.norm(v0, axis=-1).mean(0)
Nn = v0 / np.linalg.norm(v0, axis=-1, keepdims=True); Bn = v2 / np.linalg.norm(v2, axis=-1, keepdims=True)
q, lo, st = quant(C.astype(np.float32))
t0 = np.concatenate([q, np.zeros((NF, nr, 1), np.uint16)], -1)
t1 = np.concatenate([oct16(Nn), oct16(Bn)], -1)
tex = np.stack([t0, t1], 2).reshape(NF, nr * 2, 4)
ang = np.arange(8) * np.pi / 4
rec = C[:, :, None] + r[None, :, None, None] * (np.cos(ang)[None, None, :, None] * Nn[:, :, None] + np.sin(ang)[None, None, :, None] * Bn[:, :, None])
MAN["parts"]["tent"] = {"kind": "tube", "n": int(Tp.shape[1]), "rings": int(nr), "vat": vat("tent", tex), "lo": lo.tolist(), "step": st.tolist(),
                        "radius": add("tent.radius", r.astype(np.float32)),
                        "float_recon_max_world_mm": float(np.linalg.norm(rec.reshape(NF, -1, 3) - Tp, axis=-1).max() * 1.4e3)}
tt = topo("tent")
h, c, mx = corner_fans(tt["loop_vert"], tt["poly_size"], Tp.shape[1])
MAN["parts"]["tent"]["fan"] = {"hdr": add("tent.fanhdr", h), "corners": add("tent.corners", c), "max": mx}
sid = tt["attr_sid"]; strand = np.round(sid * 24).astype(np.float32)
MAN["parts"]["tent"]["draw"] = draw_mesh("tent", tt, {"bakeUV": bakeuv("tent", tt)},
                                         {"ringc": tt["attr_ringc"][:, :2], "strand": strand, "arcm": tt["attr_arcm"], "u": tt["attr_u"]})
del Tp, rings, rec

# ------------------------------------------------------------------ gonads / canals (BD2_BindSurface on the bell)
for part in ("gonads", "canals"):
    tp = topo(part)
    bi = np.stack([tp[f"attr_bi{i}"] for i in range(4)], 1).astype(np.uint32)
    bw = np.stack([tp[f"attr_bw{i}"] for i in range(4)], 1).astype(np.float32)
    bd = tp["attr_bd"].astype(np.float32)
    assert bi.max() < 65536
    tA = np.stack([bi[:, 0] | (bi[:, 1] << 16), bi[:, 2] | (bi[:, 3] << 16), bd.view(np.uint32), np.zeros(len(bd), np.uint32)], 1)
    tB = bw.view(np.uint32)
    n = len(bd)
    h, c, mx = corner_fans(tp["loop_vert"], tp["poly_size"], n)
    va = {"gh": tp["attr_gh"], "rest": tp["attr_rest_position"]} if part == "gonads" else {"cx": tp["attr_cx"]}
    MAN["parts"][part] = {"kind": "bind", "n": int(n), "bind": add(f"{part}.bind", np.stack([tA, tB], 1).reshape(-1, 4)),
                          "fan": {"hdr": add(f"{part}.fanhdr", h), "corners": add(f"{part}.corners", c), "max": mx},
                          "draw": draw_mesh(part, tp, {}, va)}

# ------------------------------------------------------------------ rhopalia (BD2_BindFrame on the bell)
tp = topo("rhopalia")
g = lambda k: tp["attr_" + k].astype(np.uint32)  # noqa: E731
tA = np.stack([g("fc0") | (g("fc1") << 16), g("fu0") | (g("fu1") << 16), g("fd0") | (g("fd1") << 16), tp["attr_fg"].astype(np.float32).view(np.uint32)], 1)
fl = tp["attr_floc"].astype(np.float32)
tB = np.concatenate([fl.view(np.uint32), np.zeros((len(fl), 1), np.uint32)], 1)
n = len(fl)
h, c, mx = corner_fans(tp["loop_vert"], tp["poly_size"], n)
MAN["parts"]["rhopalia"] = {"kind": "frame", "n": int(n), "frame": add("rhopalia.frame", np.stack([tA, tB], 1).reshape(-1, 4)),
                            "fan": {"hdr": add("rhopalia.fanhdr", h), "corners": add("rhopalia.corners", c), "max": mx},
                            "draw": draw_mesh("rhopalia", tp, {}, {"rz": tp["attr_rz"]})}

# ------------------------------------------------------------------ manubrium (base VAT + stencil)
fm = np.load(os.path.join(BLD, "manu_fit.npz"))
Pm0 = np.load(os.path.join(SRC, "manu_base_pos.npy"))
q, lo, st = quant(Pm0)
assert np.allclose(lo, fm["qlo"])
sup, alpha = fm["sup"], fm["alpha"]
NR, KM = sup.shape
keep = sup >= 0
cnt = keep.sum(1)
starts = np.concatenate([[0], np.cumsum(cnt)[:-1]])
hdr = starts.astype(np.uint32) | (cnt.astype(np.uint32) << 24)
rows, cols = np.nonzero(keep)
A = np.concatenate([np.zeros((NR, 1), np.float32), alpha], 1)
terms = np.stack([sup[rows, cols].astype(np.uint32), A[rows, cols].astype(np.float16).view(np.uint16).astype(np.uint32)], 1)
tm = topo("manu")
h, c, mx = corner_fans(tm["loop_vert"], tm["poly_size"], NR)
MAN["parts"]["manu"] = {"kind": "stencil", "n": int(NR), "drivers": int(Pm0.shape[1]),
                        "vat": vat("manu", np.concatenate([q, np.zeros(q.shape[:2] + (1,), np.uint16)], -1)), "lo": lo.tolist(), "step": st.tolist(),
                        "stencil": {"hdr": add("manu.hdr", hdr), "terms": add("manu.terms", terms), "terms_n": int(len(terms)), "max_terms": int(cnt.max()), "exceptions": 0},
                        "fan": {"hdr": add("manu.fanhdr", h), "corners": add("manu.corners", c), "max": mx},
                        "draw": draw_mesh("manu", tm, {"bakeUV": bakeuv("manu", tm)}, {})}

with gzip.open(os.path.join(OUT, "geom.bin.gz"), "wb", compresslevel=9) as f:
    f.write(b"".join(BIN))
MAN["geom_file"] = "geom.bin.gz"
MAN["geom_bytes"] = OFF[0]
MAN["geom_file_bytes"] = os.path.getsize(os.path.join(OUT, "geom.bin.gz"))
json.dump(MAN, open(os.path.join(OUT, "geom.json"), "w"), indent=1)
print("BUILD_GEOM_OK", OFF[0] / 1e6, "MB raw static,", MAN["geom_file_bytes"] / 1e6, "MB gz")
