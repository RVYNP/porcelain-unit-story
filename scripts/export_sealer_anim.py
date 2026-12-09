"""SEALER R8 -> animated GLB for three.js: one skinned mesh (rigid parts weight 1 on their group bone, deforming cables /
bellows / gloves / body fitted to linear blend skinning), plus the LED face as its own small skinned mesh (glyph UVs +
led_on), and two clips baked from the rig: pose_cycle (the six keyed poses with eased holds) and float_idle (a zero-g idle
keyed on the rig from blends of those poses). Source opened read-only; this script edits it in memory only and saves the
export scene under threejs_v18/blend/.

blender --background dressing_sealer_final_v5_thighs.blend --factory-startup --python export_sealer_anim.py -- \
    --root <repo root> --report blend/sealer_r8_export_report.json [--fps 12] [--name sealer_r8_anim]
Prints SEALER_ANIM_OK.
"""
import bpy, bmesh, sys, os, json, math, time
import numpy as np
from mathutils import Matrix, Vector, Quaternion
from bpy_extras import anim_utils

argv = sys.argv[sys.argv.index("--") + 1:]
arg = lambda n, d=None: argv[argv.index(n) + 1] if n in argv else d
ROOT = arg("--root")
REP = json.load(open(os.path.join(ROOT, arg("--report", os.path.join("blend", "sealer_r8_export_report.json")))))
FPS_S = int(arg("--fps", 12))  # baked samples per second (glTF keys, LINEAR)
NAME = arg("--name", "sealer_r8_anim")
T0 = time.time()
scn = bpy.context.scene
scn.render.fps = 24
R = {"sample_fps": FPS_S}


def log(*a):
    print(f"[anim {time.time() - T0:6.1f}s]", *a, flush=True)


rig = bpy.data.objects["RIG_SealerWaist"]
ctrl = bpy.data.objects["CTRL_SealerWaist"]
root = bpy.data.objects["SEALER_root"]
assert root.matrix_world == Matrix.Identity(4) or True
root_inv = root.matrix_world.inverted()
col = bpy.data.collections["SEALER_candid"]
lights = set(bpy.data.collections["SEALER_lights"].all_objects)
src = [o for o in col.all_objects if o not in lights and o.type in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT', 'CURVES')
       and not o.hide_render and o.visible_get()]
hidden = {h["name"] for h in REP["hidden_parts"]}
src = [o for o in src if o.name not in hidden]
dec_ratio = {d["name"]: d.get("ratio") for d in REP["decimated"]}
LED_OBJ = ("SM_HELMET_LED.L", "SM_HELMET_LED.R")


# ------------------------------------------------------------------------------------------ the six keyed poses
def channels(ob):
    ad = ob.animation_data
    cb = anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot)
    return [(fc.data_path, fc.array_index) for fc in cb.fcurves]


def get(ob, dp, i):
    if dp.startswith('["'):
        return float(ob[dp[2:-2]])
    v = ob.path_resolve(dp)
    return float(v[i])


def put(ob, dp, i, val):
    if dp.startswith('["'):
        ob[dp[2:-2]] = val
    else:
        ob.path_resolve(dp)[i] = val


CH = [(rig, dp, i) for dp, i in channels(rig)] + [(ctrl, dp, i) for dp, i in channels(ctrl)]
P = {}  # pose k -> [values]
for k in range(1, 7):
    scn.frame_set(k)
    P[k] = np.array([get(o, dp, i) for o, dp, i in CH])
names = [f"{o.name}:{dp}[{i}]" for o, dp, i in CH]
is_root = np.array([o is rig and dp.startswith('pose.bones["root"]') and (dp.endswith("rotation_euler") or (dp.endswith("location") and i < 2)) for o, dp, i in CH])
is_euler = np.array([dp.endswith("rotation_euler") for o, dp, i in CH])
LEG = ("thigh", "shin", "foot", "toe", "knee_pole", "MCH-leg", "MCH-foot")
is_leg = np.array([o is rig and any(s in dp for s in LEG) for o, dp, i in CH])
for k in range(2, 7):  # one place, one facing: keep the root where pose 1 has it (its height still changes)
    P[k][is_root] = P[1][is_root]
R["channels"] = len(CH)


def unwrap(seq):
    """Euler channels: take the short way between consecutive keys."""
    out = [seq[0].copy()]
    for v in seq[1:]:
        v = v.copy()
        d = v - out[-1]
        v[is_euler] -= np.round(d[is_euler] / (2 * math.pi)) * 2 * math.pi
        out.append(v)
    return out


# pose_cycle: hold 1.5 s, ease 1.5 s to the next; 18 s, back to pose 1
HOLD, MOVE = 1.5, 1.5
cyc_keys = []
seq = unwrap([P[k] for k in range(1, 7)] + [P[1]])
for k in range(6):
    t = k * (HOLD + MOVE)
    cyc_keys += [(t, seq[k]), (t + HOLD, seq[k])]
cyc_keys.append((6 * (HOLD + MOVE), seq[6]))
CYC_LEN = 6 * (HOLD + MOVE)
# float_idle: 16 s loop of blends of the authored poses; legs drift toward the half-sit's bent legs (zero g), the head
# turns, the hand comes up to the visor (pose 6, "hero visor finger"), then a chin cradle (pose 5)
head_yaw = [n == "RIG_SealerWaist:pose.bones[\"head\"].rotation_euler[1]" for n in names]


def mix(a, b, w, legs=0.3, yaw=0.0):
    v = a + (b - a) * w
    v[is_leg] = P[1][is_leg] + (P[3][is_leg] - P[1][is_leg]) * legs
    v[is_root] = P[1][is_root]
    v[np.array(head_yaw)] += yaw
    return v


idle = [(0.0, mix(P[1], P[1], 0, 0.30, 0.0)), (4.0, mix(P[1], P[4], 0.45, 0.38, 0.30)), (8.0, mix(P[1], P[6], 0.85, 0.24, 0.0)),
        (12.0, mix(P[1], P[5], 0.6, 0.34, -0.25)), (16.0, mix(P[1], P[1], 0, 0.30, 0.0))]
idle = [(t, v) for (t, _), v in zip(idle, unwrap([v for _, v in idle]))]
IDLE_LEN = 16.0
CYC_F0, IDLE_F0 = 1, 1001
for o in (rig, ctrl):
    o.animation_data.action = None
for f0, keys in ((CYC_F0, cyc_keys), (IDLE_F0, idle)):
    for t, vals in keys:
        f = f0 + t * 24
        for (o, dp, i), v in zip(CH, vals):
            put(o, dp, i, float(v))
            o.keyframe_insert(dp, index=i, frame=f) if not dp.startswith('["') else o.keyframe_insert(dp, frame=f)
for o in (rig, ctrl):  # eased: auto-clamped Bezier (flat at every hold / key)
    cb = anim_utils.action_get_channelbag_for_slot(o.animation_data.action, o.animation_data.action_slot)
    for fc in cb.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = 'BEZIER'
            kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
        fc.update()
log("keyed", len(CH), "channels", len(cyc_keys), "+", len(idle), "keys")

# ------------------------------------------------------------------------------------------ bake samples
samples = [("pose_cycle", i / FPS_S, CYC_F0 + i * 24 / FPS_S) for i in range(int(CYC_LEN * FPS_S) + 1)]
samples += [("float_idle", i / FPS_S, IDLE_F0 + i * 24 / FPS_S) for i in range(int(IDLE_LEN * FPS_S) + 1)]
DEFO_TYPES = {'HOOK', 'ARMATURE', 'NODES'}
defo = [o for o in src if any(m.type in DEFO_TYPES for m in o.modifiers)]
rigid = [o for o in src if o not in defo]
def_bones = [b.name for b in rig.data.bones]  # every bone is a candidate influence (hooks follow MCH / ORG bones too)
FIT_EVERY = 3
Mw = np.zeros((len(samples), len(src), 4, 4), np.float64)
Bw = np.zeros((len(samples), len(def_bones), 4, 4), np.float64)
dverts = {o.name: [] for o in defo}
dall = {}
fit_idx = []
idx = {o.name: j for j, o in enumerate(src)}


def eval_verts(o, dg):
    ev = o.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=False, depsgraph=dg)
    me.transform(root_inv @ ev.matrix_world)
    co = np.empty(len(me.vertices) * 3, np.float64)
    me.vertices.foreach_get("co", co)
    bpy.data.meshes.remove(me)
    return co.reshape(-1, 3)


for s, (clip, t, f) in enumerate(samples):
    scn.frame_set(int(math.floor(f)), subframe=f - math.floor(f))
    dg = bpy.context.evaluated_depsgraph_get()
    for j, o in enumerate(src):
        Mw[s, j] = np.array(root_inv @ o.evaluated_get(dg).matrix_world)
    rm = root_inv @ rig.matrix_world
    for j, bn in enumerate(def_bones):
        Bw[s, j] = np.array(rm @ rig.pose.bones[bn].matrix)
    ARMDEF = [o for o in defo if any(m.type == 'ARMATURE' for m in o.modifiers)]  # gloves / bellows / body: every sample (residual morphs)
    if s % FIT_EVERY == 0 or s == 0:
        fit_idx.append(s)
        for o in defo:
            dverts[o.name].append(eval_verts(o, dg))
    for o in ARMDEF:
        dall.setdefault(o.name, []).append(dverts[o.name][-1] if (s % FIT_EVERY == 0) else eval_verts(o, dg))
    if s % 48 == 0:
        log("sample", s, "/", len(samples), clip, round(t, 2))
fit_idx = np.array(fit_idx)
dall = {k: np.stack(v) for k, v in dall.items()}  # (S,N,3)
log("baked", len(samples), "samples;", len(fit_idx), "fit frames")

# deltas relative to sample 0 (pose 1 = the rest / bind pose)
Dp = np.einsum("sjab,jbc->sjac", Mw, np.linalg.inv(Mw[0]))
Db = np.einsum("sjab,jbc->sjac", Bw, np.linalg.inv(Bw[0]))

# ------------------------------------------------------------------------------------------ rigid groups
groups = []  # {"D": (S,4,4), "parts": [...], "name": ...}


def find_group(D, tol=2e-4):
    for g in groups:
        if np.abs(g["D"] - D).max() < tol:
            return g
    return None


for o in rigid:
    D = Dp[:, idx[o.name]]
    g = find_group(D)
    if g is None:
        g = {"D": D, "parts": [], "name": None}
        groups.append(g)
    g["parts"].append(o.name)
# name each group after the deform bone it matches (if any)
for g in groups:
    best = min(range(len(def_bones)), key=lambda j: np.abs(Db[:, j] - g["D"]).max())
    err = np.abs(Db[:, best] - g["D"]).max()
    g["name"] = (def_bones[best] if err < 2e-4 else "G_" + g["parts"][0])[:58]
names_seen = {}
for g in groups:
    n = g["name"]
    names_seen[n] = names_seen.get(n, 0) + 1
    if names_seen[n] > 1:
        g["name"] = f"{n}.{names_seen[n]}"
# extra candidate influences: bones whose motion no group has yet (one per distinct motion)
for j, bn in enumerate(def_bones):
    if find_group(Db[:, j]) is None:
        groups.append({"D": Db[:, j], "parts": [], "name": bn, "bone_only": True})
G = np.stack([g["D"] for g in groups])  # (J,S,4,4)
log("groups", sum(1 for g in groups if g["parts"]), "rigid groups +", sum(1 for g in groups if g.get("bone_only")), "deform-bone candidates")

# ------------------------------------------------------------------------------------------ deformers -> LBS weights
dg = None
scn.frame_set(CYC_F0)
dg = bpy.context.evaluated_depsgraph_get()
Gfit = G[:, fit_idx]  # (J,F,4,4)
cent = []
for g in groups:
    if g["parts"]:
        cent.append(np.mean([Mw[0, idx[p]][:3, 3] for p in g["parts"]], 0))
    else:
        cent.append(Bw[0, def_bones.index(g["name"])][:3, 3])
cent = np.array(cent)
fits = {}
R["deformers"] = {}


def fit_chunk(p0, Vt):
    """p0 (n,3) rest positions, Vt (n,F,3) trajectories -> J4 (n,4), W (n,4), err (n,F), rigid err (n,).
    Candidates: every group / bone motion, ranked by how well each carries the vertex rigidly over all fit frames."""
    n = len(p0)
    predall = np.einsum("jfab,nb->njfa", Gfit[..., :3, :3], p0) + Gfit[None, ..., :3, 3]  # (n,J,F,3)
    eall = ((predall - Vt[:, None]) ** 2).sum(-1).mean(-1)
    short = np.argsort(eall, 1)[:, :16]
    pred = np.take_along_axis(predall, short[:, :, None, None], 1)
    e = np.take_along_axis(eall, short, 1)
    best1 = e.argmin(1)
    rerr = np.sqrt(((pred[np.arange(n), best1] - Vt) ** 2).sum(-1)).max(1)
    order = np.argsort(e, 1)[:, :4]
    J4 = np.take_along_axis(short, order, 1)
    A = np.take_along_axis(pred, order[:, :, None, None], 1).reshape(n, 4, -1)  # (n,4,3F)
    y = Vt.reshape(n, -1)
    W = np.full((n, 4), 0.25)
    for it in range(3):  # sum-to-one least squares; negative weights dropped and re-solved
        act = W > 1e-6 if it else np.ones_like(W, bool)
        M = np.einsum("nka,nla->nkl", A, A) + np.eye(4)[None] * 1e-12
        M = np.where(act[:, :, None] & act[:, None, :], M, np.eye(4)[None])
        b = np.einsum("nka,na->nk", A, y) * act
        K = np.zeros((n, 5, 5))
        K[:, :4, :4] = 2 * M
        K[:, :4, 4] = act
        K[:, 4, :4] = act
        rhs = np.zeros((n, 5))
        rhs[:, :4] = 2 * b
        rhs[:, 4] = 1
        W = np.clip(np.linalg.solve(K, rhs[..., None])[:, :4, 0] * act, 0, None)
        W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    err = np.sqrt(((np.einsum("nk,nka->na", W, A).reshape(n, -1, 3) - Vt) ** 2).sum(-1))
    # a vertex that one candidate carries within 0.3 mm stays rigid (weight 1)
    rig1 = rerr < 3e-4
    J4[rig1] = short[np.arange(n), best1][rig1, None]
    W[rig1] = [1, 0, 0, 0]
    err[rig1] = np.sqrt(((pred[np.arange(n), best1] - Vt) ** 2).sum(-1))[rig1]
    return J4, W, err, rerr


topo_changed = {}
FLAG = {}
for o in defo:
    shapes = [v.shape[0] for v in dverts[o.name]]
    keep_f = [i for i, s in enumerate(shapes) if s == shapes[0]]  # frames with the frame-1 vertex count
    if len(set(shapes)) != 1:
        topo_changed[o.name] = {"counts": sorted(set(shapes)), "frames_used": len(keep_f), "frames": len(shapes)}
        log("topology changes", o.name, topo_changed[o.name])
    if shapes[0] == 0:
        continue
    Vt = np.stack([dverts[o.name][i] for i in keep_f]).transpose(1, 0, 2)  # (N,F',3)
    N = len(Vt)
    Gsave = Gfit
    Gfit = Gsave[:, keep_f]
    out = [fit_chunk(Vt[a:a + 64, 0], Vt[a:a + 64]) for a in range(0, N, 64)]
    Gfit = Gsave
    J4, W, err, rerr = (np.concatenate([c[i] for c in out]) for i in range(4))
    R["deformers"][o.name] = {"verts": N, "rigid_vertex_share": float((W[:, 0] == 1).mean()),
                              "single_bone_err_mm": float(rerr.max() * 1e3),
                              "lbs_err_mm": {"max": float(err.max() * 1e3), "p99": float(np.percentile(err, 99) * 1e3), "mean": float(err.mean() * 1e3)},
                              "worst_frames": [int(fit_idx[keep_f[i]]) for i in np.argsort(err.max(0))[-3:]]}
    if len(keep_f) != len(shapes):
        R["deformers"][o.name]["fit_frames"] = len(keep_f)
    if np.percentile(err, 99) > 3e-3:
        FLAG[o.name] = dict(p0=Vt[:, 0], err=err, J4=J4, W=W, Vt=Vt)
    fits[o.name] = (J4, W)
    log("deformer", o.name, R["deformers"][o.name])
R["topology_changed"] = topo_changed
if "--fit-only" in argv:
    json.dump(R, open(os.path.join(ROOT, "blend", NAME + "_fit_report.json"), "w"), indent=1, default=str)
    print("SEALER_ANIM_FIT_OK", sorted(FLAG))
    raise SystemExit(0)

# ------------------------------------------------------------------------------------------ residual morphs (LBS can't follow)
# Armature-deformed parts whose 4-influence LBS fit misses by > 5 mm (p99): the leftover, expressed in bind space
# (the inverse of each vertex's blended skin matrix), is compressed with a PCA into a few morph targets whose weights are
# keyed at every sample. three.js applies morphs before skinning, so bind space is where they belong.
FLEX = {}
for name, d in FLAG.items():
    if name not in dall or np.percentile(d["err"], 99) < 5e-3:
        continue
    J4, W = fits[name]
    V = dall[name].astype(np.float32)  # (S,N,3)
    p0 = V[0]
    N = V.shape[1]
    CH_ = 512

    def blended(a):
        return np.einsum("nk,knsab->nsab", W[a:a + CH_], G[J4[a:a + CH_].T]).astype(np.float32)  # (n,S,4,4)

    res = np.empty((N, len(samples), 3), np.float32)
    for a in range(0, N, CH_):
        Minv = np.linalg.inv(blended(a))
        res[a:a + CH_] = np.einsum("nsab,snb->nsa", Minv[..., :3, :3], V[:, a:a + CH_]) + Minv[..., :3, 3] - p0[a:a + CH_, None]
    A = res.transpose(1, 0, 2).reshape(len(samples), -1)  # (S, 3N) bind-space residual
    U, sv, Vt_ = np.linalg.svd(A, full_matrices=False)
    for K in (2, 4, 6, 8, 12, 16):
        rec = ((U[:, :K] * sv[:K]) @ Vt_[:K]).reshape(len(samples), N, 3)
        e = np.empty((N, len(samples)), np.float32)
        for a in range(0, N, CH_):
            Mv = blended(a)
            world = np.einsum("nsab,nsb->nsa", Mv[..., :3, :3], p0[a:a + CH_, None] + rec[:, a:a + CH_].transpose(1, 0, 2)) + Mv[..., :3, 3]
            e[a:a + CH_] = np.sqrt(((world - V[:, a:a + CH_].transpose(1, 0, 2)) ** 2).sum(-1))
        if np.percentile(e, 99) < 1e-3 or K == 16:
            break
    FLEX[name] = {"p0": p0, "basis": Vt_[:K].reshape(K, -1, 3), "coef": U[:, :K] * sv[:K]}
    R["deformers"][name]["residual_morphs"] = {"K": K, "err_mm": {"max": float(e.max() * 1e3), "p99": float(np.percentile(e, 99) * 1e3)}}
    log("residual morphs", name, R["deformers"][name]["residual_morphs"])
np.savez_compressed(os.path.join(ROOT, "blend", NAME + "_flex.npz"), names=np.array(sorted(FLEX)),
                    sample_clip=np.array([s[0] for s in samples]), sample_t=np.array([s[1] for s in samples]),
                    **{f"{k}__{a}": v for k, d in FLEX.items() for a, v in d.items()})

# ------------------------------------------------------------------------------------------ geometry at pose 1 (frame 1)
scn.frame_set(CYC_F0)
dg = bpy.context.evaluated_depsgraph_get()
consts = REP["materials"]
web = {}
for mn, c in consts.items():
    m = bpy.data.materials.new(mn)
    m.use_nodes = True
    pr = m.node_tree.nodes["Principled BSDF"]
    bc = c["Base Color"]
    pr.inputs["Base Color"].default_value = (*bc[:3], 1.0)
    pr.inputs["Metallic"].default_value = min(1.0, max(0.0, c["Metallic"]))
    pr.inputs["Roughness"].default_value = min(1.0, max(0.0, c.get("Roughness", c["roughness"])))
    pr.inputs["Coat Weight"].default_value = c["Coat Weight"]
    pr.inputs["Transmission Weight"].default_value = c["Transmission Weight"]
    if max(c["emit"]) > 0.01:
        e = c["emit"]
        s = max(e)
        pr.inputs["Emission Color"].default_value = (e[0] / s, e[1] / s, e[2] / s, 1)
        pr.inputs["Emission Strength"].default_value = s
    if c["Alpha"] < 0.99:
        pr.inputs["Alpha"].default_value = c["Alpha"]
        m.surface_render_method = 'BLENDED'
    m.use_backface_culling = False
    web[mn] = m
mat_names = sorted(web)
mat_index = {mn: i for i, mn in enumerate(mat_names)}
gname = {}
for g in groups:
    for p in g["parts"]:
        gname[p] = g["name"]


def welded(me, dist=1e-5):
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    out = bpy.data.meshes.new(me.name + "_w")
    bm.to_mesh(out)
    bm.free()
    for m in me.materials:
        out.materials.append(m)
    return out


built = []
tris_before = tris_after = 0
for o in src:
    flex = o.name in FLEX
    ev = o.evaluated_get(dg)
    try:
        me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=(o.name in LED_OBJ), depsgraph=dg)
    except RuntimeError:
        continue
    if len(me.polygons) == 0:
        bpy.data.meshes.remove(me)
        continue
    slots = [s.material.name if s.material else None for s in ev.material_slots]
    M = root_inv @ ev.matrix_world
    me.transform(M)
    if M.determinant() < 0:
        me.flip_normals()
    if o.name not in LED_OBJ:
        while me.uv_layers:
            me.uv_layers.remove(me.uv_layers[0])
    remap = [mat_index.get(m, 0) if m else 0 for m in slots] or [0]
    mi = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("material_index", mi)
    mi = np.array(remap)[np.minimum(mi, len(remap) - 1)].astype(np.int32)
    me.materials.clear()
    for mn in mat_names:
        me.materials.append(web[mn])
    me.polygons.foreach_set("material_index", mi)
    ob = bpy.data.objects.new("X_" + o.name, me)
    scn.collection.objects.link(ob)
    ob.vertex_groups.clear()  # vertex-group names live on the mesh in 5.x: drop the source's (gloves / bellows / body)
    n = len(me.vertices)
    if o.name in fits:
        J4, W = fits[o.name]
        if len(J4) != n:
            raise RuntimeError(f"vertex count {o.name}: {len(J4)} fitted vs {n} built")
        for j in np.unique(J4):
            vg = ob.vertex_groups.get(groups[j]["name"]) or ob.vertex_groups.new(name=groups[j]["name"])
            for k in range(4):
                sel = np.nonzero((J4[:, k] == j) & (W[:, k] > 1e-4))[0]
                for v in sel:
                    vg.add([int(v)], float(W[v, k]), 'ADD')
    else:
        vg = ob.vertex_groups.new(name=gname[o.name])
        vg.add(list(range(n)), 1.0, 'REPLACE')
    tb = sum(len(p.vertices) - 2 for p in me.polygons)
    tris_before += tb
    r = dec_ratio.get(o.name)
    if r and o.name not in LED_OBJ and not flex:  # same weld + ratio as the static web export (vertex groups ride along)
        vg_names = [vg.name for vg in ob.vertex_groups]

        def renamed():  # the weights survive bmesh / new_from_object, the group names may not: put them back in order
            if not ob.vertex_groups:
                for nme in vg_names:
                    ob.vertex_groups.new(name=nme)
        w = welded(me)
        ob.data = w
        renamed()
        md = ob.modifiers.new("d", 'DECIMATE')
        md.ratio = r
        md.use_collapse_triangulate = True
        d2 = bpy.context.evaluated_depsgraph_get()
        nm = bpy.data.meshes.new_from_object(ob.evaluated_get(d2), preserve_all_data_layers=True, depsgraph=d2)
        ob.modifiers.remove(md)
        ob.data = nm
        renamed()
        # (no materials.clear() here: it would zero the polygon material indices; the slots came through the weld)
    if not ob.vertex_groups:
        raise RuntimeError("no vertex groups on " + o.name)
    unweighted = sum(1 for v in ob.data.vertices if not v.groups)
    if unweighted:
        R.setdefault("unweighted_vertices", {})[o.name] = unweighted
    tris_after += sum(len(p.vertices) - 2 for p in ob.data.polygons)
    built.append(ob)
log("built", len(built), "parts", tris_before, "->", tris_after, "tris")

# ------------------------------------------------------------------------------------------ export scene
keep = set(built)
for o in list(bpy.data.objects):
    if o not in keep:
        bpy.data.objects.remove(o, do_unlink=True)
for s in list(bpy.data.scenes):
    if s != scn:
        bpy.data.scenes.remove(s)
for m in list(bpy.data.materials):
    if m.name in consts and m not in web.values():
        m.name = m.name + "__src"
for mn, m in web.items():
    m.name = mn
used = set()
for ob in built:
    used.update(vg.name for vg in ob.vertex_groups)
arm_d = bpy.data.armatures.new("SEALER_ANIM")
arm = bpy.data.objects.new("SEALER_ANIM", arm_d)
scn.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
for o in bpy.context.view_layer.objects:
    o.select_set(o == arm)
bpy.ops.object.mode_set(mode='EDIT')
gby = {g["name"]: gi for gi, g in enumerate(groups)}
for gn in sorted(used):
    eb = arm_d.edit_bones.new(gn)
    c = Vector(cent[gby[gn]])
    eb.head = c
    eb.tail = c + Vector((0, 0.04, 0))
    eb.roll = 0
bpy.ops.object.mode_set(mode='OBJECT')
R["bones"] = len(used)
# one action per clip, LINEAR keys at the sample times
for clip, length in (("pose_cycle", CYC_LEN), ("float_idle", IDLE_LEN)):
    act = bpy.data.actions.new(clip)
    act.use_fake_user = True
    slot = act.slots.new('OBJECT', arm.name)
    strip = act.layers.new("L").strips.new(type='KEYFRAME')
    cb = strip.channelbag(slot, ensure=True)
    ss = [i for i, s in enumerate(samples) if s[0] == clip]
    frames = np.array([1 + samples[i][1] * 24 for i in ss])
    for gn in sorted(used):
        D = G[gby[gn]][ss]
        bm = arm_d.bones[gn].matrix_local
        bmi = bm.inverted()
        locs, quats = [], []
        prev = None
        for Dm in D:
            mb = bmi @ Matrix(Dm.tolist()) @ bm
            l, q, _ = mb.decompose()
            if prev is not None and prev.dot(q) < 0:
                q = -q
            prev = q
            locs.append(l)
            quats.append(q)
        for path, vals, n in (("location", locs, 3), ("rotation_quaternion", quats, 4)):
            for i in range(n):
                fc = cb.fcurves.new(f'pose.bones["{gn}"].{path}', index=i, group_name=gn)
                fc.keyframe_points.add(len(frames))
                co = np.empty(len(frames) * 2)
                co[0::2] = frames
                co[1::2] = [v[i] for v in vals]
                fc.keyframe_points.foreach_set("co", co)
                fc.keyframe_points.foreach_set("interpolation", [1] * len(frames))  # LINEAR
                fc.update()
    R.setdefault("clips", {})[clip] = {"length_s": length, "keys": len(frames)}
    # loop seam: the last sample is the first pose again
    R["clips"][clip]["seam_max_delta"] = float(np.abs(G[:, ss[-1]] - G[:, ss[0]]).max())
for pb in arm.pose.bones:
    pb.rotation_mode = 'QUATERNION'
arm.animation_data_create()
arm.animation_data.action = bpy.data.actions["pose_cycle"]
arm.animation_data.action_slot = bpy.data.actions["pose_cycle"].slots[0]

led = [ob for ob in built if ob.name[2:] in LED_OBJ]
flexo = [ob for ob in built if ob.name[2:] in FLEX]
body = [ob for ob in built if ob not in led and ob not in flexo]
for obs, nm in ((body, "SEALER_R8"), (led, "SEALER_LED"), (flexo, "SEALER_FLEX")):
    if not obs:
        continue
    for o in bpy.context.view_layer.objects:
        o.select_set(o in obs)
    bpy.context.view_layer.objects.active = obs[0]
    with bpy.context.temp_override(active_object=obs[0], selected_editable_objects=obs, object=obs[0]):
        bpy.ops.object.join()
    j = obs[0]
    j.name = nm
    with bpy.context.temp_override(object=j, active_object=j):
        bpy.ops.object.material_slot_remove_unused()
    j.parent = arm
    md = j.modifiers.new("Armature", 'ARMATURE')
    md.object = arm
    R[nm] = {"tris": sum(len(p.vertices) - 2 for p in j.data.polygons), "verts": len(j.data.vertices)}
ledo = bpy.data.objects["SEALER_LED"]
if "led_on" in ledo.data.attributes:  # glTF exporter writes custom attributes that start with "_"
    ledo.data.attributes["led_on"].name = "_led_on"
if "uv_dot" in ledo.data.uv_layers:
    ledo.data.uv_layers.remove(ledo.data.uv_layers["uv_dot"])
log("export meshes", R["SEALER_R8"], R["SEALER_LED"], R.get("SEALER_FLEX"), "bones", len(used))
glb = os.path.join(ROOT, "blend", NAME + "_raw.glb")
kw = dict(filepath=glb, export_format='GLB', use_selection=False, export_apply=False, export_texcoords=True, export_normals=True,
          export_tangents=False, export_materials='EXPORT', export_vertex_color='NONE', export_attributes=True, export_skins=True,
          export_all_influences=False, export_def_bones=False, export_animations=True, export_animation_mode='ACTIONS',
          export_force_sampling=False, export_optimize_animation_size=False, export_anim_single_armature=True, export_reset_pose_bones=True,
          export_morph=False, export_extras=True, export_yup=True, export_cameras=False, export_lights=False)
known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
R["export_kw_dropped"] = [k for k in kw if k not in known]
bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in known})
R["glb_raw_bytes"] = os.path.getsize(glb)
R["groups"] = [{"name": g["name"], "parts": len(g["parts"]), "bone_only": bool(g.get("bone_only"))} for g in groups]
R["samples"] = len(samples)
R["pose_names"] = [m.name for m in sorted(bpy.data.scenes[0].timeline_markers, key=lambda m: m.frame)] if bpy.data.scenes[0].timeline_markers else []
json.dump(R, open(os.path.join(ROOT, "blend", NAME + "_report.json"), "w"), indent=1, default=str)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "blend", NAME + "_export.blend"), compress=True, copy=True)
print("SEALER_ANIM_OK", glb, R["glb_raw_bytes"], R["SEALER_R8"], R["SEALER_LED"], "bones", len(used))
