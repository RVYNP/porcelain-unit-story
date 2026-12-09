"""Read-only inspection for the hi-fi web jelly (VAT + UV bakes). Never saves.
blender --background STUDIO_LOCKED.blend --factory-startup --python inspect_hifi.py -- OUT.json

Dumps: the geometry-node groups on the J_* meshes (nodes, links, viewport/render switches), every image texture the
J_* materials read (recursively through groups) with the UV / vector chain feeding it, the evaluated attributes, the
UV ranges + overlap of each UV layer, and the vertex counts at viewport and render subdivision levels.
"""
import bpy, sys, json
import numpy as np

a = sys.argv[sys.argv.index("--") + 1:]
OUT = a[0]
scn = bpy.context.scene
R = {"gn": {}, "images": {}, "mat_images": {}, "objects": {}}
objs = [o for o in scn.objects if o.name.startswith("J_") and o.type == 'MESH']


def sock_val(s):
    if not hasattr(s, "default_value"):
        return None
    v = s.default_value
    try:
        return [round(x, 5) for x in v]
    except TypeError:
        return round(v, 6) if isinstance(v, float) else (v.name if hasattr(v, "name") else v)


def dump_tree(nt, seen):
    if nt.name in seen:
        return
    d = {"nodes": [], "links": []}
    seen[nt.name] = d
    for n in nt.nodes:
        nd = {"type": n.bl_idname, "name": n.name, "label": n.label}
        for k in ("operation", "data_type", "domain", "mode", "interpolation_type", "attribute_name", "attribute_type",
                  "uv_map", "input_type", "transform_space", "component"):
            if hasattr(n, k):
                try:
                    nd[k] = str(getattr(n, k))
                except Exception:
                    pass
        if n.bl_idname.endswith("Group") and getattr(n, "node_tree", None):
            nd["group"] = n.node_tree.name
            dump_tree(n.node_tree, seen)
        if getattr(n, "image", None):
            nd["image"] = n.image.name
        ins = {}
        for s in n.inputs:
            if not s.is_linked and s.enabled:
                v = sock_val(s)
                if v is not None:
                    ins[s.identifier + ":" + s.name] = v
        nd["in"] = ins
        d["nodes"].append(nd)
    for l in nt.links:
        d["links"].append([l.from_node.name, l.from_socket.identifier, l.to_node.name, l.to_socket.identifier])


for o in objs:
    for m in o.modifiers:
        if m.type == 'NODES' and m.node_group:
            dump_tree(m.node_group, R["gn"])
            ins = {}
            for it in m.node_group.interface.items_tree:
                if getattr(it, "in_out", None) != 'INPUT':
                    continue
                try:
                    v = m[it.identifier]
                except Exception:
                    try:
                        v = getattr(m.properties if hasattr(m, "properties") else m, it.identifier)
                    except Exception as e:
                        v = f"? {type(e).__name__}"
                try:
                    v = list(v)
                except TypeError:
                    v = getattr(v, "name", v)
                ins[it.name] = v
            R.setdefault("gn_inputs", {})[o.name + "/" + m.name] = ins

mats = {}
for o in objs:
    for s in o.material_slots:
        if s.material:
            mats[s.material.name] = s.material
trees = {}
for mn, m in mats.items():
    dump_tree(m.node_tree, trees)
R["mat_trees"] = {k: v for k, v in trees.items()}
for im in bpy.data.images:
    R["images"][im.name] = {"filepath": im.filepath, "abspath": bpy.path.abspath(im.filepath), "source": im.source,
                            "size": list(im.size), "colorspace": im.colorspace_settings.name, "packed": bool(im.packed_file)}
# image-user settings
for mn, m in mats.items():
    def walk(nt, path):
        for n in nt.nodes:
            if n.bl_idname == 'ShaderNodeTexImage' and n.image:
                iu = n.image_user
                R["mat_images"].setdefault(mn, []).append({"tree": path, "node": n.name, "image": n.image.name, "ext": n.extension,
                                                          "interp": n.interpolation, "frame_start": iu.frame_start,
                                                          "frame_duration": iu.frame_duration, "frame_offset": iu.frame_offset,
                                                          "cyclic": iu.use_cyclic})
            if n.bl_idname == 'ShaderNodeGroup' and n.node_tree:
                walk(n.node_tree, path + "/" + n.node_tree.name)
    walk(m.node_tree, mn)

# evaluated meshes at viewport levels and at render levels
dg = bpy.context.evaluated_depsgraph_get()


def ev_info(o):
    ev = o.evaluated_get(dg)
    me = ev.to_mesh()
    info = {"verts": len(me.vertices), "polys": len(me.polygons), "tris": sum(len(p.vertices) - 2 for p in me.polygons),
            "loops": len(me.loops),
            "attrs": [(x.name, x.domain, x.data_type) for x in me.attributes],
            "uv": [u.name for u in me.uv_layers], "poly_sizes": np.bincount([len(p.vertices) for p in me.polygons]).tolist()}
    uvs = {}
    for u in me.uv_layers:
        c = np.empty(len(me.loops) * 2, np.float32)
        u.data.foreach_get("uv", c)
        c = c.reshape(-1, 2)
        # overlap: rasterise every triangle's centre-sampled coverage on a 512 grid (approx by triangle bbox centroid samples)
        me.calc_loop_triangles()
        lt = np.empty(len(me.loop_triangles) * 3, np.int32)
        me.loop_triangles.foreach_get("loops", lt)
        tri = c[lt.reshape(-1, 3)]
        area = 0.5 * np.abs((tri[:, 1, 0] - tri[:, 0, 0]) * (tri[:, 2, 1] - tri[:, 0, 1]) - (tri[:, 2, 0] - tri[:, 0, 0]) * (tri[:, 1, 1] - tri[:, 0, 1]))
        G = 512
        rng = np.random.default_rng(1)
        cnt = np.zeros((G, G), np.int32)
        # 4 random barycentric samples per triangle, weighted coverage approximation
        for _ in range(4):
            r1, r2 = rng.random(len(tri)), rng.random(len(tri))
            s = np.sqrt(r1)
            p = (1 - s)[:, None] * tri[:, 0] + (s * (1 - r2))[:, None] * tri[:, 1] + (s * r2)[:, None] * tri[:, 2]
            ij = np.clip((p * G).astype(int), 0, G - 1)
            np.add.at(cnt, (ij[:, 1], ij[:, 0]), 1)
        zero_area = int((area < 1e-12).sum())
        uvs[u.name] = {"min": c.min(0).tolist(), "max": c.max(0).tolist(), "area_sum": float(area.sum()),
                       "zero_area_tris": zero_area, "cells_hit": int((cnt > 0).sum())}
    info["uv_stats"] = uvs
    ev.to_mesh_clear()
    return info


scn.frame_set(1)
for o in objs:
    R["objects"][o.name] = {"viewport": ev_info(o), "hide_render": o.hide_render,
                            "mods": [(m.name, m.type, getattr(m, "levels", None), getattr(m, "render_levels", None),
                                      m.show_viewport, m.show_render) for m in o.modifiers]}
# render levels
for o in objs:
    for m in o.modifiers:
        if m.type == 'SUBSURF':
            m.levels = m.render_levels
dg = bpy.context.evaluated_depsgraph_get()
dg.update()
for o in objs:
    R["objects"][o.name]["render"] = {k: v for k, v in ev_info(o).items() if k in ("verts", "tris", "polys", "uv_stats", "attrs")}
# solidify settings
for o in objs:
    for m in o.modifiers:
        if m.type == 'SOLIDIFY':
            R["objects"][o.name]["solidify"] = {k: sock_val(type("x", (), {"default_value": getattr(m, k)})) if not isinstance(getattr(m, k), str) else getattr(m, k)
                                                for k in ("thickness", "offset", "use_even_offset", "use_rim", "use_rim_only",
                                                          "use_flip_normals", "nonmanifold_thickness_mode", "solidify_mode", "use_quality_normals")}
        if m.type == 'SURFACE_DEFORM':
            R["objects"][o.name]["surface_deform"] = {"target": m.target.name if m.target else None, "falloff": m.falloff, "strength": m.strength}
cams = {}
for c in scn.objects:
    if c.type == 'CAMERA':
        cams[c.name] = {"mw": [list(r) for r in c.matrix_world], "lens": c.data.lens, "sensor_width": c.data.sensor_width,
                        "sensor_fit": c.data.sensor_fit, "shift": [c.data.shift_x, c.data.shift_y], "clip": [c.data.clip_start, c.data.clip_end],
                        "res": [c.get("res_x"), c.get("res_y")], "dof": c.data.dof.use_dof}
R["cameras"] = cams
R["scene"] = {"camera": scn.camera.name if scn.camera else None, "res": [scn.render.resolution_x, scn.render.resolution_y, scn.render.resolution_percentage],
              "markers": [(m.name, m.frame, m.camera.name if m.camera else None) for m in scn.timeline_markers],
              "view": scn.view_settings.view_transform, "look": scn.view_settings.look, "exposure": scn.view_settings.exposure,
              "engine": scn.render.engine, "samples": getattr(scn.cycles, "samples", None)}
R["pivot_mw"] = [list(r) for r in bpy.data.objects["J_StagePivot"].matrix_world]
json.dump(R, open(OUT, "w"), indent=1, default=str)
print("INSPECT_HIFI_OK", OUT)
