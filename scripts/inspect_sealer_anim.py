"""Read-only: what drives the SEALER's pose and visor/LED (for the animated export). Never saves.
blender --background dressing_sealer_final_v5_thighs.blend --factory-startup --python inspect_sealer_anim.py -- OUT.json
"""
import bpy, sys, json

out = sys.argv[sys.argv.index("--") + 1]
R = {}
scn = bpy.context.scene
col = bpy.data.collections["SEALER_candid"]
lights = set(bpy.data.collections["SEALER_lights"].all_objects)
objs = [o for o in col.all_objects if o not in lights]
rig = bpy.data.objects["RIG_SealerWaist"]


def r4(v):
    try:
        return [round(float(x), 4) for x in v]
    except TypeError:
        return round(float(v), 4) if isinstance(v, (int, float)) else str(v)


def cons(c):
    d = {"type": c.type, "name": c.name, "influence": round(c.influence, 3), "mute": c.mute}
    for k in ("target", "subtarget", "owner_space", "target_space", "use_limit_x", "use_limit_y", "use_limit_z", "min_x", "max_x", "min_y", "max_y",
              "min_z", "max_z", "pole_target", "pole_subtarget", "chain_count", "use_rotation", "use_location", "head_tail", "track_axis", "up_axis",
              "mix_mode", "set_inverse_pending"):
        if hasattr(c, k):
            v = getattr(c, k)
            d[k] = v.name if hasattr(v, "name") else r4(v) if not isinstance(v, (str, bool)) else v
    return d


def fcurves(act):
    out = []
    if not act:
        return out
    fcs = getattr(act, "fcurves", None)
    if fcs is None:  # 5.x layered actions
        fcs = [fc for l in act.layers for s in l.strips for cb in s.channelbags for fc in cb.fcurves]
    for fc in fcs:
        out.append({"path": fc.data_path, "i": fc.array_index, "keys": [[r4(k.co[0]), r4(k.co[1]), k.interpolation] for k in fc.keyframe_points]})
    return out


R["rig"] = {"bones": [], "action": rig.animation_data.action.name if rig.animation_data and rig.animation_data.action else None}
for b in rig.data.bones:
    pb = rig.pose.bones[b.name]
    R["rig"]["bones"].append({"name": b.name, "parent": b.parent.name if b.parent else None, "head": r4(b.head_local), "tail": r4(b.tail_local),
                              "deform": b.use_deform, "rot_mode": pb.rotation_mode, "lock_rot": list(pb.lock_rotation),
                              "cons": [cons(c) for c in pb.constraints]})
R["rig"]["object_cons"] = [cons(c) for c in rig.constraints]
R["rig"]["parent"] = rig.parent.name if rig.parent else None
R["rig"]["fcurves"] = fcurves(rig.animation_data.action if rig.animation_data else None)
for n in ("CTRL_SealerWaist", "SEALER_root"):
    o = bpy.data.objects[n]
    R[n] = {"parent": o.parent.name if o.parent else None, "cons": [cons(c) for c in o.constraints],
            "fcurves": fcurves(o.animation_data.action if o.animation_data else None), "loc": r4(o.location), "rot": r4(o.rotation_euler)}

parts = []
for o in objs:
    if o.type in ('ARMATURE',):
        continue
    d = {"name": o.name, "type": o.type, "parent": o.parent.name if o.parent else None, "ptype": o.parent_type, "pbone": o.parent_bone,
         "hide_render": o.hide_render, "vis": o.visible_get(), "cons": [cons(c) for c in o.constraints],
         "mods": [{"type": m.type, "object": getattr(getattr(m, "object", None), "name", None), "vg": getattr(m, "vertex_group", None)} for m in o.modifiers],
         "mats": [s.material.name if s.material else None for s in o.material_slots], "anim": bool(o.animation_data and o.animation_data.action)}
    if o.type == 'MESH':
        me = o.data
        d["verts"] = len(me.vertices)
        d["uv"] = [u.name for u in me.uv_layers]
        d["attrs"] = [a.name for a in me.attributes if not a.name.startswith(".")]
        d["shape_keys"] = [k.name for k in me.shape_keys.key_blocks] if me.shape_keys else []
        d["vgroups"] = len(o.vertex_groups)
    parts.append(d)
R["parts"] = parts
R["empties"] = [{"name": o.name, "parent": o.parent.name if o.parent else None, "ptype": o.parent_type, "pbone": o.parent_bone,
                 "cons": [cons(c) for c in o.constraints], "anim": bool(o.animation_data and o.animation_data.action)} for o in objs if o.type == 'EMPTY']

# drivers anywhere
drv = []
for coll in (bpy.data.objects, bpy.data.materials, bpy.data.shape_keys, bpy.data.armatures, bpy.data.node_groups, bpy.data.meshes):
    for idb in coll:
        ad = getattr(idb, "animation_data", None)
        if ad:
            for d in ad.drivers:
                drv.append({"id": idb.name, "path": d.data_path, "i": d.array_index, "expr": d.driver.expression,
                            "vars": [{"name": v.name, "targets": [(t.id.name if t.id else None, t.data_path, t.bone_target) for t in v.targets]} for v in d.driver.variables]})
            if ad.action and coll is not bpy.data.objects:
                drv.append({"id": idb.name, "action": ad.action.name, "fcurves": fcurves(ad.action)})
R["drivers_and_actions"] = drv

# LED / visor / face material(s): full node graph
L = {}
for m in bpy.data.materials:
    if not m.use_nodes or not any(k in m.name.upper() for k in ("LED", "VISOR", "GLYPH", "FACE", "MASK", "EYE", "SCREEN")):
        continue
    nodes = []
    for n in m.node_tree.nodes:
        nd = {"name": n.name, "type": n.bl_idname, "label": n.label}
        if n.bl_idname == "ShaderNodeTexImage" and n.image:
            im = n.image
            nd["image"] = {"name": im.name, "size": list(im.size), "file": im.filepath, "packed": bool(im.packed_file), "interp": n.interpolation, "ext": n.extension}
        if n.bl_idname == "ShaderNodeValue":
            nd["value"] = r4(n.outputs[0].default_value)
        if n.bl_idname == "ShaderNodeAttribute":
            nd["attr"] = [n.attribute_type, n.attribute_name]
        if n.bl_idname == "ShaderNodeMath":
            nd["op"] = n.operation
        if n.bl_idname == "ShaderNodeMix":
            nd["mix"] = [n.data_type, n.blend_type]
        if n.bl_idname == "ShaderNodeUVMap":
            nd["uv"] = n.uv_map
        nd["inputs"] = {s.name: r4(s.default_value) for s in n.inputs if hasattr(s, "default_value") and not s.is_linked and s.enabled}
        nodes.append(nd)
    links = [[l.from_node.name, l.from_socket.identifier, l.to_node.name, l.to_socket.identifier] for l in m.node_tree.links]
    users = [o.name for o in objs if any(s.material == m for s in o.material_slots)]
    L[m.name] = {"nodes": nodes, "links": links, "users": users}
R["led_materials"] = L
R["images"] = [{"name": im.name, "size": list(im.size), "file": im.filepath, "packed": bool(im.packed_file)} for im in bpy.data.images]
R["frame_range"] = [scn.frame_start, scn.frame_end, scn.render.fps]
R["markers"] = [[m.name, m.frame] for m in scn.timeline_markers]
json.dump(R, open(out, "w"), indent=1, default=str)
print("INSPECT_SEALER_ANIM_OK", out, len(parts), "parts", len(R["rig"]["bones"]), "bones", len(drv), "drivers/actions", list(L))
