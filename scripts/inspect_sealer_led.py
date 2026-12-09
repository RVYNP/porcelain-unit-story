"""Read-only: the SEALER's LED face (glyph image, LED dot meshes, their UVs and led_on). Never saves the .blend.
blender --background dressing_sealer_final_v5_thighs.blend --factory-startup --python inspect_sealer_led.py -- OUTDIR
"""
import bpy, sys, os, json
import numpy as np

out = sys.argv[sys.argv.index("--") + 1]
os.makedirs(out, exist_ok=True)
R = {}
im = bpy.data.images["T_LED_Glyph.png"]
w, h = im.size
px = np.array(im.pixels[:], np.float32).reshape(h, w, 4)
np.save(os.path.join(out, "glyph_pixels.npy"), px)
R["glyph"] = {"size": [w, h], "colorspace": im.colorspace_settings.name, "rows_lit": [[int(x) for x in np.nonzero(px[y, :, 0] > 0.5)[0]] for y in range(h)]}
cp = im.copy()  # write the packed PNG out untouched (copy so the source datablock is not modified)
cp.filepath_raw = os.path.join(out, "T_LED_Glyph_gtlt.png")
cp.file_format = 'PNG'
cp.save()
for n in ("SM_HELMET_LED.L", "SM_HELMET_LED.R", "SM_EARPUCK_Sensor.L"):
    o = bpy.data.objects[n]
    me = o.data
    d = {"verts": len(me.vertices), "polys": len(me.polygons), "uv_active_render": next((u.name for u in me.uv_layers if u.active_render), None)}
    for uv in me.uv_layers:
        a = np.empty(len(me.loops) * 2, np.float32)
        uv.data.foreach_get("uv", a)
        a = a.reshape(-1, 2)
        d[uv.name] = {"min": a.min(0).tolist(), "max": a.max(0).tolist(), "unique_u": len(np.unique(a[:, 0].round(4))), "unique_v": len(np.unique(a[:, 1].round(4)))}
    if "led_on" in me.attributes:
        at = me.attributes["led_on"]
        v = np.empty(len(at.data), np.float32)
        at.data.foreach_get("value", v)
        d["led_on"] = {"domain": at.domain, "type": at.data_type, "min": float(v.min()), "max": float(v.max()), "on": int((v > 0.5).sum()), "n": len(v)}
    d["mat_per_poly"] = np.bincount([p.material_index for p in me.polygons]).tolist()
    R[n] = d
json.dump(R, open(os.path.join(out, "led.json"), "w"), indent=1)
print("LED_OK", json.dumps(R)[:3000])
