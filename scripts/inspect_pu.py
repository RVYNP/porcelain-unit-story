"""Read-only inspection of the v18 clean character for the three.js export. Never saves.
blender --background porcelain_unit_v18_clean.blend --factory-startup --python inspect_pu.py -- OUT.json
"""
import bpy, sys, json

out = sys.argv[sys.argv.index("--") + 1]
R = {"scenes": [s.name for s in bpy.data.scenes], "objects": [], "materials": {}, "actions": [], "images": []}


def sock_src(s):
    if not s.is_linked:
        v = s.default_value
        try:
            v = list(v)
        except TypeError:
            pass
        return {"value": v}
    l = s.links[0]
    return {"from": f"{l.from_node.bl_idname}:{l.from_node.name}.{l.from_socket.name}"}


for o in bpy.data.objects:
    d = {"name": o.name, "type": o.type, "parent": o.parent.name if o.parent else None,
         "parent_type": o.parent_type, "parent_bone": o.parent_bone, "loc": list(o.location),
         "rot": list(o.rotation_euler), "scale": list(o.scale), "hide_render": o.hide_render,
         "collections": [c.name for c in o.users_collection],
         "modifiers": [{"name": m.name, "type": m.type, **({"object": m.object.name if m.object else None, "use_deform_preserve_volume": m.use_deform_preserve_volume, "use_multi_modifier": m.use_multi_modifier, "vertex_group": m.vertex_group} if m.type == 'ARMATURE' else {}), **({"levels": m.levels, "render_levels": m.render_levels, "uv_smooth": m.uv_smooth} if m.type == 'SUBSURF' else {})} for m in o.modifiers],
         "materials": [s.material.name if s.material else None for s in o.material_slots],
         "keys": list(o.keys())}
    if o.type == 'MESH':
        me = o.data
        d.update(verts=len(me.vertices), polys=len(me.polygons),
                 tris=sum(len(p.vertices) - 2 for p in me.polygons),
                 uv=[u.name for u in me.uv_layers], uv_active_render=[u.name for u in me.uv_layers if u.active_render],
                 attrs=[(a.name, a.domain, a.data_type) for a in me.attributes],
                 vgroups=len(o.vertex_groups),
                 shape_keys=[k.name for k in me.shape_keys.key_blocks] if me.shape_keys else [])
        if me.shape_keys and me.shape_keys.animation_data:
            d["sk_drivers"] = [{"path": fc.data_path, "expr": fc.driver.expression, "type": fc.driver.type,
                                "vars": [{"name": v.name, "type": v.type,
                                          "targets": [{"id": t.id.name if t.id else None, "bone": t.bone_target, "path": t.data_path, "tspace": t.transform_space, "ttype": t.transform_type, "rmode": t.rotation_mode} for t in v.targets]} for v in fc.driver.variables]}
                               for fc in me.shape_keys.animation_data.drivers]
    if o.type == 'ARMATURE':
        d["bones"] = len(o.data.bones)
        d["props"] = {k: o[k] for k in o.keys() if isinstance(o[k], (int, float, str))}
        d["action"] = o.animation_data.action.name if o.animation_data and o.animation_data.action else None
        d["constraints"] = {pb.name: [(c.type, getattr(c, "subtarget", None), c.influence) for c in pb.constraints] for pb in o.pose.bones if pb.constraints}
        d["bone_names"] = [b.name for b in o.data.bones]
    R["objects"].append(d)

for m in bpy.data.materials:
    if not m.use_nodes:
        continue
    nt = m.node_tree
    md = {"nodes": len(nt.nodes), "blend": getattr(m, "surface_render_method", None), "principled": []}
    for n in nt.nodes:
        if n.bl_idname == 'ShaderNodeBsdfPrincipled':
            md["principled"].append({k: sock_src(n.inputs[k]) for k in ["Base Color", "Metallic", "Roughness", "IOR", "Alpha", "Normal", "Coat Weight", "Coat Roughness", "Transmission Weight", "Thin Film Thickness", "Subsurface Weight", "Emission Strength", "Specular IOR Level"] if k in n.inputs})
        if n.bl_idname == 'ShaderNodeOutputMaterial':
            md.setdefault("outputs", []).append({"name": n.name, "target": n.target, "active": n.is_active_output, "surface": sock_src(n.inputs["Surface"])})
    md["groups"] = sorted({n.node_tree.name for n in nt.nodes if n.bl_idname == 'ShaderNodeGroup' and n.node_tree})
    md["images"] = sorted({n.image.name for n in nt.nodes if n.bl_idname == 'ShaderNodeTexImage' and n.image})
    md["uvmaps"] = sorted({n.uv_map for n in nt.nodes if n.bl_idname == 'ShaderNodeUVMap'})
    md["attrs"] = sorted({n.attribute_name for n in nt.nodes if n.bl_idname == 'ShaderNodeAttribute'})
    if nt.animation_data:
        md["drivers"] = [(fc.data_path, fc.driver.expression) for fc in nt.animation_data.drivers]
    R["materials"][m.name] = md

for a in bpy.data.actions:
    R["actions"].append({"name": a.name, "range": list(a.frame_range), "users": a.users, "fcurves": len(a.fcurves) if hasattr(a, "fcurves") else None})
for im in bpy.data.images:
    R["images"].append({"name": im.name, "size": list(im.size), "packed": bool(im.packed_file), "path": im.filepath, "cs": im.colorspace_settings.name})
sc = bpy.context.scene
R["scene"] = {"engine": sc.render.engine, "frames": [sc.frame_start, sc.frame_end], "fps": sc.render.fps}
json.dump(R, open(out, "w"), indent=1, default=str)
print("INSPECT_PU_OK", out)
