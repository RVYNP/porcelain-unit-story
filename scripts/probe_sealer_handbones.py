"""SEALER hand bones from the source rig (read-only; nothing saved): every deforming hand-chain bone of both arms
(DEF-hand / DEF-forearm / DEF-palm.* / DEF-f_* / DEF-thumb.*), rest head / tail / matrix and the pose matrices at the
12 Hz export samples of both clips (keyed as export_sealer_anim.py keys them) -> blend/sealer_fingers/handbones.npz.
blender --background dressing_sealer_final_v5_thighs.blend --factory-startup --python probe_sealer_handbones.py -- --root <repo root>
Prints SEALER_HANDBONES_OK.
"""
import bpy, sys, os, re, math
import numpy as np

argv = sys.argv[sys.argv.index("--") + 1:]
ROOT = argv[argv.index("--root") + 1]
OUT = os.path.join(ROOT, "blend", "sealer_fingers")
txt = open(os.path.join(ROOT, "scripts", "export_sealer_anim.py"), encoding="utf-8").read()
head = txt[:txt.index("# ------------------------------------------------------------------------------------------ bake samples")]
ns = {"__name__": "export_head"}
exec(compile(head, "export_sealer_anim.py(head)", "exec"), ns)
rig, root_inv, scn, log = ns["rig"], ns["root_inv"], ns["scn"], ns["log"]
F0 = {"pose_cycle": ns["CYC_F0"], "float_idle": ns["IDLE_F0"]}
FPS_S = ns["FPS_S"]
pat = re.compile(r"^DEF-(hand|forearm|palm\.\d+|f_[a-z]+\.\d+|thumb\.\d+)\.[LR]$")
bones = sorted(b.name for b in rig.data.bones if b.use_deform and pat.match(b.name))
rm = root_inv @ rig.matrix_world
D = {"bones": np.array(bones),
     "rest": np.array([np.array(rm @ rig.data.bones[b].matrix_local) for b in bones]),
     "head": np.array([list(rm @ rig.data.bones[b].head_local) for b in bones]),
     "tail": np.array([list(rm @ rig.data.bones[b].tail_local) for b in bones]),
     "parent": np.array([rig.data.bones[b].parent.name if rig.data.bones[b].parent else "" for b in bones])}
smp = [("pose_cycle", i / FPS_S) for i in range(int(ns["CYC_LEN"] * FPS_S) + 1)] + [("float_idle", i / FPS_S) for i in range(int(ns["IDLE_LEN"] * FPS_S) + 1)]
BP = np.zeros((len(smp), len(bones), 4, 4))
for i, (c, t) in enumerate(smp):
    f = F0[c] + t * 24
    scn.frame_set(int(math.floor(f)), subframe=f - math.floor(f))
    M = root_inv @ rig.matrix_world
    for j, b in enumerate(bones):
        BP[i, j] = np.array(M @ rig.pose.bones[b].matrix)
D["pose"] = BP
D["smp_clip"] = np.array([c for c, _ in smp])
D["smp_t"] = np.array([t for _, t in smp], np.float32)
np.savez_compressed(os.path.join(OUT, "handbones.npz"), **D)
print("SEALER_HANDBONES_OK", len(bones), bones)
