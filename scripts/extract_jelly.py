"""Extract the locked jelly (J_* meshes, as rendered) for the three.js export. Read-only: never saves.
blender --background STUDIO_LOCKED.blend --factory-startup --python extract_jelly.py -- OUTDIR [--step 4] [--nobake]

Writes OUTDIR/<object>.npz:
  pos   (S, N, 3) float32  evaluated vertex positions at the sampled frames (1, 1+step, ...), J_StagePivot space, Blender Z-up
  nrm   (S, N, 3) float32  vertex normals at the same frames
  tri   (T, 3) int32, mat (T,) int16  triangles (from the frame-1 topology) and their material slot
  frames (S,), seam_pos (2, N, 3): frames 192 and 1 (loop seam), probe_idx/probe_pos: 4000 vertices on all 192 frames
  bake_diff / bake_gloss / bake_trans / bake_emit (N, 3): Cycles bakes of the frame-1 mesh to point colours
OUTDIR/jelly_extract.json: per object counts, materials, topology check, timings. Prints JELLY_EXTRACT_OK.
"""
import bpy, sys, os, json, time
import numpy as np

a = sys.argv[sys.argv.index("--") + 1:]
OUT = a[0]
STEP = int(a[a.index("--step") + 1]) if "--step" in a else 4
NOBAKE = "--nobake" in a
os.makedirs(OUT, exist_ok=True)
scn = bpy.context.scene
F0, F1 = scn.frame_start, scn.frame_end  # 1..192
FRAMES = list(range(F0, F1 + 1, STEP))
T0 = time.time()
pivot = bpy.data.objects["J_StagePivot"]
objs = [o for o in scn.objects if o.name.startswith("J_") and o.type == 'MESH' and not o.hide_render]
R = {"frames": [F0, F1], "step": STEP, "sampled": FRAMES, "objects": {}}


def log(*x):
    print(f"[jelly {time.time() - T0:7.1f}s]", *x, flush=True)


def gpu_guard(on):
    for h in list(bpy.app.handlers.render_pre if on else bpy.app.handlers.render_post):
        if getattr(h, "__name__", "") in ("_on_init", "_on_done"):
            h()


def evaluated(o):
    dg = bpy.context.evaluated_depsgraph_get()
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    n = len(me.vertices)
    co = np.empty(n * 3, np.float32)
    me.vertices.foreach_get("co", co)
    nr = np.empty(n * 3, np.float32)
    me.vertex_normals.foreach_get("vector", nr)
    m = np.array(pivot.matrix_world.inverted() @ ev.matrix_world, np.float32)
    co = co.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
    nr = nr.reshape(-1, 3) @ m[:3, :3].T
    nr /= np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-12)
    ev.to_mesh_clear()
    return co, nr


# ---------------------------------------------------------------------------------------------- frame 1 topology
scn.frame_set(F0)
topo, store = {}, {}
for o in objs:
    dg = bpy.context.evaluated_depsgraph_get()
    me = o.evaluated_get(dg).to_mesh()
    me.calc_loop_triangles()
    tri = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get("vertices", tri)
    mi = np.empty(len(me.loop_triangles), np.int32)
    me.loop_triangles.foreach_get("material_index", mi)
    topo[o.name] = {"n": len(me.vertices), "tri": tri.reshape(-1, 3), "mat": mi.astype(np.int16),
                    "mats": [s.material.name if s.material else None for s in o.material_slots]}
    o.evaluated_get(dg).to_mesh_clear()
    store[o.name] = {"pos": [], "nrm": []}
    log(o.name, topo[o.name]["n"], "verts", len(topo[o.name]["tri"]), "tris")

rng = np.random.default_rng(5)
probe_idx = {k: np.sort(rng.choice(v["n"], min(4000, v["n"]), replace=False)) for k, v in topo.items()}
probe = {k: [] for k in topo}
seam = {k: [None, None] for k in topo}
bad = {}
for f in range(F0, F1 + 1):
    scn.frame_set(f)
    for o in objs:
        co, nr = evaluated(o)
        if len(co) != topo[o.name]["n"]:
            bad.setdefault(o.name, []).append((f, len(co)))
            continue
        probe[o.name].append(co[probe_idx[o.name]])
        if f in FRAMES:
            store[o.name]["pos"].append(co)
            store[o.name]["nrm"].append(nr)
        if f == F1:
            seam[o.name][0] = co
        if f == F0:
            seam[o.name][1] = co
    if f % 24 == 0:
        log("frame", f)
R["topology_changes"] = bad

# ---------------------------------------------------------------------------------------------- bakes on a frame-1 copy
bakes = {}
if not NOBAKE:
    scn.frame_set(F0)
    scn.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX', 'CUDA'):
        try:
            p.compute_device_type = t
            p.get_devices()
            if any(d.type == t for d in p.devices):
                for d in p.devices:
                    d.use = d.type == t
                scn.cycles.device = 'GPU'
                break
        except TypeError:
            pass
    scn.cycles.samples = 16
    gpu_guard(True)
    for o in objs:
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
        tmp = bpy.data.objects.new("BAKE_" + o.name, me)
        scn.collection.objects.link(tmp)
        tmp.matrix_world = o.matrix_world.copy()
        me.materials.clear()
        for s in o.material_slots:
            me.materials.append(s.material)
        for x in bpy.context.view_layer.objects:
            x.select_set(x == tmp)
        bpy.context.view_layer.objects.active = tmp
        res = {}
        for name, kind, pf in (("diff", 'DIFFUSE', {'COLOR'}), ("gloss", 'GLOSSY', {'COLOR'}), ("trans", 'TRANSMISSION', {'COLOR'}), ("emit", 'EMIT', None)):
            ca = me.color_attributes.new("bk_" + name, 'FLOAT_COLOR', 'POINT')
            me.color_attributes.active_color = ca
            kw = dict(type=kind, target='VERTEX_COLORS', use_clear=True)
            if pf:
                kw["pass_filter"] = pf
            try:
                bpy.ops.object.bake(**kw)
                v = np.empty(len(me.vertices) * 4, np.float32)
                ca.data.foreach_get("color", v)
                res[name] = v.reshape(-1, 4)[:, :3]
            except RuntimeError as e:
                log("bake failed", o.name, name, e)
        bakes[o.name] = res
        log("baked", o.name, {k: [round(float(x), 3) for x in v.mean(0)] for k, v in res.items()})
        bpy.data.objects.remove(tmp, do_unlink=True)
        bpy.data.meshes.remove(me)
    gpu_guard(False)

for o in objs:
    k = o.name
    if k in bad:
        continue
    t = topo[k]
    d = dict(pos=np.stack(store[k]["pos"]), nrm=np.stack(store[k]["nrm"]).astype(np.float16), tri=t["tri"], mat=t["mat"],
             frames=np.array(FRAMES, np.int32), seam_pos=np.stack(seam[k]), probe_idx=probe_idx[k], probe_pos=np.stack(probe[k]))
    for bn, v in bakes.get(k, {}).items():
        d["bake_" + bn] = v.astype(np.float32)
    np.savez(os.path.join(OUT, k + ".npz"), **d)
    R["objects"][k] = {"verts": t["n"], "tris": int(len(t["tri"])), "mats": t["mats"],
                       "mat_tris": {t["mats"][i] if i < len(t["mats"]) else str(i): int((t["mat"] == i).sum()) for i in np.unique(t["mat"])},
                       "bbox": [d["pos"].min((0, 1)).tolist(), d["pos"].max((0, 1)).tolist()],
                       "bake_mean": {bn: v.mean(0).tolist() for bn, v in bakes.get(k, {}).items()}}
json.dump(R, open(os.path.join(OUT, "jelly_extract.json"), "w"), indent=1, default=str)
print("JELLY_EXTRACT_OK", OUT, sorted(R["objects"]), "topology changes:", sorted(bad))
