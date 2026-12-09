"""SEALER gloves, ground truth from the source rig (read-only; nothing saved): re-keys the two clips exactly as
export_sealer_anim.py does (its head is exec'd), then writes
  blend/sealer_fingers/probe.npz  - per glove: rest geometry after the Mask modifier (positions, loop triangles, corner
                                    normals), source skin weights (deform bones, normalised like the Armature modifier),
                                    bone rest / pose matrices at the 12 Hz export samples, and evaluated positions +
                                    normals on a dense test grid (every 1/8 s of both clips)
  blend/sealer_fingers/probe.json - modifier settings, influence counts, render cameras (root space)
  blend/sealer_fingers/blender_<tag>_<L|R>.png - EEVEE close-ups of both hands at the check times
blender --background dressing_sealer_final_v5_thighs.blend --factory-startup --python probe_sealer_fingers.py -- --root <repo root>
Prints SEALER_FINGERS_PROBE_OK.
"""
import bpy, sys, os, json, math
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:]
ROOT = argv[argv.index("--root") + 1]
OUT = os.path.join(ROOT, "blend", "sealer_fingers")
os.makedirs(OUT, exist_ok=True)
txt = open(os.path.join(ROOT, "scripts", "export_sealer_anim.py"), encoding="utf-8").read()
head = txt[:txt.index("# ------------------------------------------------------------------------------------------ bake samples")]
ns = {"__name__": "export_head"}
exec(compile(head, "export_sealer_anim.py(head)", "exec"), ns)  # keys pose_cycle (frame 1..) and float_idle (frame 1001..)
rig, root_inv, scn, log = ns["rig"], ns["root_inv"], ns["scn"], ns["log"]
CYC_F0, IDLE_F0, CYC_LEN, IDLE_LEN, FPS_S = ns["CYC_F0"], ns["IDLE_F0"], ns["CYC_LEN"], ns["IDLE_LEN"], ns["FPS_S"]
F0 = {"pose_cycle": CYC_F0, "float_idle": IDLE_F0}
LEN = {"pose_cycle": CYC_LEN, "float_idle": IDLE_LEN}
J = {}
D = {}


def goto(clip, t):
    f = F0[clip] + t * 24
    scn.frame_set(int(math.floor(f)), subframe=f - math.floor(f))
    return bpy.context.evaluated_depsgraph_get()


gloves = {s: bpy.data.objects[f"SM_GLOVE_Glove.{s}"] for s in "LR"}
deform = {b.name for b in rig.data.bones if b.use_deform}
J["modifiers"] = {}
bones_used = set()
for s, o in gloves.items():
    J["modifiers"][s] = [{k: getattr(m, k) for k in ("type", "show_viewport", "show_render", "use_deform_preserve_volume", "use_vertex_groups",
                                                      "use_bone_envelopes", "use_multi_modifier", "invert_vertex_group", "vertex_group",
                                                      "threshold", "mode", "use_smooth") if hasattr(m, k)} for m in o.modifiers]
    me = o.data
    a = me.attributes.get("orig_idx") or me.attributes.new("orig_idx", 'INT', 'POINT')  # in memory only (never saved)
    a.data.foreach_set("value", np.arange(len(me.vertices), dtype=np.int32))
    # rest geometry after the Mask (the Armature modifier off)
    arm = next(m for m in o.modifiers if m.type == 'ARMATURE')
    arm.show_viewport = False
    dg = goto("pose_cycle", 0.0)
    ev = o.evaluated_get(dg)
    m2 = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    arm.show_viewport = True
    m2.transform(root_inv @ o.matrix_world)
    n = len(m2.vertices)
    co = np.empty(n * 3, np.float32)
    m2.vertices.foreach_get("co", co)
    oi = np.empty(n, np.int32)
    m2.attributes["orig_idx"].data.foreach_get("value", oi)
    m2.calc_loop_triangles()
    lt = np.empty(len(m2.loop_triangles) * 3, np.int32)
    m2.loop_triangles.foreach_get("vertices", lt)
    ll = np.empty(len(m2.loop_triangles) * 3, np.int32)
    m2.loop_triangles.foreach_get("loops", ll)
    cn = np.array([v.vector[:] for v in m2.corner_normals], np.float32)
    D[f"{s}_rest"] = co.reshape(-1, 3)
    D[f"{s}_orig"] = oi
    D[f"{s}_tri"] = lt.reshape(-1, 3)
    D[f"{s}_tri_n"] = cn[ll].reshape(-1, 3, 3)
    flat = sum(1 for p in m2.polygons if not p.use_smooth)
    bpy.data.meshes.remove(m2)
    # source weights (deform bones only; normalised by their sum, as the Armature modifier does)
    names = [vg.name for vg in o.vertex_groups]
    rows = []
    for vi in oi:
        w = [(names[g.group], g.weight) for g in me.vertices[int(vi)].groups if names[g.group] in deform and g.weight > 0]
        rows.append(w)
    cnt = np.array([len(r) for r in rows])
    J.setdefault("influences", {})[s] = {str(k): int((cnt == k).sum()) for k in range(cnt.max() + 1)}
    J.setdefault("flat_polys", {})[s] = flat
    J.setdefault("vgroups", {})[s] = names
    for r in rows:
        bones_used.update(b for b, _ in r)
    D[f"{s}_wrows"] = np.array(json.dumps(rows))
bones = sorted(bones_used)
J["bones"] = bones
log("gloves", {s: len(D[f"{s}_rest"]) for s in "LR"}, "bones", len(bones), J["influences"], J["modifiers"])
rm = lambda: root_inv @ rig.matrix_world
D["bone_rest"] = np.array([np.array(rm() @ rig.data.bones[b].matrix_local) for b in bones], np.float64)
# the export samples (12 Hz) -> bone pose matrices
smp = [("pose_cycle", i / FPS_S) for i in range(int(CYC_LEN * FPS_S) + 1)] + [("float_idle", i / FPS_S) for i in range(int(IDLE_LEN * FPS_S) + 1)]
BP = np.zeros((len(smp), len(bones), 4, 4))
for i, (c, t) in enumerate(smp):
    goto(c, t)
    M = rm()
    for j, b in enumerate(bones):
        BP[i, j] = np.array(M @ rig.pose.bones[b].matrix)
D["bone_pose"] = BP
D["smp_clip"] = np.array([c for c, _ in smp])
D["smp_t"] = np.array([t for _, t in smp], np.float32)
log("bone samples", len(smp))


def eval_glove(o, dg):
    ev = o.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=False, depsgraph=dg)
    me.transform(root_inv @ ev.matrix_world)
    n = len(me.vertices)
    co = np.empty(n * 3, np.float32)
    me.vertices.foreach_get("co", co)
    nr = np.empty(n * 3, np.float32)
    me.vertices.foreach_get("normal", nr)
    bpy.data.meshes.remove(me)
    return co.reshape(-1, 3), nr.reshape(-1, 3)


# dense test grid: every 1/8 s of both clips (most of these fall between the 12 Hz export samples)
if "--renders-only" not in argv:
    grid = [("pose_cycle", i / 8) for i in range(int(CYC_LEN * 8) + 1)] + [("float_idle", i / 8) for i in range(int(IDLE_LEN * 8) + 1)]
    P = {s: np.zeros((len(grid), len(D[f"{s}_rest"]), 3), np.float32) for s in "LR"}
    N = {s: np.zeros_like(P[s]) for s in "LR"}
    for i, (c, t) in enumerate(grid):
        dg = goto(c, t)
        for s, o in gloves.items():
            P[s][i], N[s][i] = eval_glove(o, dg)
        if i % 40 == 0:
            log("grid", i, "/", len(grid))
    for s in "LR":
        D[f"{s}_grid_pos"] = P[s]
        D[f"{s}_grid_nrm"] = N[s]
    D["grid_clip"] = np.array([c for c, _ in grid])
    D["grid_t"] = np.array([t for _, t in grid], np.float32)
    np.savez_compressed(os.path.join(OUT, "probe.npz"), **D)
    log("probe.npz written")

# ---- EEVEE close-ups of both hands (same cameras go to three.js through probe.json)
CHECK = [(f"cyc_p{k}", "pose_cycle", 3 * (k - 1) + 0.75) for k in range(1, 7)] + \
        [(f"cyc_m{k}", "pose_cycle", 3 * (k - 1) + 2.25) for k in range(1, 7)] + \
        [(f"idle_{t:04.1f}".replace(".", "_"), "float_idle", t) for t in (0.0, 2.0, 4.0, 6.0, 7.0, 8.0, 9.0, 10.0, 12.0, 14.0)]
col = bpy.data.collections["SEALER_candid"]
keep = set(col.all_objects) - set(bpy.data.collections["SEALER_lights"].all_objects)
for o in scn.objects:
    if o not in keep:
        o.hide_render = True
w = bpy.data.worlds.new("probe_grey")
w.use_nodes = True
w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.5, 0.5, 0.5, 1)
w.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.6
scn.world = w
for eng in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
    try:
        scn.render.engine = eng
        break
    except TypeError:
        pass
scn.render.resolution_x = scn.render.resolution_y = 640
scn.render.resolution_percentage = 100
scn.render.film_transparent = False
scn.view_settings.view_transform = 'AgX'
try:
    scn.eevee.taa_render_samples = 16
except AttributeError:
    pass
cam_d = bpy.data.cameras.new("probe_cam")
cam_d.lens, cam_d.sensor_width, cam_d.sensor_fit = 50, 36, 'HORIZONTAL'
cam_d.clip_start = 0.01
cam = bpy.data.objects.new("probe_cam", cam_d)
scn.collection.objects.link(cam)
sun_d = bpy.data.lights.new("probe_sun", 'SUN')
sun_d.energy = 3.0
sun = bpy.data.objects.new("probe_sun", sun_d)
scn.collection.objects.link(sun)
scn.camera = cam
for mk in scn.timeline_markers:  # the dressing-room markers switch cameras on frame change
    mk.camera = None
scn.render.use_motion_blur = False
scn.render.use_compositing = False  # the dressing-room file's compositor / sequencer would replace the frame
scn.render.use_sequencer = False
root_m = root_inv.inverted()
J["cams"] = {}
chest_b = "DEF-spine.003" if "DEF-spine.003" in rig.pose.bones else rig.pose.bones[0].name
if "--one" in argv:
    CHECK = CHECK[:1]
for tag, c, t in CHECK:
    dg = goto(c, t)
    chest = (rm() @ rig.pose.bones[chest_b].matrix).translation
    led = sum(((root_inv @ bpy.data.objects[n].evaluated_get(dg).matrix_world).translation for n in ("SM_HELMET_LED.L", "SM_HELMET_LED.R")), Vector()) / 2
    head = (rm() @ rig.pose.bones["DEF-spine.006"].matrix).translation if "DEF-spine.006" in rig.pose.bones else chest
    fwd = led - head
    fwd.z = 0
    fwd.normalize()
    for s, o in gloves.items():
        p, _ = eval_glove(o, dg)
        cen = Vector(p.mean(0).tolist())
        out = (cen - chest)
        out.z = 0
        d = (out.normalized() * 1.0 + fwd * 0.9 + Vector((0, 0, 0.3))).normalized()  # outside the body, in front of it
        pos = cen + d * 0.55
        up = Vector((0, 0, 1))
        J["cams"][f"{tag}_{s}"] = {"clip": c, "t": t, "pos": list(pos), "target": list(cen), "up": list(up), "lens": 50, "sensor": 36}
        q = (cen - pos).to_track_quat('-Z', 'Y')
        cam.matrix_world = root_m @ Matrix.LocRotScale(pos, q, None)
        sun.matrix_world = root_m @ Matrix.LocRotScale(pos, ((cen - pos) + Vector((0.2, 0, -0.25))).to_track_quat('-Z', 'Y'), None)
        scn.render.filepath = os.path.join(OUT, f"blender_{tag}_{s}.png")
        scn.camera = cam
        cam.data.dof.use_dof = False
        log("render cam", s, scn.name, bpy.context.scene.name, scn.camera.name, tuple(round(x, 3) for x in cam.matrix_world.translation),
            tuple(round(x, 3) for x in cen), [x.name for x in bpy.data.scenes], scn.render.use_compositing, scn.render.use_sequencer,
            bpy.context.view_layer.name, [v.name for v in scn.view_layers if v.use])
        bpy.ops.render.render(write_still=True, scene=scn.name)
    log("rendered", tag)
json.dump(J, open(os.path.join(OUT, "probe.json"), "w"), indent=1, default=str)
print("SEALER_FINGERS_PROBE_OK", len(CHECK), "check times")
