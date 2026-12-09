"""Read-only inspection of the locked jelly (J_* objects) for the three.js export. Never saves.
blender --background STUDIO_LOCKED.blend --factory-startup --python inspect_jelly.py -- OUT.json [OUT_nodes.txt]
"""
import bpy, sys, json

a = sys.argv[sys.argv.index("--") + 1:]
out = a[0]
scn = bpy.context.scene
dg = bpy.context.evaluated_depsgraph_get()
R = {"frames": [scn.frame_start, scn.frame_end], "fps": scn.render.fps, "objects": [], "materials": {}}
J = [o for o in scn.objects if o.name.startswith("J_")]
mats = set()
for o in J:
    d = {"name": o.name, "type": o.type, "parent": o.parent.name if o.parent else None, "hide_render": o.hide_render,
         "visible": o.visible_get(), "loc": list(o.location), "scale": list(o.scale), "mw_t": list(o.matrix_world.translation),
         "mods": []}
    for m in o.modifiers:
        md = {"name": m.name, "type": m.type, "show_render": m.show_render, "show_viewport": m.show_viewport}
        if m.type == 'MESH_CACHE':
            md.update(cache_format=m.cache_format, filepath=m.filepath, abspath=bpy.path.abspath(m.filepath), frame_start=m.frame_start,
                      frame_scale=m.frame_scale, play_mode=m.play_mode, time_mode=m.time_mode, interpolation=m.interpolation,
                      forward=m.forward_axis, up=m.up_axis, flip=list(m.flip_axis), deform_mode=m.deform_mode)
        if m.type == 'SUBSURF':
            md.update(levels=m.levels, render_levels=m.render_levels)
        if m.type == 'NODES':
            md.update(group=m.node_group.name if m.node_group else None)
        d["mods"].append(md)
    if o.type == 'MESH':
        me = o.data
        d.update(verts=len(me.vertices), tris=sum(len(p.vertices) - 2 for p in me.polygons),
                 uv=[u.name for u in me.uv_layers], attrs=[(x.name, x.domain, x.data_type) for x in me.attributes if not x.name.startswith('.')],
                 mats=[s.material.name if s.material else None for s in o.material_slots])
        ev = o.evaluated_get(dg)
        em = ev.to_mesh()
        d["eval_verts"], d["eval_tris"] = len(em.vertices), sum(len(p.vertices) - 2 for p in em.polygons)
        ev.to_mesh_clear()
        mats.update(m for m in d["mats"] if m)
    if o.animation_data and o.animation_data.action:
        d["action"] = o.animation_data.action.name
    if o.type == 'LIGHT':
        d["light"] = {"type": o.data.type, "energy": o.data.energy, "color": list(o.data.color)}
    R["objects"].append(d)
L = []
for mn in sorted(mats):
    m = bpy.data.materials[mn]
    nt = m.node_tree
    R["materials"][mn] = {"nodes": len(nt.nodes), "kinds": sorted({n.bl_idname for n in nt.nodes}),
                          "groups": sorted({n.node_tree.name for n in nt.nodes if n.bl_idname == 'ShaderNodeGroup' and n.node_tree}),
                          "images": sorted({n.image.name for n in nt.nodes if n.bl_idname == 'ShaderNodeTexImage' and n.image}),
                          "attrs": sorted({n.attribute_name for n in nt.nodes if n.bl_idname == 'ShaderNodeAttribute'}),
                          "blend": getattr(m, "surface_render_method", None)}
    L.append(f"## {mn}")
    for n in nt.nodes:
        s = f"[{n.bl_idname}] {n.name!r} {n.label!r}"
        if n.bl_idname == 'ShaderNodeGroup' and n.node_tree: s += f" group={n.node_tree.name}"
        if n.bl_idname == 'ShaderNodeAttribute': s += f" attr={n.attribute_name}"
        if n.bl_idname == 'ShaderNodeValToRGB': s += " ramp=" + str([(round(e.position, 3), tuple(round(c, 3) for c in e.color)) for e in n.color_ramp.elements])
        L.append(s)
        for i in n.inputs:
            if not i.is_linked and hasattr(i, "default_value") and i.enabled:
                v = i.default_value
                try: v = tuple(round(x, 4) for x in v)
                except TypeError: v = round(v, 4) if isinstance(v, float) else v
                L.append(f"    {i.name} = {v}")
    for l in nt.links:
        L.append(f"  LINK {l.from_node.name}.{l.from_socket.name} -> {l.to_node.name}.{l.to_socket.name}")
json.dump(R, open(out, "w"), indent=1, default=str)
if len(a) > 1:
    open(a[1], "w", encoding="utf-8").write("\n".join(L))
print("INSPECT_JELLY_OK", len(J))
