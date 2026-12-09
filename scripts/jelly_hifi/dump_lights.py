"""Dump STUDIO_LOCKED's lights (world matrix, type, power, colour, spot size / blend, area size) + world. Read-only.
blender --background STUDIO_LOCKED.blend --factory-startup --python dump_lights.py -- OUT.json
"""
import bpy, sys, json

out = sys.argv[sys.argv.index("--") + 1]
R = {"lights": {}}
for o in bpy.context.scene.objects:
    if o.type != 'LIGHT' or o.hide_render:
        continue
    L = o.data
    d = {"type": L.type, "energy": L.energy, "color": list(L.color), "mw": [list(r) for r in o.matrix_world],
         "shadow_soft_size": getattr(L, "shadow_soft_size", None), "use_shadow": L.use_shadow}
    if L.type == 'SPOT':
        d.update(spot_size=L.spot_size, spot_blend=L.spot_blend, show_cone=L.show_cone)
    if L.type == 'AREA':
        d.update(shape=L.shape, size=L.size, size_y=L.size_y, spread=getattr(L, "spread", None))
    if L.node_tree:
        d["nodes"] = [n.bl_idname for n in L.node_tree.nodes]
    d["visible_camera"] = o.visible_camera
    R["lights"][o.name] = d
w = bpy.context.scene.world
R["world"] = {"name": w.name, "nodes": [(n.bl_idname, n.name, {i.name: (list(i.default_value) if hasattr(i.default_value, "__len__") else i.default_value) for i in n.inputs if hasattr(i, "default_value") and not i.is_linked}) for n in w.node_tree.nodes]} if w and w.node_tree else None
json.dump(R, open(out, "w"), indent=1, default=str)
print("DUMP_LIGHTS_OK", len(R["lights"]))
