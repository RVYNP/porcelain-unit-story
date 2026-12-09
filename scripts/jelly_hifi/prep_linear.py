"""Linear (scene-referred) compare renders for the hi-fi jelly colour match. Opens the compare copies made by
prep_compare.py (render/cmp_<cam>.blend, never the source) and saves render/lin_<cam>.blend with three view layers,
written as one multilayer half-float EXR per frame (no view transform, no compositing):
  full   the locked scene as rendered for the compare (jelly + set + haze)
  plate  the same without the jelly (the background the web jelly is drawn over, linear)
  haze   the jelly as a holdout: at jelly pixels RGB = the haze's in-scatter between the lens and the jelly's nearest
         surface (S), alpha = 1 - the haze's transmittance over that path (T); everywhere else the plate
The web lab composites L = T * jelly_add + Tm * plate + (1 - Tm) * S per layer, in linear, then applies AgX once.

blender --background render/cmp_P2_B_4x5.blend --factory-startup --python prep_linear.py -- RENDER_DIR
Then render frames 1 and 64 of RENDER_DIR/lin_<cam>.blend with Blender (Cycles) into <dir>
Prints PREP_LINEAR_OK.
"""
import bpy, sys, os, json

out = sys.argv[sys.argv.index("--") + 1]
CAMS = ["P2_B_4x5", "P2_B_16x9"]
R = {}
for cam in CAMS:
    bpy.ops.wm.open_mainfile(filepath=os.path.join(out, f"cmp_{cam}.blend"))
    scn = bpy.context.scene
    vs = scn.view_settings
    info = {"view_transform": vs.view_transform, "look": vs.look, "exposure": vs.exposure, "gamma": vs.gamma,
            "display": scn.display_settings.display_device, "film_transparent": scn.render.film_transparent,
            "filter_size": scn.render.filter_size, "samples": scn.cycles.samples, "engine": scn.render.engine}
    w = scn.world
    vol = None
    if w and w.node_tree:
        for n in w.node_tree.nodes:
            if n.type in ("PRINCIPLED_VOLUME", "VOLUME_SCATTER", "VOLUME_ABSORPTION"):
                vol = {"node": n.type, "inputs": {i.name: (list(i.default_value) if hasattr(i.default_value, "__len__") else i.default_value)
                                                  for i in n.inputs if hasattr(i, "default_value") and not i.is_linked}}
    info["world_volume"] = vol
    vols = [o.name for o in scn.objects if o.type == 'MESH' and o.active_material and o.active_material.node_tree and any(
        n.type in ("PRINCIPLED_VOLUME", "VOLUME_SCATTER", "VOLUME_ABSORPTION") for n in o.active_material.node_tree.nodes) and not o.hide_render]
    info["volume_objects"] = vols
    # the jelly into its own collection (this copy only)
    J = [o for o in scn.objects if o.name.startswith("J_") and o.type == 'MESH']
    jc = bpy.data.collections.new("JELLY_LIN")
    scn.collection.children.link(jc)
    for o in J:
        for c in list(o.users_collection):
            c.objects.unlink(o)
        jc.objects.link(o)
    base = scn.view_layers[0]
    for vl in list(scn.view_layers)[1:]:
        scn.view_layers.remove(vl)
    base.name = "full"
    for name in ("plate", "haze"):
        vl = scn.view_layers.new(name)
        lc = vl.layer_collection.children["JELLY_LIN"]
        if name == "plate":
            lc.exclude = True
        else:
            lc.holdout = True
        vl.use_pass_combined = True
    for vl in scn.view_layers:
        vl.use = True
    scn.render.use_compositing = False
    scn.render.use_sequencer = False
    s = scn.render.image_settings
    s.media_type = 'MULTI_LAYER_IMAGE'  # Blender 5: multilayer EXR
    s.file_format = 'OPEN_EXR_MULTILAYER'
    s.color_depth = '16'
    s.exr_codec = 'ZIP'
    s.color_mode = 'RGBA'
    info["jelly_objects"] = [o.name for o in J]
    R[cam] = info
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, f"lin_{cam}.blend"), copy=True, relative_remap=False)
json.dump(R, open(os.path.join(out, "prep_linear.json"), "w"), indent=1)
print("PREP_LINEAR_OK", json.dumps(R)[:2000])
