"""Read-only: camera, character transform, lights, world and colour management of a lookdev .blend. Never saves.
blender --background lacquer_hero.blend --factory-startup --python inspect_lookdev.py -- OUT.json"""
import bpy, sys, json

out = sys.argv[sys.argv.index("--") + 1]
s = bpy.context.scene
cam = s.camera
R = {"frame": s.frame_current, "res": [s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage],
     "view": [s.view_settings.view_transform, s.view_settings.look, s.view_settings.exposure, s.view_settings.gamma],
     "engine": s.render.engine, "film_transparent": s.render.film_transparent,
     "camera": {"name": cam.name, "matrix": [list(r) for r in cam.matrix_world], "lens": cam.data.lens, "sensor": [cam.data.sensor_width, cam.data.sensor_height, cam.data.sensor_fit],
                "type": cam.data.type, "dof": cam.data.dof.use_dof, "fstop": cam.data.dof.aperture_fstop, "focus": cam.data.dof.focus_distance,
                "shift": [cam.data.shift_x, cam.data.shift_y]},
     "objects": [], "lights": [], "world": None}
for o in s.objects:
    if o.type == 'ARMATURE':
        R["armature"] = {"name": o.name, "matrix": [list(r) for r in o.matrix_world], "action": o.animation_data.action.name if o.animation_data and o.animation_data.action else None,
                         "props": {k: o[k] for k in o.keys() if isinstance(o[k], (int, float))}}
    if o.type == 'LIGHT':
        L = o.data
        R["lights"].append({"name": o.name, "type": L.type, "energy": L.energy, "color": list(L.color), "matrix": [list(r) for r in o.matrix_world],
                            "size": getattr(L, "size", None), "size_y": getattr(L, "size_y", None), "shape": getattr(L, "shape", None),
                            "spread": getattr(L, "spread", None), "spot": getattr(L, "spot_size", None), "angle": getattr(L, "angle", None), "radius": getattr(L, "shadow_soft_size", None),
                            "visible_camera": o.visible_camera})
    if o.type == 'MESH' and o.parent is None:
        R["objects"].append({"name": o.name, "dims": list(o.dimensions), "loc": list(o.location), "mats": [m.material.name if m.material else None for m in o.material_slots], "visible_camera": o.visible_camera, "hide_render": o.hide_render})
w = s.world
if w and w.node_tree:
    R["world"] = [(n.bl_idname, n.name, n.image.name if getattr(n, "image", None) else None,
                   {i.name: (list(i.default_value) if hasattr(i.default_value, "__len__") else i.default_value) for i in n.inputs if hasattr(i, "default_value") and not i.is_linked})
                  for n in w.node_tree.nodes]
    R["world_links"] = [f"{l.from_node.name}.{l.from_socket.name}->{l.to_node.name}.{l.to_socket.name}" for l in w.node_tree.links]
for m in bpy.data.materials:
    if m.users and m.name in [x for o in R["objects"] for x in o["mats"]]:
        p = [n for n in m.node_tree.nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled']
        if p:
            R.setdefault("floor_mats", {})[m.name] = {k: (list(p[0].inputs[k].default_value) if hasattr(p[0].inputs[k].default_value, "__len__") else p[0].inputs[k].default_value) for k in ("Base Color", "Roughness", "Metallic", "Coat Weight") if not p[0].inputs[k].is_linked}
json.dump(R, open(out, "w"), indent=1, default=str)
print("LOOKDEV_OK", out)
