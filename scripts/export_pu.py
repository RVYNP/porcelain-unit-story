"""Porcelain Unit v18 -> three.js GLB (skinned, walk clip, corrective morphs, baked body maps).

blender --background porcelain_unit_v18_clean.blend --factory-startup --python export_pu.py -- \
      --root <repo root> [--size 4096] [--nobake] [--nomeasure]

Never saves over the source. Writes:
  bake/pu_body_{basecolor,roughness,metallic,coat,sheen,specular,subsurface,normal,orm}.png  (body UV, rest pose)
  web/assets/porcelain_unit_v18.glb, web/assets/face/*.png (raw face layers), web/assets/pu_rig.json
  blend/pu_export_report.json, blend/pu_export.blend (the in-memory export scene, for inspection)
Prints PU_EXPORT_OK at the end (blender --background has no exit code).
"""
import bpy, sys, os, json, math, re, time
import numpy as np
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]


def arg(name, default=None, flag=False):
    if flag:
        return name in argv
    return argv[argv.index(name) + 1] if name in argv else default


ROOT = arg("--root")
SIZE = int(arg("--size", 4096))
NOBAKE = arg("--nobake", flag=True)
NOMEASURE = arg("--nomeasure", flag=True)
BAKE = os.path.join(ROOT, "bake")
ASSETS = os.path.join(ROOT, "web", "assets")
os.makedirs(BAKE, exist_ok=True)
os.makedirs(os.path.join(ASSETS, "face"), exist_ok=True)
REPORT = {"size": SIZE}
T0 = time.time()
scn = bpy.context.scene
arm = bpy.data.objects["Armature"]
body = bpy.data.objects["tripo_node_01a24c56"]
TRIPO_UV = [u.name for u in body.data.uv_layers if u.name != "FaceProj"][0]
H_MM = 1857.0  # 1 Blender unit = 1.857 m in every scene (armature scale 1.857, never applied)


def log(*a):
    print(f"[pu {time.time() - T0:6.1f}s]", *a, flush=True)


def gpu_guard(on):
    hs = bpy.app.handlers.render_pre if on else bpy.app.handlers.render_post
    for h in list(hs):
        if getattr(h, "__name__", "") in ("_on_init", "_on_done"):
            h()


def setup_cycles():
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
                log("cycles device", t)
                return
        except TypeError:
            pass
    log("cycles device CPU")


# ---------------------------------------------------------------------------------------------- walk clip
act = arm.animation_data.action
act.name = "walk"
REPORT["action_range"] = list(act.frame_range)


def pose_snapshot():
    return np.array([[*pb.matrix_basis.to_translation(), *pb.matrix_basis.to_quaternion()] for pb in arm.pose.bones])


snaps = {}
for f in (1, 29, 57):
    scn.frame_set(f)
    snaps[f] = pose_snapshot()
REPORT["walk_pose_diff_1_29"] = float(np.abs(snaps[1] - snaps[29]).max())
REPORT["walk_pose_diff_1_57"] = float(np.abs(snaps[1] - snaps[57]).max())
loop_end = 29 if REPORT["walk_pose_diff_1_29"] < 1e-3 else int(act.frame_range[1])
act.use_frame_range = True
act.frame_start, act.frame_end = 1, loop_end
REPORT["walk_clip_frames"] = [1, loop_end]
roots = []
for f in range(1, loop_end + 1):
    scn.frame_set(f)
    roots.append(list(arm.pose.bones[0].matrix.translation))
REPORT["walk_root_travel"] = float(np.ptp(np.array(roots), axis=0).max())
log("walk", REPORT["walk_clip_frames"], "pose diff 1-29", REPORT["walk_pose_diff_1_29"])

# ---------------------------------------------------------------------------------------------- drivers -> JSON
DRIVERS = []
for fc in body.data.shape_keys.animation_data.drivers:
    key = re.search(r'key_blocks\["(.+)"\]', fc.data_path).group(1)
    m = re.search(r"\(([\d.]+) - d / u\) / ([\d.]+)", fc.driver.expression)
    v = {x.name: [t.bone_target for t in x.targets] for x in fc.driver.variables}
    DRIVERS.append({"key": key, "c": float(m.group(1)), "w": float(m.group(2)), "d": v["d"], "u": v["u"],
                    "expr": "s = clamp((c - |d0-d1| / |u0-u1|) / w, 0, 1); value = s*s*(3-2s), positions = bone heads in world space"})


def driver_eval(dr, heads):
    d = (heads[dr["d"][0]] - heads[dr["d"][1]]).length
    u = (heads[dr["u"][0]] - heads[dr["u"][1]]).length
    s = min(1.0, max(0.0, (dr["c"] - d / u) / dr["w"]))
    return s * s * (3 - 2 * s)


# ---------------------------------------------------------------------------------------------- build the export body
mods = {m.name: m for m in body.modifiers}
sub = mods["RIG_subsurf"]
REPORT["subsurf"] = {"levels": sub.levels, "render_levels": sub.render_levels}
sub.levels = sub.render_levels  # evaluate what Cycles renders
arm.data.pose_position = 'REST'
keys = body.data.shape_keys.key_blocks
key_names = [k.name for k in keys][1:]
drv_backup = body.data.shape_keys.animation_data
for fc in list(body.data.shape_keys.animation_data.drivers):
    fc.mute = True
for k in keys[1:]:
    k.value = 0.0
for mn in ("Armature", "RIG_dqs", "RIG_elbow_csmooth"):
    mods[mn].show_viewport = False
dg = bpy.context.evaluated_depsgraph_get()
me = bpy.data.meshes.new_from_object(body.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
me.name = "PU_body"


def eval_co(ob):
    d = bpy.context.evaluated_depsgraph_get()
    ev = ob.evaluated_get(d)
    m = ev.to_mesh()
    co = np.empty(len(m.vertices) * 3, np.float32)
    m.vertices.foreach_get("co", co)
    ev.to_mesh_clear()
    return co.reshape(-1, 3)


basis = eval_co(body)
morphs = {}
for k in keys[1:]:
    k.value = 1.0
    morphs[k.name] = eval_co(body)
    k.value = 0.0
pub = bpy.data.objects.new("PU_body", me)
scn.collection.objects.link(pub)
pub.parent = arm
pub.matrix_parent_inverse = body.matrix_parent_inverse.copy()
pub.matrix_basis = body.matrix_basis.copy()
if len(pub.vertex_groups) == 0:
    for vg in body.vertex_groups:
        pub.vertex_groups.new(name=vg.name)
pub.shape_key_add(name="Basis", from_mix=False)
for kn, co in morphs.items():
    sk = pub.shape_key_add(name=kn, from_mix=False)
    sk.data.foreach_set("co", co.ravel())
REPORT["morph_max_disp_mm"] = {kn: float(np.linalg.norm(co - basis, axis=1).max() * H_MM) for kn, co in morphs.items()}
deform = {b.name for b in arm.data.bones if b.use_deform}
# three.js: 4 influences per vertex, normalised, deform bones only (what the glTF exporter writes)
gi_deform = {vg.index for vg in pub.vertex_groups if vg.name in deform}
n_over4, lost = 0, []
for v in me.vertices:
    inf = sorted(((g.weight, g.group) for g in v.groups if g.group in gi_deform and g.weight > 0), reverse=True)
    if len(inf) > 4:
        n_over4 += 1
        lost.append(sum(w for w, _ in inf[4:]) / sum(w for w, _ in inf))
    tot = sum(w for w, _ in inf[:4]) or 1.0
    for w, gi in inf[4:]:
        pub.vertex_groups[gi].remove([v.index])
    for w, gi in inf[:4]:
        pub.vertex_groups[gi].add([v.index], w / tot, 'REPLACE')
REPORT["body_verts_over_4_influences"] = n_over4
REPORT["body_weight_dropped_max_share"] = float(max(lost)) if lost else 0.0
am = pub.modifiers.new("Armature", 'ARMATURE')
am.object = arm
REPORT["body_src"] = {"verts": len(body.data.vertices), "tris": sum(len(p.vertices) - 2 for p in body.data.polygons)}
REPORT["body_export"] = {"verts": len(me.vertices), "tris": sum(len(p.vertices) - 2 for p in me.polygons),
                         "uv": [u.name for u in me.uv_layers], "vgroups": len(pub.vertex_groups),
                         "shape_keys": key_names}
log("PU_body", REPORT["body_export"]["verts"], "verts", REPORT["body_export"]["tris"], "tris", "over4", n_over4)

# ---------------------------------------------------------------------------------------------- loss measurement
if not NOMEASURE:
    arm.data.pose_position = 'POSE'
    for fc in body.data.shape_keys.animation_data.drivers:
        fc.mute = False
    for mn in ("Armature", "RIG_dqs", "RIG_elbow_csmooth"):
        mods[mn].show_viewport = True
    pkeys = pub.data.shape_keys.key_blocks

    def heads():
        return {b.name: arm.matrix_world @ b.head for b in arm.pose.bones}

    def measure(tag):
        d = bpy.context.evaluated_depsgraph_get()
        hd = heads()
        sk_ev = body.data.shape_keys.evaluated_get(d) if hasattr(body.data.shape_keys, "evaluated_get") else body.data.shape_keys
        vals = {}
        for dr in DRIVERS:
            vals[dr["key"]] = driver_eval(dr, hd)
            pkeys[dr["key"]].value = vals[dr["key"]]
        blender_vals = {k.name: round(k.value, 4) for k in sk_ev.key_blocks[1:]}
        full = eval_co(body)
        mods["RIG_dqs"].show_viewport = False
        mods["RIG_elbow_csmooth"].show_viewport = False
        lin = eval_co(body)
        mods["RIG_dqs"].show_viewport = True
        mods["RIG_elbow_csmooth"].show_viewport = True
        web = eval_co(pub)
        r = {}
        for nm, co in (("linear_blender_vs_full", lin), ("threejs_equiv_vs_full", web)):
            dd = np.linalg.norm(co - full, axis=1) * H_MM
            r[nm] = {"max_mm": round(float(dd.max()), 2), "p99_mm": round(float(np.percentile(dd, 99)), 2),
                     "mean_mm": round(float(dd.mean()), 3), "verts_over_2mm": int((dd > 2).sum())}
        r["driver_js"] = {k: round(v, 4) for k, v in vals.items() if v > 1e-4}
        r["driver_blender"] = {k: v for k, v in blender_vals.items() if v > 1e-4}
        return r

    M = {}
    for f in range(1, loop_end + 1, 2):
        scn.frame_set(f)
        M[f"walk_f{f:02d}"] = measure(f)
    # bent elbows, the case DQS + corrective smooth + the elbow keys were built for
    saved_action = arm.animation_data.action
    arm.animation_data.action = None
    modes = {pb.name: pb.rotation_mode for pb in arm.pose.bones}
    for pb in arm.pose.bones:
        pb.location = (0, 0, 0)
        pb.rotation_quaternion = (1, 0, 0, 0)
        pb.rotation_euler = (0, 0, 0)
        pb.scale = (1, 1, 1)
    best = None
    for sign in (1, -1):
        for side in "LR":
            pb = arm.pose.bones[f"{side}_Forearm"]
            pb.rotation_mode = 'XYZ'
            pb.rotation_euler = (math.radians(100) * sign, 0, 0)
        bpy.context.view_layer.update()
        hd = heads()
        v = driver_eval([d for d in DRIVERS if d["key"] == "RIG_L_elbow_bend"][0], hd)
        if best is None or v > best[1]:
            best = (sign, v)
    for side in "LR":
        arm.pose.bones[f"{side}_Forearm"].rotation_euler = (math.radians(100) * best[0], 0, 0)
    bpy.context.view_layer.update()
    M["elbows_100deg"] = measure("elbow")
    for pb in arm.pose.bones:
        pb.rotation_euler = (0, 0, 0)
        pb.rotation_mode = modes[pb.name]
    arm.animation_data.action = saved_action
    REPORT["deform_vs_blender"] = M
    for k in pkeys[1:]:
        k.value = 0.0
    walk = [v for k, v in M.items() if k.startswith("walk")]
    REPORT["deform_summary"] = {
        "walk_threejs_max_mm": max(w["threejs_equiv_vs_full"]["max_mm"] for w in walk),
        "walk_threejs_p99_mm": max(w["threejs_equiv_vs_full"]["p99_mm"] for w in walk),
        "walk_linear_max_mm": max(w["linear_blender_vs_full"]["max_mm"] for w in walk),
        "elbow100_threejs": M["elbows_100deg"]["threejs_equiv_vs_full"],
        "elbow100_linear": M["elbows_100deg"]["linear_blender_vs_full"]}
    log("deform", REPORT["deform_summary"])
    arm.data.pose_position = 'REST'
    for fc in body.data.shape_keys.animation_data.drivers:
        fc.mute = True
    for k in keys[1:]:
        k.value = 0.0
    scn.frame_set(1)

# ---------------------------------------------------------------------------------------------- bakes (body UV, rest pose)
mat = body.material_slots[0].material
ru = mat.node_tree.nodes["pu_regions"]
CHANNELS = {  # name: (socket, colour?)
    "basecolor": (mat.node_tree.nodes["v18_crevice_mix"].outputs[2], True),
    "roughness": (ru.outputs["Roughness"], False),
    "metallic": (ru.outputs["Metallic"], False),
    "coat": (ru.outputs["Coat Weight"], False),
    "sheen": (ru.outputs["Sheen Weight"], False),
    "specular": (ru.outputs["Specular IOR Level"], False),
    "subsurface": (ru.outputs["Subsurface Weight"], False),
}


def new_img(name, colour):
    im = bpy.data.images.new(name, SIZE, SIZE, alpha=False, float_buffer=False)
    im.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    return im


def save(im, path):
    im.filepath_raw = path
    im.file_format = 'PNG'
    im.save()


def pixels(im):
    a = np.empty(SIZE * SIZE * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(SIZE, SIZE, 4)


paths = {c: os.path.join(BAKE, f"pu_body_{c}.png") for c in list(CHANNELS) + ["normal", "orm"]}
pub.data.uv_layers.active = pub.data.uv_layers[TRIPO_UV]
nt = mat.node_tree
out = nt.nodes["Material Output"]
principled_link = out.inputs["Surface"].links[0].from_socket
stats = {}
if not NOBAKE:
    setup_cycles()
    scn.cycles.use_denoising = False
    scn.render.bake.margin = 16
    scn.render.bake.margin_type = 'EXTEND'
    scn.render.bake.use_clear = True
    for o in bpy.context.view_layer.objects:
        o.select_set(o == pub)
    bpy.context.view_layer.objects.active = pub
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.name = "bake_target"
    em = nt.nodes.new("ShaderNodeEmission")
    nt.nodes.active = tex
    gpu_guard(True)
    for c, (sock, colour) in CHANNELS.items():
        im = new_img(f"bake_{c}", colour)
        tex.image = im
        nt.nodes.active = tex
        nt.links.new(sock, em.inputs["Color"])
        nt.links.new(em.outputs[0], out.inputs["Surface"])
        scn.cycles.samples = 16 if c == "basecolor" else 8
        t = time.time()
        bpy.ops.object.bake(type='EMIT', margin=16, use_clear=True)
        px = pixels(im)[..., :3]
        stats[c] = {"min": float(px.min()), "max": float(px.max()), "mean": float(px.mean()), "s": round(time.time() - t, 1)}
        save(im, paths[c])
        log("baked", c, stats[c])
    nt.links.new(principled_link, out.inputs["Surface"])
    im = new_img("bake_normal", False)
    tex.image = im
    nt.nodes.active = tex
    scn.cycles.samples = 64
    t = time.time()
    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', margin=16, use_clear=True)
    stats["normal"] = {"s": round(time.time() - t, 1)}
    save(im, paths["normal"])
    gpu_guard(False)
    log("baked normal", stats["normal"])
    nt.nodes.remove(tex)
    nt.nodes.remove(em)
    # ORM: R = 1 (no AO), G = roughness, B = metallic
    orm = bpy.data.images.new("bake_orm", SIZE, SIZE, alpha=False, float_buffer=False)
    orm.colorspace_settings.name = 'Non-Color'
    rg = pixels(bpy.data.images["bake_roughness"])
    mt = pixels(bpy.data.images["bake_metallic"])
    o = np.ones((SIZE, SIZE, 4), np.float32)
    o[..., 1] = rg[..., 0]
    o[..., 2] = mt[..., 0]
    orm.pixels.foreach_set(o.ravel())
    save(orm, paths["orm"])
    REPORT["bake_stats"] = stats
REPORT["bake_files"] = {c: p for c, p in paths.items() if os.path.exists(p)}


def load(c, colour):
    im = bpy.data.images.load(paths[c], check_existing=True)
    im.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    return im


# ---------------------------------------------------------------------------------------------- export materials
def principled_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    n = m.node_tree.nodes
    return m, n, m.node_tree.links, n["Principled BSDF"]


def body_material(name, alpha_attr=None):
    m, n, l, p = principled_mat(name)
    b = n.new("ShaderNodeTexImage"); b.image = load("basecolor", True)
    l.new(b.outputs["Color"], p.inputs["Base Color"])
    o = n.new("ShaderNodeTexImage"); o.image = load("orm", False)
    sep = n.new("ShaderNodeSeparateColor")
    l.new(o.outputs["Color"], sep.inputs[0])
    l.new(sep.outputs["Green"], p.inputs["Roughness"])
    l.new(sep.outputs["Blue"], p.inputs["Metallic"])
    nm = n.new("ShaderNodeTexImage"); nm.image = load("normal", False)
    nmap = n.new("ShaderNodeNormalMap"); nmap.uv_map = TRIPO_UV
    l.new(nm.outputs["Color"], nmap.inputs["Color"])
    l.new(nmap.outputs["Normal"], p.inputs["Normal"])
    c = n.new("ShaderNodeTexImage"); c.image = load("coat", False)
    sc = n.new("ShaderNodeSeparateColor")
    l.new(c.outputs["Color"], sc.inputs[0])
    l.new(sc.outputs["Red"], p.inputs["Coat Weight"])
    p.inputs["Coat Roughness"].default_value = nt.nodes["Principled BSDF"].inputs["Coat Roughness"].default_value
    p.inputs["IOR"].default_value = nt.nodes["Principled BSDF"].inputs["IOR"].default_value
    uvn = n.new("ShaderNodeUVMap"); uvn.uv_map = TRIPO_UV
    for t in (b, o, nm, c):
        l.new(uvn.outputs["UV"], t.inputs["Vector"])
    if alpha_attr:
        ca = n.new("ShaderNodeVertexColor"); ca.layer_name = alpha_attr
        l.new(ca.outputs["Alpha"], p.inputs["Alpha"])
        m.surface_render_method = 'BLENDED'
    return m


def socket_const(sock):
    return sock.default_value if not sock.is_linked else None


def vc_bake(ob, colour_socket_fn, attr, samples=8):
    """Bake each material's chosen socket (via emission) to a CORNER byte colour attribute on ob."""
    ob.data.color_attributes.new(attr, 'BYTE_COLOR', 'CORNER')
    ob.data.color_attributes.active_color = ob.data.color_attributes[attr]
    saved = []
    for ms in ob.material_slots:
        mm = ms.material
        t = mm.node_tree
        o_ = [x for x in t.nodes if x.bl_idname == 'ShaderNodeOutputMaterial' and x.is_active_output][0]
        prev = o_.inputs["Surface"].links[0].from_socket
        e = t.nodes.new("ShaderNodeEmission")
        src = colour_socket_fn(mm)
        if isinstance(src, bpy.types.NodeSocket):
            t.links.new(src, e.inputs["Color"])
        else:
            e.inputs["Color"].default_value = src
        t.links.new(e.outputs[0], o_.inputs["Surface"])
        saved.append((t, o_, prev, e))
    for o in bpy.context.view_layer.objects:
        o.select_set(o == ob)
    bpy.context.view_layer.objects.active = ob
    scn.cycles.samples = samples
    bpy.ops.object.bake(type='EMIT', target='VERTEX_COLORS', use_clear=True)
    for t, o_, prev, e in saved:
        t.links.new(prev, o_.inputs["Surface"])
        t.nodes.remove(e)
    a = np.empty(len(ob.data.loops) * 4, np.float32)
    ob.data.color_attributes[attr].data.foreach_get("color", a)
    return a.reshape(-1, 4)


def principled_of(mm):
    return [x for x in mm.node_tree.nodes if x.bl_idname == 'ShaderNodeBsdfPrincipled'][0]


def input_src(mm, name):
    s = principled_of(mm).inputs[name]
    return s.links[0].from_socket if s.is_linked else (tuple(s.default_value) if hasattr(s.default_value, "__len__") else (s.default_value,) * 3 + (1.0,))


def apply_mods(ob):
    d = bpy.context.evaluated_depsgraph_get()
    keep = [m for m in ob.modifiers if m.type == 'ARMATURE']
    for m in keep:
        m.show_viewport = False
    nm = bpy.data.meshes.new_from_object(ob.evaluated_get(d), preserve_all_data_layers=True, depsgraph=d)
    for m in keep:
        m.show_viewport = True
    old = ob.data
    ob.data = nm
    for m in list(ob.modifiers):
        if m.type != 'ARMATURE':
            ob.modifiers.remove(m)
    for m in [m for m in ob.modifiers if m.name == "RIG_dqs"]:
        ob.modifiers.remove(m)
    return old


ACC = ["glasses", "pu_medallion_hd", "pu_cap_crest_hd", "pu_cap_escutcheon", "pu_cap_piping_hd", "pu_scalp_cap",
       "pu_torso_piping", "pu_lower_piping_hd", "face_mouth_seal"]
acc_report = {}
if not NOBAKE:
    gpu_guard(True)
for name in ACC:
    ob = bpy.data.objects[name]
    apply_mods(ob)
    acc_report[name] = {"verts": len(ob.data.vertices), "tris": sum(len(p.vertices) - 2 for p in ob.data.polygons),
                        "materials": [s.material.name for s in ob.material_slots]}
# procedural accessory materials -> baked vertex colour + constants
PROC = {"pu_hd_silver", "pu_torso_piping_black", "glasses_frame_black"}
const = {}
new_mats = {}
for mname in PROC:
    mm = bpy.data.materials[mname]
    p = principled_of(mm)
    const[mname] = {"metallic": p.inputs["Metallic"].default_value, "coat": p.inputs["Coat Weight"].default_value,
                    "coat_rough": socket_const(p.inputs["Coat Roughness"]), "ior": p.inputs["IOR"].default_value}
setup_cycles()
rough_acc = {m: [] for m in PROC}
crough_acc = {m: [] for m in PROC}
for name in ("glasses", "pu_medallion_hd", "pu_cap_crest_hd", "pu_cap_escutcheon", "pu_cap_piping_hd", "pu_torso_piping", "pu_lower_piping_hd"):
    ob = bpy.data.objects[name]
    for m in ob.modifiers:
        m.show_viewport = False
    if NOBAKE:
        continue
    vc_bake(ob, lambda mm: input_src(mm, "Base Color") if mm.name in PROC else (1, 1, 1, 1), "bake_col")
    r = vc_bake(ob, lambda mm: input_src(mm, "Roughness") if mm.name in PROC else (0, 0, 0, 1), "tmp_rough")
    cr = vc_bake(ob, lambda mm: input_src(mm, "Coat Roughness") if mm.name in PROC else (0, 0, 0, 1), "tmp_crough")
    mi = np.empty(len(ob.data.loops), np.int32)
    li = np.empty(len(ob.data.loops), np.int32)
    poly_mat = np.array([p.material_index for p in ob.data.polygons])
    loop_poly = np.repeat(np.arange(len(ob.data.polygons)), [p.loop_total for p in ob.data.polygons])
    for i, ms in enumerate(ob.material_slots):
        if ms.material.name in PROC:
            sel = poly_mat[loop_poly] == i
            rough_acc[ms.material.name].append(r[sel, 0])
            crough_acc[ms.material.name].append(cr[sel, 0])
    for a in ("tmp_rough", "tmp_crough"):
        ob.data.color_attributes.remove(ob.data.color_attributes[a])
    ob.data.color_attributes.active_color = ob.data.color_attributes["bake_col"]
    for m in ob.modifiers:
        m.show_viewport = True
if not NOBAKE:
    gpu_guard(False)
for mname in PROC:
    if rough_acc[mname]:
        r = np.concatenate(rough_acc[mname])
        const[mname]["roughness"] = float(np.median(r))
        const[mname]["roughness_p10_p90"] = [float(np.percentile(r, 10)), float(np.percentile(r, 90))]
        if const[mname]["coat_rough"] is None:
            const[mname]["coat_rough"] = float(np.median(np.concatenate(crough_acc[mname])))
    m, n, l, p = principled_mat(mname + "_web")
    vcn = n.new("ShaderNodeVertexColor"); vcn.layer_name = "bake_col"
    l.new(vcn.outputs["Color"], p.inputs["Base Color"])
    p.inputs["Metallic"].default_value = const[mname]["metallic"]
    p.inputs["Roughness"].default_value = const[mname].get("roughness", 0.3)
    p.inputs["Coat Weight"].default_value = const[mname]["coat"]
    p.inputs["Coat Roughness"].default_value = const[mname]["coat_rough"] or 0.03
    new_mats[mname] = m
REPORT["accessory_constants"] = const
for name in ACC:
    ob = bpy.data.objects[name]
    for ms in ob.material_slots:
        if ms.material and ms.material.name in new_mats:
            ms.material = new_mats[ms.material.name]
# lens: plain Principled transmission (thin film handled in three.js), no light-path trick
lens = bpy.data.materials["glasses_lens_shielding"]
lp = principled_of(lens)
lm, ln, ll, lpp = principled_mat("glasses_lens_web")
for k in ("Base Color", "Roughness", "IOR", "Transmission Weight", "Specular IOR Level", "Specular Tint"):
    lpp.inputs[k].default_value = lp.inputs[k].default_value
lm.surface_render_method = 'BLENDED'
REPORT["lens"] = {"base": list(lp.inputs["Base Color"].default_value), "thin_film_nm": lp.inputs["Thin Film Thickness"].default_value,
                  "thin_film_ior": lp.inputs["Thin Film IOR"].default_value, "ior": lp.inputs["IOR"].default_value,
                  "roughness": lp.inputs["Roughness"].default_value,
                  "tint_prop": bpy.data.objects["glasses"].get("glasses_tint")}
for ms in bpy.data.objects["glasses"].material_slots:
    if ms.material == lens:
        ms.material = lm
# body + seal
pub.data.materials.clear()
pub.data.materials.append(body_material("PU_body"))
seal = bpy.data.objects["face_mouth_seal"]
fade = seal.data.attributes.get("seal_fade")
REPORT["seal_fade_domain"] = (fade.domain, fade.data_type) if fade else None
# Blender: Mix Shader(fac = seal_fade, Transparent, Principled) -> alpha = seal_fade (POINT float).
# The exporter drops this mesh's colour attribute, so it goes out as the custom glTF attribute _SEAL_FADE.
vals = np.empty(len(fade.data), np.float32)
fade.data.foreach_get("value", vals)
fv = vals
sf = seal.data.attributes.new("_seal_fade", 'FLOAT', 'POINT')
sf.data.foreach_set("value", vals)
REPORT["seal_fade_range"] = [float(fv.min()), float(fv.max()), float(fv.mean())]
seal.data.materials.clear()
seal.data.materials.append(body_material("PU_seal", alpha_attr=None))
seal.data.materials[0].surface_render_method = 'BLENDED'
seal.data.uv_layers.active = seal.data.uv_layers[TRIPO_UV]
REPORT["accessories"] = acc_report

# ---------------------------------------------------------------------------------------------- face layers + rig json
face = {}
for nm_ in ("face_base", "face_eyes_half", "face_eyes_closed", "face_mouth_a", "face_mouth_o"):
    im = bpy.data.images[nm_]
    p_ = os.path.join(ASSETS, "face", nm_ + ".png")
    open(p_, "wb").write(im.packed_file.data)
    face[nm_] = {"size": list(im.size), "bytes": len(im.packed_file.data)}
REPORT["face_layers"] = face
rig = {"drivers": DRIVERS, "face_eyes": {"0": "open", "1": "half", "2": "closed", "3": "wink, her left eye closed (FaceProj u > 0.5)", "4": "wink, her right eye closed"},
       "face_mouth": {"0": "closed", "1": "A", "2": "O"},
       "face_mix": "base = bodyBase(uv0); c = mix(base, face_base.rgb, face_base.a); c = mix(c, eyes_half, a*is_half); c = mix(c, eyes_closed, a*closed_sel); c = mix(c, mouth_a, a*is_A); c = mix(c, mouth_o, a*is_O); textures sampled at FaceProj (uv1), CLIP outside [0,1]",
       "scale_to_scene": 1.857, "faces": "+X (Blender) = +X (three.js)",
       "lens": REPORT["lens"], "uv0": TRIPO_UV, "uv1": "FaceProj"}
json.dump(rig, open(os.path.join(ASSETS, "pu_rig.json"), "w"), indent=1)

# ---------------------------------------------------------------------------------------------- export
keep = {arm, pub} | {bpy.data.objects[n] for n in ACC}
for o in list(bpy.data.objects):
    if o not in keep:
        bpy.data.objects.remove(o, do_unlink=True)
for o in keep:
    o.hide_render = False
    o.hide_viewport = False
    o.hide_set(False)
arm.data.pose_position = 'POSE'
arm["face_eyes"] = 0
arm["face_mouth"] = 0
scn.frame_set(1)
glb = os.path.join(ASSETS, "porcelain_unit_v18.glb")
GLTF_KW = dict(
    filepath=glb, export_format='GLB', use_selection=False, export_apply=False, export_texcoords=True, export_normals=True,
    export_tangents=True, export_materials='EXPORT', export_image_format='WEBP', export_image_quality=92,
    export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_skins=True, export_def_bones=False,
    export_influence_nb=4, export_morph=True, export_morph_normal=True, export_morph_tangent=False,
    export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=True, export_frame_range=False,
    export_anim_slide_to_zero=True, export_extras=True, export_yup=True, export_cameras=False, export_lights=False,
    export_attributes=True)
known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
REPORT["gltf_kw_dropped"] = [k for k in GLTF_KW if k not in known]
log("gltf kwargs not in this exporter:", REPORT["gltf_kw_dropped"])
bpy.ops.export_scene.gltf(**{k: v for k, v in GLTF_KW.items() if k in known})
REPORT["glb"] = {"path": glb, "bytes": os.path.getsize(glb)}
json.dump(REPORT, open(os.path.join(ROOT, "blend", "pu_export_report.json"), "w"), indent=1, default=str)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "blend", "pu_export.blend"), compress=True, copy=True)
log("glb", REPORT["glb"])
print("PU_EXPORT_OK", glb, REPORT["glb"]["bytes"])
