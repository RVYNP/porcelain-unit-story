"""Fit the render-level jelly to small per-frame driver sets (plain Python: numpy + scipy + torch CPU).

python fit_stencils.py SRC BUILD

SRC = export_vat_src.py output (render-level positions, all 192 frames). BUILD gets
  arms_fit.npz  per render vertex of J_Arms (329,912): support (cache vertex indices, ref first), weights
                alpha (on P_k - P_ref, metres) and beta (on the cache vertex normal N_k), the per-vertex max error over
                all 192 frames with the web quantisation, and the exception list (verts whose error > EXC_MM: shipped
                as their own exact VAT instead)
  manu_fit.npz  the same for J_Manubrium's render level on its 3,330 surface-deformed base verts (alpha only)
  cache_nrm.npy the cache normals used by the fit (angle-weighted quad normals; the web VAT stores them, oct 8:8)
  fit_report.json
Why it is exact: Catmull-Clark (limit surface) is linear in its control points; the arms' control points are the
pc2 cache verts offset by +-1 mm along their normal (Solidify, centred), so every render vertex is a fixed linear
combination of nearby cache positions and normals. The weights are solved by least squares on the even frames and
checked on all 192. The arm lips (Solidify's non-manifold rim + the JD2 lip displacement along the render normal) are
not linear in that basis; those few verts go to the exception VAT.
"""
import sys, os, json, time, struct
import numpy as np
import torch
from scipy.spatial import cKDTree

SRC, BLD = sys.argv[1], sys.argv[2]
os.makedirs(BLD, exist_ok=True)
EXC_MM = 0.2           # world mm (jelly x 1.4) above which a render vertex ships as an exception VAT row
WORLD = 1.4            # J_StagePivot scale
torch.set_num_threads(os.cpu_count())
T0 = time.time()
REP = {}
PC2 = os.environ["JELLY_ARMS_PC2"]  # the jelly's arms point cache (arms.pc2)


def read_pc2(p):
    with open(p, "rb") as f:
        h = f.read(32)
        npts, = struct.unpack("<i", h[16:20])
        ns, = struct.unpack("<i", h[28:32])
        return np.frombuffer(f.read(), np.float32).reshape(ns, npts, 3)


def quant(P):
    lo = P.reshape(-1, 3).min(0).astype(np.float64)
    hi = P.reshape(-1, 3).max(0).astype(np.float64)
    st = (hi - lo) / 65535.0
    q = np.clip(np.round((P - lo) / st), 0, 65535).astype(np.uint16)
    return q, lo, st


def oct_enc(n):
    n = n / np.abs(n).sum(-1, keepdims=True)
    x, y, z = n[..., 0], n[..., 1], n[..., 2]
    sx = np.where(x >= 0, 1.0, -1.0); sy = np.where(y >= 0, 1.0, -1.0)
    return np.stack([np.where(z >= 0, x, (1 - np.abs(y)) * sx), np.where(z >= 0, y, (1 - np.abs(x)) * sy)], -1)


def oct_dec(o):
    x, y = o[..., 0], o[..., 1]
    z = 1 - np.abs(x) - np.abs(y)
    t = np.clip(-z, 0, None)
    x = x + np.where(x >= 0, -t, t); y = y + np.where(y >= 0, -t, t)
    v = np.stack([x, y, z], -1)
    return v / np.linalg.norm(v, axis=-1, keepdims=True)


def q8(o):
    return np.clip(np.round((o * 0.5 + 0.5) * 255), 0, 255).astype(np.uint8)


def quad_normals(P, quads):
    """Angle-weighted vertex normals of a quad mesh (face normal from the diagonals); P (F, n, 3) float64 torch."""
    q = torch.as_tensor(quads, dtype=torch.long)
    v = P[..., q, :]
    fn = torch.cross(v[..., 2, :] - v[..., 0, :], v[..., 3, :] - v[..., 1, :], dim=-1)
    fn = fn / fn.norm(dim=-1, keepdim=True).clamp_min(1e-20)
    a = torch.roll(v, -1, -2) - v; b = torch.roll(v, 1, -2) - v
    a = a / a.norm(dim=-1, keepdim=True).clamp_min(1e-20); b = b / b.norm(dim=-1, keepdim=True).clamp_min(1e-20)
    ang = torch.acos((a * b).sum(-1).clamp(-1, 1))
    N = torch.zeros_like(P)
    N.index_add_(-2, q.reshape(-1), (fn[..., None, :] * ang[..., None]).reshape(*P.shape[:-2], -1, 3))
    return N / N.norm(dim=-1, keepdim=True).clamp_min(1e-20)


def subsurf_supports(polys, nv, base_p1, render_p1, nb_mod=None):
    """Support (base verts) of every level-1 render vertex. Blender's order: vertex points, edge points, face points
    (face points in polygon order, edge points matched to edge midpoints)."""
    vf = [[] for _ in range(nv)]
    for fi, pv in enumerate(polys):
        for v in pv:
            vf[v].append(fi)
    ed = set()
    for pv in polys:
        for a_, b_ in zip(pv, np.roll(pv, -1)):
            ed.add((min(a_, b_), max(a_, b_)))
    eu = np.array(sorted(ed)); ne = len(eu); nf = len(polys)
    assert nv + ne + nf == len(render_p1), (nv, ne, nf, len(render_p1))
    fc = np.array([base_p1[pv].mean(0) for pv in polys])
    df = np.linalg.norm(render_p1[nv + ne:] - fc, axis=1)
    d2, i2 = cKDTree(base_p1[eu].mean(1)).query(render_p1[nv:nv + ne], k=2)
    m = (lambda s: {x % nb_mod for x in s}) if nb_mod else (lambda s: set(s))

    def ring(vs):
        s = set()
        for v in vs:
            for f in vf[v]:
                s.update(polys[f].tolist())
        return s
    sups = [sorted(m(ring([r]))) for r in range(nv)]
    for r in range(ne):
        vs = set(eu[i2[r, 0]].tolist())
        if d2[r, 1] < 1.5 * d2[r, 0] + 1e-7:
            vs |= set(eu[i2[r, 1]].tolist())
        sups.append(sorted(m(ring(vs))))
    for f in range(nf):
        sups.append(sorted(m(ring(polys[f].tolist()))))
    return sups, {"face_point_offset_mm_max": float(df.max() * 1e3), "edges": int(ne), "faces": int(nf)}


def pad(sups, drv_p1, render_p1):
    K = max(len(s) for s in sups)
    out = np.full((len(sups), K), -1, np.int64)
    for r, s in enumerate(sups):
        s = np.array(s)
        s = s[np.argsort(np.linalg.norm(drv_p1[s] - render_p1[r], axis=1), kind="stable")]
        out[r, :len(s)] = s
    return out


def design(Pd, Nd, sup, frames):
    """X (F, B, J, 3): columns (P_k - P_ref) k>=1 [metres], then N_k (all k) when Nd is given."""
    M = torch.from_numpy(sup >= 0).double()
    S0 = torch.from_numpy(sup).clamp_min(0)
    Pk = Pd[frames][:, S0]
    ref = Pk[:, :, 0:1]
    cols = [((Pk - ref) * M[None, :, :, None])[:, :, 1:]]
    if Nd is not None:
        cols.append(Nd[frames][:, S0] * M[None, :, :, None])
    return torch.cat(cols, 2), ref[:, :, 0]


def solve(Pd, Nd, sup, target, frames, lam=1e-9):
    X, ref = design(Pd, Nd, sup, frames)
    Xs = X.clone()
    Xs[:, :, :sup.shape[1] - 1] *= 1000.0                  # mm columns: conditioning
    y = torch.from_numpy(np.asarray(target[frames], np.float64)) - ref
    A = Xs.permute(1, 0, 3, 2).reshape(len(sup), -1, Xs.shape[2])
    b = y.permute(1, 0, 2).reshape(len(sup), -1)
    AtA = A.transpose(1, 2) @ A
    Atb = (A.transpose(1, 2) @ b[..., None])[..., 0]
    J = AtA.shape[-1]
    tr = AtA.diagonal(dim1=1, dim2=2).sum(-1) / J
    w = torch.linalg.solve(AtA + torch.eye(J, dtype=AtA.dtype)[None] * (lam * tr[:, None, None] + 1e-18), Atb)
    w[:, :sup.shape[1] - 1] *= 1000.0                      # back to metres
    return w.numpy()


def recon(Pd, Nd, sup, w, frames):
    X, ref = design(Pd, Nd, sup, frames)
    return (ref + (X * torch.from_numpy(w)[None, :, :, None]).sum(2)).numpy()


ALL = np.arange(192)
FIT = np.arange(0, 192, 2)

# ------------------------------------------------------------------ arms
pc = read_pc2(PC2).astype(np.float64)                          # (192, 41242, 3), J_StagePivot space (identity parent)
bt = np.load(os.path.join(SRC, "arms_base_topo.npz"))
bquads = bt["loop_vert"].reshape(-1, 4)
Nc = torch.stack([quad_normals(torch.from_numpy(pc[f]), bquads) for f in range(192)])
np.save(os.path.join(BLD, "cache_nrm.npy"), Nc.numpy().astype(np.float32))
nb = pc.shape[1]
st = np.load(os.path.join(SRC, "arms_solid_topo.npz"))
sol1 = np.load(os.path.join(SRC, "arms_solid_pos_f001.npy")).astype(np.float64)
squads = st["loop_vert"].reshape(-1, 4)
R = np.load(os.path.join(SRC, "arms_pos.npy"), mmap_mode="r")
r1 = np.asarray(R[0], np.float64)
sups, info = subsurf_supports(list(squads), len(sol1), sol1, r1, nb_mod=nb)
sup = pad(sups, pc[0], r1)
REP["arms"] = {"render_verts": len(r1), "cache_verts": nb, "K_max": int(sup.shape[1]), **info}
# quantised drivers, as the web decodes them
qP, loP, stP = quant(pc.astype(np.float32))
PQ = torch.from_numpy(qP.astype(np.float64) * stP + loP)
NQ = torch.from_numpy(oct_dec(q8(oct_enc(Nc.numpy())).astype(np.float64) / 255 * 2 - 1))
Pt = torch.from_numpy(pc)
CH = 4096
Wt = np.zeros((len(r1), 2 * sup.shape[1] - 1), np.float64)
maxe = np.zeros(len(r1)); hist = np.zeros(9, np.int64)
BINS = [0, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 1e9]
for i0 in range(0, len(r1), CH):
    idx = np.arange(i0, min(len(r1), i0 + CH))
    Wt[idx] = solve(Pt, Nc.double(), sup[idx], R[:, idx], FIT)
    e = np.linalg.norm(recon(PQ, NQ, sup[idx], Wt[idx], ALL) - np.asarray(R[:, idx], np.float64), axis=-1) * WORLD * 1e3
    maxe[idx] = e.max(0)
    hist += np.histogram(e, bins=BINS)[0]
exc = np.nonzero(maxe > EXC_MM)[0]
REP["arms"].update(fit_s=round(time.time() - T0, 1), err_hist_world_mm={f"{BINS[i]}-{BINS[i + 1]}": int(hist[i]) for i in range(9)},
                   max_world_mm_before_exceptions=float(maxe.max()), exceptions=int(len(exc)),
                   max_world_mm_after=float(maxe[maxe <= EXC_MM].max()))
np.savez(os.path.join(BLD, "arms_fit.npz"), sup=sup.astype(np.int32), alpha=Wt[:, :sup.shape[1] - 1].astype(np.float32),
         beta=Wt[:, sup.shape[1] - 1:].astype(np.float32), maxerr=maxe.astype(np.float32), exc=exc.astype(np.int32),
         qlo=loP, qstep=stP)
print("arms", REP["arms"], flush=True)

# ------------------------------------------------------------------ manubrium (render level from its 3,330 surface-deformed base)
Pm0 = np.asarray(np.load(os.path.join(SRC, "manu_base_pos.npy"), mmap_mode="r"), np.float64)
Pm = np.asarray(np.load(os.path.join(SRC, "manu_pos.npy"), mmap_mode="r"), np.float64)
mt = np.load(os.path.join(SRC, "manu_base_topo.npz"))
lv, ps = mt["loop_vert"], mt["poly_size"]
starts = np.concatenate([[0], np.cumsum(ps)[:-1]])
polys = [lv[s:s + n] for s, n in zip(starts, ps)]
supsm, info = subsurf_supports(polys, len(Pm0[0]), Pm0[0], Pm[0])
supm = pad(supsm, Pm0[0], Pm[0])
wm = solve(torch.from_numpy(Pm0), None, supm, Pm, FIT, lam=1e-10)
qM, loM, stM = quant(Pm0.astype(np.float32))
e = np.linalg.norm(recon(torch.from_numpy(qM.astype(np.float64) * stM + loM), None, supm, wm, ALL) - Pm, axis=-1) * WORLD * 1e3
REP["manu"] = {"render_verts": len(Pm[0]), "base_verts": len(Pm0[0]), "K_max": int(supm.shape[1]), **info,
               "max_world_mm": float(e.max()), "p99_world_mm": float(np.percentile(e, 99))}
np.savez(os.path.join(BLD, "manu_fit.npz"), sup=supm.astype(np.int32), alpha=wm.astype(np.float32), qlo=loM, qstep=stM)
print("manu", REP["manu"], flush=True)
REP["seconds"] = round(time.time() - T0, 1)
json.dump(REP, open(os.path.join(BLD, "fit_report.json"), "w"), indent=1)
print("FIT_STENCILS_OK")
