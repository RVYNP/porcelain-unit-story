"""Dump the jelly materials' group-node input values (+ the Sanctus iridescent group's internals). Read-only.
blender --background STUDIO_LOCKED.blend --factory-startup --python dump_params.py -- OUT.json
"""
import bpy, sys, json

out = sys.argv[sys.argv.index("--") + 1]
R = {}


def val(s):
    if not hasattr(s, "default_value"):
        return None
    v = s.default_value
    try:
        return [float(x) for x in v]
    except TypeError:
        return float(v) if isinstance(v, (int, float, bool)) else str(v)


for o in bpy.context.scene.objects:
    if not o.name.startswith("J_") or o.type != 'MESH':
        continue
    for s in o.material_slots:
        m = s.material
        if not m or m.name in R:
            continue
        d = {}
        for n in m.node_tree.nodes:
            if n.bl_idname == 'ShaderNodeGroup' and n.node_tree:
                d[n.name] = {"group": n.node_tree.name, "inputs": {i.name: (val(i) if not i.is_linked else "linked") for i in n.inputs}}
        R[m.name] = d
ng = bpy.data.node_groups.get("JV3_SanctusIridescent")
if ng:
    g = {"defaults": {i.name: getattr(i, "default_value", None) if not hasattr(getattr(i, "default_value", None), "__len__") else list(i.default_value)
                      for i in ng.interface.items_tree if getattr(i, "in_out", "") == 'INPUT'}, "nodes": {}}
    for n in ng.nodes:
        e = {"type": n.bl_idname, "in": {i.name: val(i) for i in n.inputs if not i.is_linked}}
        for k in ("noise_dimensions", "noise_type", "normalize", "operation", "interpolation_type", "data_type", "clamp"):
            if hasattr(n, k):
                e[k] = str(getattr(n, k))
        g["nodes"][n.name] = e
    R["_sanctus"] = g
json.dump(R, open(out, "w"), indent=1, default=str)
print("DUMP_PARAMS_OK")
