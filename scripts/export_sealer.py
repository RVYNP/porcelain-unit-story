"""SEALER R8 -> static posed GLB for three.js (constants per material, hidden parts dropped, over-dense parts decimated
within a measured error bound). Never saves over the source.

blender --background dressing_sealer_final_v5_thighs.blend --factory-startup --python export_sealer.py -- \
      --root <repo root> --frame 1 [--dense 40000] [--p99-mm 0.25] [--max-mm 1.5]
Writes web/assets/<name>.glb, blend/<name>_export_report.json, blend/<name>_export.blend (--name, default sealer_r8).
Prints SEALER_EXPORT_OK.
"""
import bpy, bmesh, sys, os, json, math, time, random
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index("--") + 1:]


def arg(n, d=None):
    return argv[argv.index(n) + 1] if n in argv else d


ROOT = arg("--root")
FRAME = int(arg("--frame", 1))
DENSE = int(arg("--dense", 40000))
P99 = float(arg("--p99-mm", 0.25)) / 1000.0
MAXE = float(arg("--max-mm", 1.5)) / 1000.0
NAME = arg("--name", "sealer_r8")
T0 = time.time()
R = {"frame": FRAME, "dense_threshold": DENSE, "p99_bound_mm": P99 * 1000, "max_bound_mm": MAXE * 1000}
scn = bpy.context.scene
random.seed(7)


def log(*a):
    print(f"[sealer {time.time() - T0:6.1f}s]", *a, flush=True)


def gpu_guard(on):
    for h in list(bpy.app.handlers.render_pre if on else bpy.app.handlers.render_post):
        if getattr(h, "__name__", "") in ("_on_init", "_on_done"):
            h()


scn.timeline_markers.clear()
scn.frame_set(FRAME)
col = bpy.data.collections["SEALER_candid"]
lights = set(bpy.data.collections["SEALER_lights"].all_objects)
src = [o for o in col.all_objects if o not in lights and o.type in ('MESH', 'CURVE', 'SURFACE', 'META', 'FONT', 'CURVES')
       and not o.hide_render and o.visible_get()]
root = bpy.data.objects["SEALER_root"]
root_inv = root.matrix_world.inverted()
dg = bpy.context.evaluated_depsgraph_get()

# ------------------------------------------------------------------------------------------ freeze the pose
parts = []
for o in src:
    ev = o.evaluated_get(dg)
    try:
        me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=False, depsgraph=dg)
    except RuntimeError:
        continue
    if len(me.polygons) == 0:
        bpy.data.meshes.remove(me)
        continue
    slots = [s.material for s in ev.material_slots]
    me.materials.clear()
    for m in slots:
        me.materials.append(m)
    me.transform(root_inv @ ev.matrix_world)  # SEALER_root-local: the robot stands at the origin
    if (root_inv @ ev.matrix_world).determinant() < 0:
        me.flip_normals()
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    parts.append({"name": o.name, "mesh": me, "tris": sum(len(p.vertices) - 2 for p in me.polygons),
                  "mats": [m.name if m else None for m in slots]})
R["source_objects"] = len(parts)
R["source_tris"] = sum(p["tris"] for p in parts)
log("frozen", len(parts), "parts", R["source_tris"], "tris")

# ------------------------------------------------------------------------------------------ material constants (probe bakes)
mats = sorted({m for p in parts for m in p["mats"] if m})
TRANSP = set()


def find_principled(nt):
    for n in nt.nodes:
        if n.bl_idname == 'ShaderNodeBsdfPrincipled':
            return n, nt
    for n in nt.nodes:
        if n.bl_idname == 'ShaderNodeGroup' and n.node_tree:
            r = find_principled(n.node_tree)
            if r[0]:
                return r
    return None, None


scn.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
for t in ('OPTIX', 'CUDA'):
    try:
        prefs.compute_device_type = t
        prefs.get_devices()
        if any(d.type == t for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == t
            scn.cycles.device = 'GPU'
            break
    except TypeError:
        pass
scn.cycles.samples = 16
bpy.ops.mesh.primitive_uv_sphere_add(radius=0.05, segments=48, ring_count=24, location=(0, 0, -50))
probe = bpy.context.active_object
probe.name = "PROBE"
img = bpy.data.images.new("probe", 64, 64, alpha=True, float_buffer=True)
img.colorspace_settings.name = 'Non-Color'


def bake(kind, pf=None):
    kw = {"type": kind, "use_clear": True, "margin": 0}
    if pf:
        kw["pass_filter"] = pf
    bpy.ops.object.bake(**kw)
    a = np.empty(64 * 64 * 4, np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(-1, 4)[:, :3].mean(0)


lum = lambda v: 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]


def derive_group(c):
    """Shader built inside a node group: Principled inputs are not reachable from the top, so read the colour passes.
    Clear: transmission colour; metal: no diffuse but a strong glossy colour (gunmetal 0.07, chrome 0.55);
    dielectric glossy albedo stays ~0.02-0.04."""
    if lum(c["trans_col"]) > 0.2:
        c.update({"Transmission Weight": 1.0, "Metallic": 0.0, "Base Color": c["trans_col"]})
    elif lum(c["diffuse_col"]) < 0.01 and lum(c["glossy_col"]) > 0.05:
        c.update({"Transmission Weight": 0.0, "Metallic": 1.0, "Base Color": c["glossy_col"]})
    else:
        c.update({"Transmission Weight": 0.0, "Metallic": 0.0, "Base Color": c["diffuse_col"]})
    c.update({"Coat Weight": 0.0, "Alpha": 1.0, "Roughness": c["roughness"]})


CONSTS = arg("--consts")  # reuse the probe bakes of an earlier report (they take ~10 min: every bake re-syncs the scene)
consts = json.load(open(CONSTS))["materials"] if CONSTS else {}
if not CONSTS:
    gpu_guard(True)
for o in bpy.context.view_layer.objects:
    o.select_set(o == probe)
bpy.context.view_layer.objects.active = probe
for mn in mats:
    if mn in consts:
        c = consts[mn]
        if c["source"].startswith("group"):
            derive_group(c)
        continue
    m = bpy.data.materials[mn]
    probe.data.materials.clear()
    probe.data.materials.append(m)
    nt = m.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = img
    nt.nodes.active = tex
    out = [n for n in nt.nodes if n.bl_idname == 'ShaderNodeOutputMaterial' and n.is_active_output]
    out = out[0] if out else [n for n in nt.nodes if n.bl_idname == 'ShaderNodeOutputMaterial'][0]
    prev = out.inputs["Surface"].links[0].from_socket if out.inputs["Surface"].is_linked else None
    p, pnt = find_principled(nt)
    c = {"source": "principled" if p and pnt == nt else ("group:" + pnt.name if p else "none")}
    try:
        c["diffuse_col"] = bake('DIFFUSE', {'COLOR'}).tolist()
        c["glossy_col"] = bake('GLOSSY', {'COLOR'}).tolist()
        c["trans_col"] = bake('TRANSMISSION', {'COLOR'}).tolist()
        c["roughness"] = float(bake('ROUGHNESS')[0])
        c["emit"] = bake('EMIT').tolist()
        if c["source"] == "principled":  # top-level Principled: mean of each linked input via emission
            em = nt.nodes.new("ShaderNodeEmission")
            for k in ("Base Color", "Metallic", "Coat Weight", "Transmission Weight", "Alpha", "Roughness"):
                s = p.inputs[k]
                if s.is_linked:
                    nt.links.new(s.links[0].from_socket, em.inputs["Color"])
                    nt.links.new(em.outputs[0], out.inputs["Surface"])
                    v = bake('EMIT')
                    c[k] = v.tolist() if k == "Base Color" else float(v[0])
                else:
                    v = s.default_value
                    c[k] = list(v)[:3] if k == "Base Color" else float(v)
            nt.nodes.remove(em)
            if prev:
                nt.links.new(prev, out.inputs["Surface"])
    finally:
        nt.nodes.remove(tex)
    if c["source"] != "principled":
        derive_group(c)
    consts[mn] = c
    log("material", mn, {k: (round(v, 3) if isinstance(v, float) else v) for k, v in c.items() if k in ("Base Color", "Metallic", "Roughness", "Coat Weight", "Transmission Weight", "Alpha", "emit", "source")})
if not CONSTS:
    gpu_guard(False)
R["materials"] = consts
bpy.data.objects.remove(probe, do_unlink=True)
for mn, c in consts.items():
    if c["Transmission Weight"] > 0.5 or c["Alpha"] < 0.9:
        TRANSP.add(mn)
R["transparent_materials"] = sorted(TRANSP)

# ------------------------------------------------------------------------------------------ hidden-part test
# Opaque BVH of every part; from up to 48 surface samples per part cast 24 rays over the normal's hemisphere.
# A part is visible if any ray leaves without hitting an opaque surface (transmissive parts don't block).
verts, polys, owner = [], [], []
base = 0
for i, p in enumerate(parts):
    me = p["mesh"]
    tm = [p["mats"][pp.material_index] if pp.material_index < len(p["mats"]) else None for pp in me.polygons]
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    verts.extend(map(tuple, co.reshape(-1, 3)))
    for pp, mn in zip(me.polygons, tm):
        if mn in TRANSP:
            continue
        polys.append([base + v for v in pp.vertices])
        owner.append(i)
    base += len(me.vertices)
bvh = BVHTree.FromPolygons(verts, polys, epsilon=0.0)
del verts, polys
log("bvh built", len(owner), "opaque polys")


def hemi(n, k):
    out = []
    t = n.orthogonal().normalized()
    b = n.cross(t)
    for j in range(k):
        u, v = random.random(), random.random()
        r, ph = math.sqrt(u), 2 * math.pi * v
        out.append((t * (r * math.cos(ph)) + b * (r * math.sin(ph)) + n * math.sqrt(max(0.0, 1 - u))).normalized())
    return out


hidden = []
for i, p in enumerate(parts):
    me = p["mesh"]
    n = len(me.polygons)
    idx = random.sample(range(n), min(48, n))
    vis = False
    for pi in idx:
        pp = me.polygons[pi]
        nrm = pp.normal
        o = pp.center + nrm * 0.0005
        for d in hemi(nrm, 24) + hemi(-nrm, 8):  # also the back side: thin shells are seen from both sides
            oo = o if d.dot(nrm) > 0 else pp.center - nrm * 0.0005
            hit = bvh.ray_cast(oo, d, 10.0)
            if hit[0] is None:
                vis = True
                break
        if vis:
            break
    p["visible"] = vis
    if not vis:
        hidden.append(i)
R["hidden_parts"] = [{"name": parts[i]["name"], "tris": parts[i]["tris"]} for i in hidden]
R["hidden_tris"] = sum(parts[i]["tris"] for i in hidden)
log("hidden", len(hidden), "parts", R["hidden_tris"], "tris")

# ------------------------------------------------------------------------------------------ decimate dense visible parts within the bound
dec_report = []


def decimated(me, ratio):
    ob = bpy.data.objects.new("tmp_dec", me)
    scn.collection.objects.link(ob)
    md = ob.modifiers.new("d", 'DECIMATE')
    md.ratio = ratio
    md.use_collapse_triangulate = True
    d = bpy.context.evaluated_depsgraph_get()
    nm = bpy.data.meshes.new_from_object(ob.evaluated_get(d), depsgraph=d)
    bpy.data.objects.remove(ob, do_unlink=True)
    return nm


def error(orig, dec):
    co = np.empty(len(orig.vertices) * 3, np.float32)
    orig.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    if len(co) > 20000:
        co = co[np.random.default_rng(3).choice(len(co), 20000, replace=False)]
    bm = bmesh.new()
    bm.from_mesh(dec)
    t = BVHTree.FromBMesh(bm)
    bm.free()
    ds = np.array([t.find_nearest(Vector(c))[3] for c in co])
    return float(np.percentile(ds, 99)), float(ds.max())


def welded(me, dist=1e-5):
    """Merge coincident vertices (0.01 mm): several panels are triangle soups that Decimate can't collapse."""
    bm = bmesh.new()
    bm.from_mesh(me)
    n0 = len(bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=dist)
    out = bpy.data.meshes.new(me.name + "_w")
    bm.to_mesh(out)
    bm.free()
    for m in me.materials:
        out.materials.append(m)
    return out, n0, len(out.vertices)


for i, p in enumerate(parts):
    if not p["visible"] or p["tris"] <= DENSE:
        continue
    me = p["mesh"]
    wme, v0, v1 = welded(me)
    chosen = None
    for ratio in (0.02, 0.05, 0.1, 0.2, 0.35, 0.5):
        nm = decimated(wme, ratio)
        p99, mx = error(me, nm)
        ok = p99 <= P99 and mx <= MAXE
        if ok:
            chosen = (ratio, nm, p99, mx)
            break
        bpy.data.meshes.remove(nm)
    bpy.data.meshes.remove(wme)
    if chosen:
        ratio, nm, p99, mx = chosen
        ntris = sum(len(pp.vertices) - 2 for pp in nm.polygons)
        nm.set_sharp_from_angle(angle=math.radians(30))
        ob = bpy.data.objects.new("tmp_wn", nm)
        scn.collection.objects.link(ob)
        wn = ob.modifiers.new("wn", 'WEIGHTED_NORMAL')
        wn.keep_sharp = True
        d = bpy.context.evaluated_depsgraph_get()
        nm2 = bpy.data.meshes.new_from_object(ob.evaluated_get(d), depsgraph=d)
        bpy.data.objects.remove(ob, do_unlink=True)
        dec_report.append({"name": p["name"], "tris": p["tris"], "verts_in": v0, "verts_welded": v1, "ratio": ratio, "tris_out": ntris, "p99_mm": round(p99 * 1000, 3), "max_mm": round(mx * 1000, 3)})
        p["mesh"], p["tris_out"] = nm2, ntris
    else:
        dec_report.append({"name": p["name"], "tris": p["tris"], "verts_in": v0, "verts_welded": v1, "ratio": None, "note": "no ratio within bound, kept"})
    log("decimate", dec_report[-1])
R["decimated"] = dec_report

# ------------------------------------------------------------------------------------------ web materials
web = {}
for mn, c in consts.items():
    m = bpy.data.materials.new(mn)  # original name gets .001; renamed below so three.js can match by name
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

# ------------------------------------------------------------------------------------------ assemble + export
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
for s in list(bpy.data.scenes):
    if s != scn:
        bpy.data.scenes.remove(s)
for m in list(bpy.data.materials):
    if m.name in consts and m not in web.values():
        m.name = m.name + "__src"
for mn, m in web.items():
    m.name = mn
mat_index = {mn: i for i, mn in enumerate(sorted(web))}
objs = []
for p in parts:
    if not p["visible"]:
        continue
    me = p["mesh"]
    remap = [mat_index.get(m, 0) if m else 0 for m in p["mats"]] or [0]
    mi = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("material_index", mi)
    mi = np.array(remap)[np.minimum(mi, len(remap) - 1)].astype(np.int32)
    me.materials.clear()  # note: this also zeroes every polygon's material_index, so indices are written after it
    for mn in sorted(web):
        me.materials.append(web[mn])
    me.polygons.foreach_set("material_index", mi)
    ob = bpy.data.objects.new(p["name"], me)
    scn.collection.objects.link(ob)
    objs.append(ob)
# join into one object per original top-level grouping is unnecessary: join all (one mesh, one primitive per material)
for o in objs:
    o.select_set(True)
bpy.context.view_layer.objects.active = objs[0]
with bpy.context.temp_override(active_object=objs[0], selected_editable_objects=objs, object=objs[0]):
    bpy.ops.object.join()
sealer = bpy.context.view_layer.objects.active or objs[0]
sealer.name = "SEALER_R8"
# drop unused material slots
with bpy.context.temp_override(object=sealer, active_object=sealer):
    bpy.ops.object.material_slot_remove_unused()
R["export_tris"] = sum(len(pp.vertices) - 2 for pp in sealer.data.polygons)
R["export_verts"] = len(sealer.data.vertices)
R["bbox"] = [list(map(float, np.min(np.array([v.co for v in sealer.data.vertices]), 0))), list(map(float, np.max(np.array([v.co for v in sealer.data.vertices]), 0)))]
log("export mesh", R["export_tris"], "tris", R["export_verts"], "verts", "bbox", R["bbox"])
glb = os.path.join(ROOT, "web", "assets", NAME + ".glb")
kw = dict(filepath=glb, export_format='GLB', use_selection=False, export_apply=False, export_texcoords=False, export_normals=True,
          export_tangents=False, export_materials='EXPORT', export_vertex_color='NONE', export_skins=False, export_animations=False,
          export_morph=False, export_extras=True, export_yup=True, export_cameras=False, export_lights=False)
known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
bpy.ops.export_scene.gltf(**{k: v for k, v in kw.items() if k in known})
R["glb_bytes"] = os.path.getsize(glb)
json.dump(R, open(os.path.join(ROOT, "blend", NAME + "_export_report.json"), "w"), indent=1, default=str)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "blend", NAME + "_export.blend"), compress=True, copy=True)
print("SEALER_EXPORT_OK", glb, R["glb_bytes"], R["export_tris"])
