"""Workbench thumbnails of the SEALER's six keyed poses from four sides (pick the pose for the web scene). Never saves.
blender --background dressing_sealer_final_v5_thighs.blend --factory-startup --python sealer_poses.py -- OUTDIR
"""
import bpy, sys, os, math
from mathutils import Vector

out = sys.argv[sys.argv.index("--") + 1]
os.makedirs(out, exist_ok=True)
scn = bpy.context.scene
col = bpy.data.collections["SEALER_candid"]
lights = set(bpy.data.collections["SEALER_lights"].all_objects)
keep = {o for o in col.all_objects if o not in lights}
for o in scn.objects:
    if o not in keep and o.type not in ('CAMERA',):
        o.hide_render = True
scn.timeline_markers.clear()
scn.render.engine = 'BLENDER_WORKBENCH'
scn.display.shading.light = 'STUDIO'
scn.display.shading.color_type = 'MATERIAL'
scn.render.resolution_x, scn.render.resolution_y, scn.render.resolution_percentage = 320, 480, 100
scn.view_settings.view_transform = 'Standard'
cam_d = bpy.data.cameras.new("pose_cam")
cam_d.type = 'ORTHO'
cam_d.ortho_scale = 2.6
cam = bpy.data.objects.new("pose_cam", cam_d)
scn.collection.objects.link(cam)
scn.camera = cam
root = bpy.data.objects["SEALER_root"]
print("SEALER_root", tuple(root.matrix_world.translation), tuple(root.rotation_euler))
for f in range(1, 7):
    scn.frame_set(f)
    c = root.matrix_world.translation.copy()
    for i, ang in enumerate((0, 90, 180, 270)):
        a = math.radians(ang)
        d = Vector((math.sin(a), -math.cos(a), 0))
        cam.location = c + d * 6 + Vector((0, 0, 1.0))
        cam.rotation_euler = (d * -1).to_track_quat('-Z', 'Y').to_euler()
        scn.render.filepath = os.path.join(out, f"pose{f}_v{ang:03d}.png")
        bpy.ops.render.render(write_still=True)
print("SEALER_POSES_OK", out)
