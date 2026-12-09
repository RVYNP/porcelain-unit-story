"""Read-only dump of material node trees (nodes, non-default inputs, links, drivers). Never saves.
blender --background X.blend --factory-startup --python dump_nodes.py -- OUT.txt [material names...]
"""
import bpy, sys

a = sys.argv[sys.argv.index("--") + 1:]
out, names = a[0], a[1:]
L = []


def val(s):
    v = getattr(s, "default_value", None)
    try:
        v = tuple(round(x, 4) for x in v)
    except TypeError:
        if isinstance(v, float):
            v = round(v, 4)
    return v


def dump_tree(nt, ind=""):
    for n in nt.nodes:
        extra = ""
        if n.bl_idname == 'ShaderNodeTexImage' and n.image:
            extra = f" image={n.image.name} interp={n.interpolation} ext={n.extension}"
        if n.bl_idname == 'ShaderNodeGroup' and n.node_tree:
            extra = f" group={n.node_tree.name}"
        if n.bl_idname == 'ShaderNodeAttribute':
            extra = f" attr={n.attribute_name} ({n.attribute_type})"
        if n.bl_idname == 'ShaderNodeUVMap':
            extra = f" uv={n.uv_map}"
        if n.bl_idname == 'ShaderNodeMix':
            extra = f" dt={n.data_type} blend={n.blend_type} clamp={n.clamp_result}"
        if n.bl_idname == 'ShaderNodeMath':
            extra = f" op={n.operation}"
        if n.bl_idname == 'ShaderNodeValToRGB':
            extra = " ramp=" + str([(round(e.position, 3), tuple(round(c, 3) for c in e.color)) for e in n.color_ramp.elements])
        if n.bl_idname in ('ShaderNodeTexNoise', 'ShaderNodeTexVoronoi', 'ShaderNodeTexWave', 'ShaderNodeTexMusgrave'):
            extra = f" dims={getattr(n, 'noise_dimensions', getattr(n, 'voronoi_dimensions', ''))}"
        L.append(f"{ind}[{n.bl_idname}] {n.name!r} label={n.label!r}{extra}")
        for s in n.inputs:
            if not s.is_linked and s.enabled and hasattr(s, "default_value"):
                L.append(f"{ind}    in {s.name} = {val(s)}")
    for l in nt.links:
        L.append(f"{ind}  LINK {l.from_node.name}.{l.from_socket.name}({l.from_socket.identifier}) -> {l.to_node.name}.{l.to_socket.name}({l.to_socket.identifier})")
    if nt.animation_data:
        for fc in nt.animation_data.drivers:
            d = fc.driver
            L.append(f"{ind}  DRIVER {fc.data_path} expr={d.expression!r} type={d.type} vars=" + str([(v.name, v.type, [(t.id.name if t.id else None, t.data_path) for t in v.targets]) for v in d.variables]))


groups = set()
for name in names:
    m = bpy.data.materials.get(name)
    if not m:
        L.append(f"## MISSING {name}")
        continue
    L.append(f"## MATERIAL {name}")
    dump_tree(m.node_tree)
    for n in m.node_tree.nodes:
        if n.bl_idname == 'ShaderNodeGroup' and n.node_tree:
            groups.add(n.node_tree.name)
seen = set()
while groups:
    g = groups.pop()
    if g in seen:
        continue
    seen.add(g)
    nt = bpy.data.node_groups[g]
    L.append(f"## GROUP {g}  inputs=" + str([(i.name, i.socket_type) for i in nt.interface.items_tree if getattr(i, 'in_out', '') == 'INPUT']))
    dump_tree(nt, "  ")
    for n in nt.nodes:
        if n.bl_idname == 'ShaderNodeGroup' and n.node_tree and n.node_tree.name not in seen:
            groups.add(n.node_tree.name)
open(out, "w", encoding="utf-8").write("\n".join(L))
print("DUMP_OK", out, len(L))
