"""Export the locked jelly's motion at RENDER level for the hi-fi web jelly (VAT source). Read-only: never saves.
blender --background STUDIO_LOCKED.blend --factory-startup --python export_vat_src.py -- OUTDIR

Subdivision modifiers are set to their render levels in memory (J_Arms 1, J_Manubrium 1; the bell is 0/0), so the
evaluated meshes are the ones Cycles renders. For every frame 1..192 (J_StagePivot space, Blender Z-up) it writes
OUTDIR/<part>_pos.npy  (192, N, 3) float32   evaluated vertex positions
OUTDIR/<part>_nrm.npy  (192, N, 3) float16   evaluated vertex normals
parts: bell, arms (render level), tent, gonads, canals, rhopalia, manu (render level), manu_base (J_Manubrium with its
subdivision removed: the 3,330 surface-deformed verts the render level is built from), arms_solid (J_Arms at level 0,
frames 1 and 64 only, for checks).
OUTDIR/<part>_topo.npz: tris (T,3) int32, tri_loops (T,3) int32, loop_vert (L,) int32, mat (T,) int16, uv_<name> (L,2),
point attributes attr_<name>; arms_base_topo.npz: the J_Arms base mesh (41,242 verts, polygons) the pc2 cache drives.
OUTDIR/vat_src.json: counts, timings, the pc2 check. Prints VAT_SRC_OK.
"""
import bpy, sys, os, json, time
import numpy as np

a = sys.argv[sys.argv.index("--") + 1:]
OUT = a[0]
os.makedirs(OUT, exist_ok=True)
scn = bpy.context.scene
F0, F1 = scn.frame_start, scn.frame_end
NF = F1 - F0 + 1
T0 = time.time()
pivot = bpy.data.objects["J_StagePivot"]
R = {"frames": [F0, F1], "parts": {}}


def log(*x):
    print(f"[vat {time.time() - T0:7.1f}s]", *x, flush=True)


for o in scn.objects:
    if o.name.startswith("J_"):
        for m in o.modifiers:
            if m.type == 'SUBSURF':
                R.setdefault("subsurf", {})[o.name] = {"levels": m.levels, "render_levels": m.render_levels,
                                                       "use_limit_surface": m.use_limit_surface, "quality": m.quality,
                                                       "uv_smooth": m.uv_smooth, "boundary_smooth": m.boundary_smooth,
                                                       "use_creases": m.use_creases}
                m.levels = m.render_levels

# J_Manubrium without its subdivision: an object copy sharing the mesh + the bound Surface Deform
man = bpy.data.objects["J_Manubrium"]
mb = man.copy()
mb.name = "VAT_ManuBase"
scn.collection.objects.link(mb)
for m in list(mb.modifiers):
    if m.type == 'SUBSURF':
        mb.modifiers.remove(m)
PARTS = {"bell": "J_Bell", "arms": "J_Arms", "tent": "J_Tentacles", "gonads": "J_BD2_Gonads", "canals": "J_BD2_Canals",
         "rhopalia": "J_BD2_Rhopalia", "manu": "J_Manubrium", "manu_base": "VAT_ManuBase"}
OB = {k: bpy.data.objects[v] for k, v in PARTS.items()}
dg = bpy.context.evaluated_depsgraph_get()


def ev(o, topo=False):
    e = o.evaluated_get(dg)
    me = e.to_mesh()
    n = len(me.vertices)
    co = np.empty(n * 3, np.float32)
    me.vertices.foreach_get("co", co)
    nr = np.empty(n * 3, np.float32)
    me.vertex_normals.foreach_get("vector", nr)
    m = np.array(pivot.matrix_world.inverted() @ e.matrix_world, np.float64)
    co = (co.reshape(-1, 3).astype(np.float64) @ m[:3, :3].T + m[:3, 3]).astype(np.float32)
    nr = nr.reshape(-1, 3) @ m[:3, :3].T.astype(np.float32)
    nr /= np.maximum(np.linalg.norm(nr, axis=1, keepdims=True), 1e-12)
    t = None
    if topo:
        me.calc_loop_triangles()
        nt = len(me.loop_triangles)
        tri = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get("vertices", tri)
        tl = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get("loops", tl)
        mi = np.empty(nt, np.int32); me.loop_triangles.foreach_get("material_index", mi)
        lv = np.empty(len(me.loops), np.int32); me.loops.foreach_get("vertex_index", lv)
        t = {"tris": tri.reshape(-1, 3), "tri_loops": tl.reshape(-1, 3), "mat": mi.astype(np.int16), "loop_vert": lv,
             "mats": [s.material.name if s.material else "" for s in o.material_slots]}
        for u in me.uv_layers:
            c = np.empty(len(me.loops) * 2, np.float32); u.data.foreach_get("uv", c)
            t["uv_" + u.name] = c.reshape(-1, 2)
        for at in me.attributes:
            if at.name.startswith(".") or at.name in ("position", "sharp_face", "sharp_edge", "material_index") or at.domain != 'POINT':
                continue
            w = {"FLOAT": 1, "INT": 1, "FLOAT_VECTOR": 3, "FLOAT_COLOR": 4, "FLOAT2": 2, "BOOLEAN": 1}.get(at.data_type)
            if not w:
                continue
            key = "value" if w == 1 else ("color" if at.data_type == "FLOAT_COLOR" else "vector")
            buf = np.empty(n * w, np.float32 if at.data_type != "INT" else np.int32)
            at.data.foreach_get(key, buf)
            t["attr_" + at.name] = buf.reshape(n, w) if w > 1 else buf
        # polygons (for one-ring / subdivision reasoning)
        ps = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get("loop_total", ps)
        t["poly_size"] = ps
    e.to_mesh_clear()
    return co, nr, t


scn.frame_set(F0)
mm = {}
for k, o in OB.items():
    co, nr, t = ev(o, topo=True)
    np.savez_compressed(os.path.join(OUT, f"{k}_topo.npz"), **{kk: vv for kk, vv in t.items() if kk != "mats"})
    R["parts"][k] = {"object": o.name, "verts": len(co), "tris": int(len(t["tris"])), "mats": t["mats"],
                     "uv": [x[3:] for x in t if x.startswith("uv_")], "attrs": [x[5:] for x in t if x.startswith("attr_")]}
    mm[k] = (np.lib.format.open_memmap(os.path.join(OUT, f"{k}_pos.npy"), "w+", np.float32, (NF, len(co), 3)),
             np.lib.format.open_memmap(os.path.join(OUT, f"{k}_nrm.npy"), "w+", np.float16, (NF, len(co), 3)))
    log(k, len(co), "verts", len(t["tris"]), "tris", R["parts"][k]["uv"])

# J_Arms base mesh (pc2 drives it) + the arms at level 0 (solidified) for checks
arms = OB["arms"]
bm = arms.data
nb = len(bm.vertices)
bco = np.empty(nb * 3, np.float32); bm.vertices.foreach_get("co", bco)
ps = np.empty(len(bm.polygons), np.int32); bm.polygons.foreach_get("loop_total", ps)
lv = np.empty(len(bm.loops), np.int32); bm.loops.foreach_get("vertex_index", lv)
ed = np.empty(len(bm.edges) * 2, np.int32); bm.edges.foreach_get("vertices", ed)
np.savez_compressed(os.path.join(OUT, "arms_base_topo.npz"), co=bco.reshape(-1, 3), poly_size=ps, loop_vert=lv, edges=ed.reshape(-1, 2))
mbase = np.array(arms.matrix_world, np.float64)
R["arms_base"] = {"verts": nb, "polys": len(bm.polygons), "local_to_pivot": [list(r) for r in (np.linalg.inv(np.array(pivot.matrix_world)) @ mbase)]}

counts = {}
for f in range(F0, F1 + 1):
    scn.frame_set(f)
    for k, o in OB.items():
        co, nr, _ = ev(o)
        if len(co) != mm[k][0].shape[1]:
            counts.setdefault(k, []).append((f, len(co)))
            continue
        mm[k][0][f - F0] = co
        mm[k][1][f - F0] = nr.astype(np.float16)
    if f in (1, 64):
        # arms at level 0 (= solidify + lip displacement, no subdivision) for the stencil checks
        sub = arms.modifiers["J_Subsurf"]
        sub.levels = 0
        dg.update()
        co, nr, t = ev(arms, topo=(f == 1))
        np.save(os.path.join(OUT, f"arms_solid_pos_f{f:03d}.npy"), co)
        if t is not None:
            np.savez_compressed(os.path.join(OUT, "arms_solid_topo.npz"), **{kk: vv for kk, vv in t.items() if kk != "mats"})
        # and the bare cache (solidify, subsurf, lip off) to check the pc2 reading
        sv = {m.name: m.show_viewport for m in arms.modifiers}
        for m in arms.modifiers:
            if m.type != 'MESH_CACHE':
                m.show_viewport = False
        dg.update()
        co, _, _ = ev(arms)
        np.save(os.path.join(OUT, f"arms_cache_pos_f{f:03d}.npy"), co)
        for m in arms.modifiers:
            m.show_viewport = sv[m.name]
        sub.levels = sub.render_levels
        dg.update()
    if f % 16 == 0:
        log("frame", f)
for k in mm:
    mm[k][0].flush(); mm[k][1].flush()
R["topology_changes"] = counts
R["seconds"] = round(time.time() - T0, 1)
json.dump(R, open(os.path.join(OUT, "vat_src.json"), "w"), indent=1, default=str)
print("VAT_SRC_OK", OUT, "topology changes:", counts)
