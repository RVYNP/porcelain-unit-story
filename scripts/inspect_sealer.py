"""Read-only inspection of the SEALER_candid collection. Never saves.
blender --background dressing_sealer_final_v5_thighs.blend --factory-startup --python inspect_sealer.py -- OUT.json
"""
import bpy, sys, json

out = sys.argv[sys.argv.index("--") + 1]
col = bpy.data.collections["SEALER_candid"]
lights = bpy.data.collections.get("SEALER_lights")
light_objs = set(lights.all_objects) if lights else set()
dg = bpy.context.evaluated_depsgraph_get()
R = {"children": [c.name for c in col.children], "objects": [], "materials": {}, "actions": []}
mats = set()
tot = 0
for o in col.all_objects:
    if o in light_objs:
        continue
    d = {"name": o.name, "type": o.type, "parent": o.parent.name if o.parent else None, "ptype": o.parent_type,
         "pbone": o.parent_bone, "hide_render": o.hide_render, "hide_viewport": o.hide_viewport,
         "visible": o.visible_get(), "cols": [c.name for c in o.users_collection],
         "mods": [(m.type, m.name, getattr(m, "object", None) and m.object.name, m.show_render) for m in o.modifiers],
         "dims": list(o.dimensions), "scale": list(o.scale)}
    if o.type == 'MESH':
        try:
            me = o.evaluated_get(dg).to_mesh()
            d["tris_eval"] = sum(len(p.vertices) - 2 for p in me.polygons)
            o.evaluated_get(dg).to_mesh_clear()
        except Exception as e:
            d["err"] = str(e)
        d["tris"] = sum(len(p.vertices) - 2 for p in o.data.polygons)
        d["vgroups"] = len(o.vertex_groups)
        d["uv"] = [u.name for u in o.data.uv_layers]
        d["shape_keys"] = len(o.data.shape_keys.key_blocks) if o.data.shape_keys else 0
        d["mats"] = [s.material.name if s.material else None for s in o.material_slots]
        mats.update(m for m in d["mats"] if m)
        if not o.hide_render:
            tot += d.get("tris_eval", 0)
    if o.type == 'ARMATURE':
        d["bones"] = len(o.data.bones)
        d["action"] = o.animation_data.action.name if o.animation_data and o.animation_data.action else None
        d["constraints"] = sum(len(pb.constraints) for pb in o.pose.bones)
        d["bone_names"] = [b.name for b in o.data.bones][:200]
    if o.animation_data and o.animation_data.action:
        d["action"] = o.animation_data.action.name
    if o.constraints:
        d["obj_constraints"] = [(c.type, getattr(c, "target", None) and c.target.name, getattr(c, "subtarget", "")) for c in o.constraints]
    R["objects"].append(d)
R["tris_render_total"] = tot
for mn in sorted(mats):
    m = bpy.data.materials[mn]
    nt = m.node_tree
    kinds = sorted({n.bl_idname for n in nt.nodes})
    pr = []
    for n in nt.nodes:
        if n.bl_idname == 'ShaderNodeBsdfPrincipled':
            pr.append({k: ("LINK:" + n.inputs[k].links[0].from_node.bl_idname) if n.inputs[k].is_linked else (list(n.inputs[k].default_value) if hasattr(n.inputs[k].default_value, "__len__") else round(n.inputs[k].default_value, 4)) for k in ["Base Color", "Metallic", "Roughness", "Coat Weight", "Transmission Weight", "Normal", "Alpha", "Anisotropic", "Emission Strength"]})
    R["materials"][mn] = {"nodes": len(nt.nodes), "kinds": kinds, "principled": pr,
                          "images": sorted({n.image.name for n in nt.nodes if n.bl_idname == 'ShaderNodeTexImage' and n.image}),
                          "groups": sorted({n.node_tree.name for n in nt.nodes if n.bl_idname == 'ShaderNodeGroup' and n.node_tree})}
for a in bpy.data.actions:
    R["actions"].append({"name": a.name, "range": list(a.frame_range), "users": a.users})
R["scenes"] = [s.name for s in bpy.data.scenes]
R["frame"] = bpy.context.scene.frame_current
json.dump(R, open(out, "w"), indent=1, default=str)
print("INSPECT_SEALER_OK", out, tot)
