"""The light the locked set throws at the jelly, for the web lab: an equirect panorama of STUDIO_LOCKED from the bell
centre with the jelly hidden (set + lit haze, the lamps themselves not seen by the camera: the lab lights the jelly with
them directly). Opens the compare copy render/cmp_P2_B_4x5.blend (never the source); saves render/pano_jelly.blend
(2048 x 1024 half-float EXR, no view transform). The camera faces +X (Cycles: then the image uses Blender's
environment-texture layout, the same layout three.js's equirect mapping uses after Z-up -> Y-up).

blender --background render/cmp_P2_B_4x5.blend --factory-startup --python prep_pano.py -- RENDER_DIR
Then render frame 1 of RENDER_DIR/pano_jelly.blend with Blender (Cycles) into <dir>. Prints PREP_PANO_OK.
"""
import bpy, sys, os, json, math
from mathutils import Vector

out = sys.argv[sys.argv.index("--") + 1]
scn = bpy.context.scene
scn.frame_set(1)
dg = bpy.context.evaluated_depsgraph_get()
bell = bpy.data.objects["J_Bell"].evaluated_get(dg)
pts = [bell.matrix_world @ v.co for v in bell.data.vertices]
c = sum(pts, Vector()) / len(pts)
for o in scn.objects:
    if o.name.startswith("J_") and o.type == 'MESH':
        o.hide_render = True
    if o.type == 'LIGHT':
        o.visible_camera = False
cd = bpy.data.cameras.new("PANO_JELLY")
cd.type = 'PANO'
cd.panorama_type = 'EQUIRECTANGULAR'
cam = bpy.data.objects.new("PANO_JELLY", cd)
scn.collection.objects.link(cam)
cam.location = c
cam.rotation_euler = (math.pi / 2, 0, -math.pi / 2)  # looking down +X, Z up
scn.camera = cam
scn.timeline_markers.clear()
scn.render.resolution_x, scn.render.resolution_y, scn.render.resolution_percentage = 2048, 1024, 100
scn.render.use_compositing = False
s = scn.render.image_settings
s.media_type = 'IMAGE'
s.file_format = 'OPEN_EXR'
s.color_depth = '16'
s.exr_codec = 'ZIP'
s.color_mode = 'RGB'
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, "pano_jelly.blend"), copy=True, relative_remap=False)
json.dump({"bell_centre_world": list(c), "camera_rotation": [math.pi / 2, 0, -math.pi / 2]}, open(os.path.join(out, "prep_pano.json"), "w"), indent=1)
print("PREP_PANO_OK", list(c))
