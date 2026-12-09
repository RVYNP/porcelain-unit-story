"""Export the lookdev cyclorama ('cyc', material 'ground') of a lacquer lookdev .blend as a small GLB for the compare
shot. Never saves over the source.
blender --background lacquer_hero.blend --factory-startup --python export_lookdev_set.py -- OUT.glb"""
import bpy, sys

out = sys.argv[sys.argv.index("--") + 1]
keep = bpy.data.objects["cyc"]
for o in list(bpy.data.objects):
    if o != keep:
        bpy.data.objects.remove(o, do_unlink=True)
for s in list(bpy.data.scenes):
    if s != bpy.context.scene:
        bpy.data.scenes.remove(s)
bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_texcoords=False, export_materials='EXPORT',
                          export_yup=True, export_cameras=False, export_lights=False, export_animations=False)
print("LOOKDEV_SET_OK", out)
