"""Prepare the Blender side of the hi-fi jelly compare. Opens STUDIO_LOCKED.blend read-only (the source is never saved).
blender --background STUDIO_LOCKED.blend --factory-startup --python prep_compare.py -- OUTDIR

For each studio camera (P2_B_4x5 1080x1350, P2_B_16x9 1920x1080) writes, as copies with absolute paths:
  OUTDIR/cmp_<cam>.blend     the locked scene, timeline markers cleared, that camera active, its resolution, PNG out
  OUTDIR/plate_<cam>.blend   the same with every J_* mesh hidden (the set behind the jelly, for the web compare background)
and renders here (Workbench, flat white on black, the J_* meshes only):
  OUTDIR/mask_<cam>_f001.png, mask_<cam>_f064.png   the jelly silhouette
Then render the Cycles beauty frames in Blender (see JELLY_HIFI.md). Prints PREP_COMPARE_OK.
"""
import bpy, sys, os, json

out = sys.argv[sys.argv.index("--") + 1]
os.makedirs(out, exist_ok=True)
scn = bpy.context.scene
bpy.ops.file.make_paths_absolute()
CAMS = {"P2_B_4x5": (1080, 1350), "P2_B_16x9": (1920, 1080)}
J = [o for o in scn.objects if o.name.startswith("J_") and o.type == 'MESH']
R = {"cams": {}}
scn.timeline_markers.clear()
scn.render.image_settings.file_format = 'PNG'
scn.render.image_settings.color_mode = 'RGB'
scn.render.image_settings.color_depth = '8'
scn.render.resolution_percentage = 100
for cam, (w, h) in CAMS.items():
    c = bpy.data.objects[cam]
    scn.camera = c
    scn.render.resolution_x, scn.render.resolution_y = w, h
    for o in J:
        o.hide_render = o.name == "J_ManubriumBind"
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, f"cmp_{cam}.blend"), copy=True, relative_remap=False)
    for o in J:
        o.hide_render = True
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, f"plate_{cam}.blend"), copy=True, relative_remap=False)
    for o in J:
        o.hide_render = o.name == "J_ManubriumBind"
    R["cams"][cam] = {"res": [w, h], "lens": c.data.lens, "shift": [c.data.shift_x, c.data.shift_y], "mw": [list(r) for r in c.matrix_world]}

# silhouettes: Workbench, only the jelly, flat white, no AA bias (8 samples)
keep = set(J)
for o in scn.objects:
    if o not in keep:
        o.hide_render = True
scn.render.engine = 'BLENDER_WORKBENCH'
sh = scn.display.shading
sh.light = 'FLAT'
sh.color_type = 'SINGLE'
sh.single_color = (1, 1, 1)
sh.show_object_outline = False
sh.show_cavity = False
sh.show_shadows = False
sh.show_specular_highlight = False
sh.show_xray = False
scn.display.render_aa = '8'
scn.render.film_transparent = False
scn.world.color = (0, 0, 0)
scn.view_settings.view_transform = 'Standard'
scn.view_settings.look = 'None'
scn.render.use_compositing = False
for cam, (w, h) in CAMS.items():
    scn.camera = bpy.data.objects[cam]
    scn.render.resolution_x, scn.render.resolution_y = w, h
    for f in (1, 64):
        scn.frame_set(f)
        scn.render.filepath = os.path.join(out, f"mask_{cam}_f{f:03d}.png")
        bpy.ops.render.render(write_still=True)
json.dump(R, open(os.path.join(out, "prep_compare.json"), "w"), indent=1)
print("PREP_COMPARE_OK", out)
