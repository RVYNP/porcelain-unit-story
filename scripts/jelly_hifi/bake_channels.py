"""Bake the locked jelly's skin shaders to view-independent UV channel maps for the hi-fi web jelly. Read-only: never saves.
blender --background STUDIO_LOCKED.blend --factory-startup --python bake_channels.py -- OUTDIR [--res-scale 1.0] [--spp 4] [--only bell,arms]

Method (frame 1, render subdivision levels, J_StagePivot unchanged):
1. Each skin mesh (bell, arms, tentacles, manubrium) is copied from its evaluated render-level mesh (same vertex order as
   export_vat_src.py) and gets a non-overlapping bake layout `BakeUV` (bell: UVMap's polar disc, exumbrella left /
   subumbrella right; arms + manubrium: JD_mm (mm unwrap); tentacles: one 16-texel column band per strand,
   arc length down).
2. The shader tree is flattened from the Material Output through Mix/Add shaders and groups to its BSDF leaves.
   Every leaf input that varies over the surface (linked to anything but a constant group input) and every linked mix
   factor is a channel. Channels are baked as Emission (EMIT bake, float), normals as a TANGENT-space NORMAL bake on BakeUV.
3. The animated pattern (mask / flush / fringe RD sequences, or the tentacle atlas) is replaced by constants and the
   bake is repeated per pattern state: S0 (0,0,0), SF (flush 1), SR (fringe 1), SI (mask 1), SH (mask .5, flush .5,
   fringe .5; linearity check). The web shader rebuilds the pattern live and blends the states.
Writes OUTDIR/<part>_<state>_<channel>.npy (H, W, 3) float16, OUTDIR/<part>_bakeuv.npz (per loop BakeUV + topology),
OUTDIR/bake_channels.json (trees, constants, ramps, timings). Prints BAKE_CHANNELS_OK.
"""
import bpy, sys, os, json, time, math, re
import numpy as np

a = sys.argv[sys.argv.index("--") + 1:]
OUT = a[0]
SPP = int(a[a.index("--spp") + 1]) if "--spp" in a else 4
RS = float(a[a.index("--res-scale") + 1]) if "--res-scale" in a else 1.0
ONLY = a[a.index("--only") + 1].split(",") if "--only" in a else None
os.makedirs(OUT, exist_ok=True)
T0 = time.time()
scn = bpy.context.scene
scn.frame_set(1)
R = {"parts": {}, "states": {}, "spp": SPP}


def log(*x):
    print(f"[bake {time.time() - T0:7.1f}s]", *x, flush=True)


STATES = {"S0": (0, 0, 0), "SF": (0, 1, 0), "SR": (0, 0, 1), "SI": (1, 0, 0), "SH": (.5, .5, .5)}
R["states"] = STATES
PARTS = {  # name: (object, bake resolution (w, h))
    "bell": ("J_Bell", (2048, 1024)),
    "arms": ("J_Arms", (384, 4096)),
    "tent": ("J_Tentacles", (384, 4096)),
    "manu": ("J_Manubrium", (512, 512)),
}
if ONLY:
    PARTS = {k: v for k, v in PARTS.items() if k in ONLY}

for o in scn.objects:
    if o.name.startswith("J_"):
        for m in o.modifiers:
            if m.type == 'SUBSURF':
                m.levels = m.render_levels
dg = bpy.context.evaluated_depsgraph_get()

# ------------------------------------------------------------------ 1. copies + BakeUV
copies = {}
for part, (oname, res) in PARTS.items():
    o = bpy.data.objects[oname]
    ev = o.evaluated_get(dg)
    me = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
    me.name = "BK_" + part
    c = bpy.data.objects.new("BK_" + part, me)
    c.matrix_world = o.matrix_world.copy()
    scn.collection.objects.link(c)
    mi0 = np.empty(len(me.polygons), np.int32)
    me.polygons.foreach_get("material_index", mi0)        # materials.clear() resets the indices: keep them
    me.materials.clear()
    for s in o.material_slots:
        me.materials.append(s.material)
    me.polygons.foreach_set("material_index", mi0)
    R.setdefault("mat_counts", {})[part] = np.bincount(mi0).tolist()
    copies[part] = c
    nl = len(me.loops)
    lv = np.empty(nl, np.int32); me.loops.foreach_get("vertex_index", lv)
    mi = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get("material_index", mi)
    ls = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get("loop_start", ls)
    lt = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get("loop_total", lt)
    loop_poly = np.repeat(np.arange(len(me.polygons)), lt)
    def uvl(name):
        cc = np.empty(nl * 2, np.float32); me.uv_layers[name].data.foreach_get("uv", cc); return cc.reshape(-1, 2)
    def pattr(name, w=1):
        at = me.attributes[name]
        buf = np.empty(len(me.vertices) * w, np.float32)
        at.data.foreach_get("value" if w == 1 else "vector", buf)
        return buf.reshape(-1, w) if w > 1 else buf
    W, H = res
    if part == "bell":
        uv = uvl("UVMap")
        u = np.clip((uv[:, 0] - 0.21875) / 0.5625, 0, 1)
        back = mi[loop_poly] == 1
        bu = np.stack([np.where(back, 0.5 + u * 0.5, u * 0.5), uv[:, 1]], 1)
        # 4 px gutter in each half so the two discs never bleed into each other
        g = 4.0 / W
        bu[:, 0] = np.where(back, 0.5 + g + (bu[:, 0] - 0.5) * (1 - 4 * g), g + bu[:, 0] * (1 - 4 * g))
    elif part in ("arms", "manu"):
        uv = uvl("JD_mm")
        lo, hi = uv.min(0), uv.max(0)
        span = hi - lo
        R.setdefault("jdmm", {})[part] = {"lo": lo.tolist(), "hi": hi.tolist()}
        mg = np.array([4.0 / W, 4.0 / H])
        bu = mg + (uv - lo) / span * (1 - 2 * mg)
    elif part == "tent":
        sid = pattr("sid"); arcm = pattr("arcm"); ring = pattr("ring")
        j = np.round(sid * 24).astype(np.int32)
        r = ring[lv].copy()
        # faces that wrap around the profile (ring 7/8 -> 0): their ring-0 corners become 1.0
        for p0, n in zip(ls, lt):
            rr = r[p0:p0 + n]
            if rr.max() - rr.min() > 0.5:
                rr[rr < 0.5] += 1.0
                r[p0:p0 + n] = rr
        cols = 16
        bu = np.stack([(j[lv] * cols + 1.0 + r * (cols - 2)) / (24 * cols), 4.0 / H + arcm[lv] / 1.5 * (1 - 8.0 / H)], 1)
        R.setdefault("tent_layout", {"cols": cols, "strands": 24, "arc_max": 1.5, "rows": H})
    bl = me.uv_layers.new(name="BakeUV")
    bl.data.foreach_set("uv", bu.astype(np.float32).ravel())
    me.uv_layers.active = bl
    me.calc_loop_triangles()
    nt = len(me.loop_triangles)
    tri = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get("vertices", tri)
    tl = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get("loops", tl)
    names = [x.name for x in me.uv_layers]
    ren = next((n for n in ("UVMap", "JD_mm") if n in names), "BakeUV")
    for uvx in me.uv_layers:
        uvx.active_render = uvx.name == ren
    tm = np.empty(nt, np.int32); me.loop_triangles.foreach_get("material_index", tm)
    np.savez_compressed(os.path.join(OUT, f"{part}_bakeuv.npz"), bakeuv=bu.astype(np.float32), loop_vert=lv, tris=tri.reshape(-1, 3),
                        tri_loops=tl.reshape(-1, 3), mat=tm.astype(np.int16))
    R["parts"][part] = {"object": oname, "res": [W, H], "verts": len(me.vertices), "loops": nl, "tris": nt,
                        "mats": [m.name for m in me.materials]}
    log(part, len(me.vertices), "verts", nt, "tris")

# everything else out of the scene (the bakes only need the copies; nothing is saved)
keep = set(copies.values())
for o in list(scn.objects):
    if o not in keep:
        bpy.data.objects.remove(o, do_unlink=True)

# ------------------------------------------------------------------ 2. shader trees
def node_dict(n):
    d = {"type": n.bl_idname, "name": n.name}
    if n.bl_idname == 'ShaderNodeValToRGB':
        d["ramp"] = {"interp": n.color_ramp.interpolation, "mode": n.color_ramp.color_mode,
                     "hue": n.color_ramp.hue_interpolation,
                     "stops": [[e.position, list(e.color)] for e in n.color_ramp.elements]}
    return d


def sock_const(s):
    if not hasattr(s, "default_value"):
        return None
    v = s.default_value
    try:
        return [float(x) for x in v]
    except TypeError:
        return float(v) if isinstance(v, (int, float)) else None


def resolve(sock, stack):
    """Follow a linked input socket upstream through reroutes and group inputs; returns ('const', value) or
    ('link', from_socket, stack)."""
    if not sock.is_linked:
        return ("const", sock_const(sock))
    l = sock.links[0]
    fn, fs = l.from_node, l.from_socket
    while fn.bl_idname == 'NodeReroute':
        if not fn.inputs[0].is_linked:
            return ("const", None)
        l = fn.inputs[0].links[0]; fn, fs = l.from_node, l.from_socket
    if fn.bl_idname == 'NodeGroupInput' and stack:
        gnode = stack[-1]
        gi = next(i for i in gnode.inputs if i.identifier == fs.identifier)
        return resolve(gi, stack[:-1])
    return ("link", fs, stack)


def walk_shader(sock, stack, path):
    """Return the shader tree below a shader input socket."""
    if not sock.is_linked:
        return None
    l = sock.links[0]
    n, fs = l.from_node, l.from_socket
    while n.bl_idname == 'NodeReroute':
        l = n.inputs[0].links[0]; n, fs = l.from_node, l.from_socket
    if n.bl_idname == 'ShaderNodeGroup':
        gout = next(x for x in n.node_tree.nodes if x.bl_idname == 'NodeGroupOutput' and x.is_active_output)
        gs = next(i for i in gout.inputs if i.identifier == fs.identifier)
        return walk_shader(gs, stack + [n], path + [n.name])
    if n.bl_idname == 'NodeGroupInput':
        gnode = stack[-1]
        gi = next(i for i in gnode.inputs if i.identifier == fs.identifier)
        return walk_shader(gi, stack[:-1], path[:-1])
    if n.bl_idname == 'ShaderNodeMixShader':
        return {"kind": "mix", "node": n, "stack": stack, "path": path + [n.name],
                "fac": n.inputs[0], "a": walk_shader(n.inputs[1], stack, path), "b": walk_shader(n.inputs[2], stack, path)}
    if n.bl_idname == 'ShaderNodeAddShader':
        return {"kind": "add", "node": n, "stack": stack, "path": path + [n.name],
                "a": walk_shader(n.inputs[0], stack, path), "b": walk_shader(n.inputs[1], stack, path)}
    return {"kind": "bsdf", "node": n, "stack": stack, "path": path + [n.name], "type": n.bl_idname}


CH_INPUTS = ["Base Color", "Color", "Metallic", "Roughness", "IOR", "Alpha", "Subsurface Weight", "Specular IOR Level", "Specular Tint",
             "Transmission Weight", "Coat Weight", "Coat Roughness", "Coat IOR", "Coat Tint", "Sheen Weight", "Sheen Tint",
             "Emission Color", "Emission Strength", "Thin Film Thickness", "Thin Film IOR", "Anisotropy", "Strength", "Normal", "Coat Normal"]


def describe(t, channels, consts, leaf_id):
    """Serialise the tree; collect channels to bake (socket-level) and constants."""
    if t is None:
        return None
    if t["kind"] in ("mix", "add"):
        d = {"kind": t["kind"], "path": "/".join(t["path"])}
        if t["kind"] == "mix":
            r = resolve(t["fac"], t["stack"])
            key = "fac:" + d["path"]
            if r[0] == "const":
                d["fac"] = r[1]
                if r[1] is not None and r[1] <= 0.0:
                    return describe(t["a"], channels, consts, leaf_id)
                if r[1] is not None and r[1] >= 1.0:
                    return describe(t["b"], channels, consts, leaf_id)
            else:
                d["fac"] = "ch:" + key
                channels.append((key, "value", r[1], t["stack"]))
        d["a"] = describe(t["a"], channels, consts, leaf_id)
        d["b"] = describe(t["b"], channels, consts, leaf_id)
        return d
    n = t["node"]
    lid = f"L{len(leaf_id)}"
    leaf_id.append(lid)
    d = {"kind": "bsdf", "id": lid, "type": n.bl_idname, "path": "/".join(t["path"]), "in": {}}
    for s in n.inputs:
        if s.name not in CH_INPUTS or not s.enabled:
            continue
        r = resolve(s, t["stack"])
        if r[0] == "const":
            if s.name in ("Normal", "Coat Normal"):
                continue
            d["in"][s.name] = r[1]
        else:
            key = f"{lid}:{s.name}"
            d["in"][s.name] = "ch:" + key
            channels.append((key, "normal" if s.name in ("Normal", "Coat Normal") else "value", r[1], t["stack"]))
    # Emission = Color x Strength is baked as one channel
    return d


# ------------------------------------------------------------------ 3. pattern forcing (per-material single-user copies)
PAT_PREFIX = ("mask_", "flush_", "fringe_", "tatlas_")


def localise(mat):
    """Single-user copies of the material and every group that reads a pattern image; Value nodes PAT_m/f/r in each."""
    m = mat.copy()
    m.name = "BK_" + mat.name
    pat_nodes = []

    def fix_tree(nt):
        for n in list(nt.nodes):
            if n.bl_idname == 'ShaderNodeGroup' and n.node_tree:
                if tree_has_pattern(n.node_tree):
                    n.node_tree = n.node_tree.copy()
                    fix_tree(n.node_tree)
        imgs = [n for n in nt.nodes if n.bl_idname == 'ShaderNodeTexImage' and n.image and n.image.name.startswith(PAT_PREFIX)]
        if not imgs:
            return
        vals = {}
        for k in ("m", "f", "r"):
            v = nt.nodes.new("ShaderNodeValue")
            v.name = v.label = "PAT_" + k
            vals[k] = v
            pat_nodes.append(v)
        for n in imgs:
            kind = n.image.name.split("_")[0]
            for l in list(n.outputs["Color"].links):
                sep = l.to_node
                if sep.bl_idname == 'ShaderNodeSeparateColor':
                    for out, k in zip(sep.outputs, ("m", "f", "r") if kind == "tatlas" else (kind[0] if kind != "fringe" else "r",) * 3):
                        for l2 in list(out.links):
                            nt.links.new(vals[k].outputs[0], l2.to_socket)
                else:
                    k = "m" if kind in ("mask", "tatlas") else ("f" if kind == "flush" else "r")
                    nt.links.new(vals[k].outputs[0], l.to_socket)
            for l in list(n.outputs["Alpha"].links):
                nt.links.remove(l)

    def tree_has_pattern(nt):
        for n in nt.nodes:
            if n.bl_idname == 'ShaderNodeTexImage' and n.image and n.image.name.startswith(PAT_PREFIX):
                return True
            if n.bl_idname == 'ShaderNodeGroup' and n.node_tree and tree_has_pattern(n.node_tree):
                return True
        return False

    fix_tree(m.node_tree)
    return m, pat_nodes


def set_state(pat_nodes, st):
    for v in pat_nodes:
        v.outputs[0].default_value = {"PAT_m": st[0], "PAT_f": st[1], "PAT_r": st[2]}[v.name]


# ------------------------------------------------------------------ 4. Cycles bake setup
scn.render.engine = 'CYCLES'
p = bpy.context.preferences.addons['cycles'].preferences
for dev in ('OPTIX', 'CUDA'):
    try:
        p.compute_device_type = dev
        p.get_devices()
        if any(d.type == dev for d in p.devices):
            for d in p.devices:
                d.use = d.type == dev
            scn.cycles.device = 'GPU'
            break
    except TypeError:
        pass
scn.cycles.samples = SPP
scn.cycles.use_denoising = False
scn.render.bake.margin = 6
scn.render.bake.margin_type = 'EXTEND'
scn.render.bake.use_clear = True
R["device"] = scn.cycles.device + "/" + p.compute_device_type


def gpu_guard(on):
    for h in list(bpy.app.handlers.render_pre if on else bpy.app.handlers.render_post):
        if getattr(h, "__name__", "") in ("_on_init", "_on_done"):
            h()


def add_probe(stack_tree, from_socket, kind):
    """Route from_socket (inside nested groups `stack_tree` = list of group nodes, outermost first) to the material
    level; returns the material-level output socket."""
    sock = from_socket
    for gnode in reversed(stack_tree):
        nt = gnode.node_tree
        name = "BKP_" + kind
        it = next((i for i in nt.interface.items_tree if getattr(i, "in_out", "") == 'OUTPUT' and i.name == name), None)
        if it is None:
            it = nt.interface.new_socket(name, in_out='OUTPUT', socket_type="NodeSocketVector" if kind == "normal" else "NodeSocketColor")
        gout = next(x for x in nt.nodes if x.bl_idname == 'NodeGroupOutput' and x.is_active_output)
        gs = next(i for i in gout.inputs if i.name == name)
        for l in list(gs.links):
            nt.links.remove(l)
        nt.links.new(sock, gs)
        sock = next(o for o in gnode.outputs if o.name == name)
    return sock


gpu_guard(True)
for part, c in copies.items():
    W, H = R["parts"][part]["res"]
    W, H = int(W * RS), int(H * RS)
    me = c.data
    for uvx in me.uv_layers:
        uvx.active = uvx.name == "BakeUV"
    mats, pats, trees = [], [], []
    for i, mat in enumerate(list(me.materials)):
        m, pn = localise(mat)
        me.materials[i] = m
        mats.append(m); pats.append(pn)
    # flatten each material; channel keys are shared across the part's materials so front/back land in one image
    part_ch = {}
    desc = []
    for i, m in enumerate(mats):
        nt = m.node_tree
        mo = next(n for n in nt.nodes if n.bl_idname == 'ShaderNodeOutputMaterial' and n.is_active_output)
        t = walk_shader(mo.inputs["Surface"], [], [])
        chans, leaf = [], []
        d = describe(t, chans, {}, leaf)
        desc.append({"material": mat_name if (mat_name := me.materials[i].name) else "", "tree": d})
        for key, kind, fs, stack in chans:
            part_ch.setdefault(key, {})[i] = (kind, fs, stack)
    R["parts"][part]["materials"] = desc
    # constants for ramps (Sanctus etc.)
    ramps = {}
    for m in mats:
        def rr(nt, pre):
            for n in nt.nodes:
                if n.bl_idname == 'ShaderNodeValToRGB':
                    ramps[pre + n.name] = node_dict(n)["ramp"]
                if n.bl_idname == 'ShaderNodeGroup' and n.node_tree:
                    rr(n.node_tree, pre + n.node_tree.name + "/")
        rr(m.node_tree, m.name + "/")
    R["parts"][part]["ramps"] = ramps
    # the probe material wiring: one Emission (values) and one Diffuse (normals) at material level per material
    rig = []
    for i, m in enumerate(mats):
        nt = m.node_tree
        mo = next(n for n in nt.nodes if n.bl_idname == 'ShaderNodeOutputMaterial' and n.is_active_output)
        em = nt.nodes.new("ShaderNodeEmission"); em.inputs["Strength"].default_value = 1.0
        df = nt.nodes.new("ShaderNodeBsdfDiffuse")
        old = mo.inputs["Surface"].links[0].from_socket if mo.inputs["Surface"].is_linked else None
        vol = mo.inputs["Volume"].links[0].from_socket if mo.inputs["Volume"].is_linked else None
        if vol is not None:
            nt.links.remove(mo.inputs["Volume"].links[0])
        rig.append((nt, mo, em, df, old))
    img = bpy.data.images.new("BK_" + part, W, H, alpha=True, float_buffer=True)
    img.colorspace_settings.name = "Non-Color"
    for m in mats:
        nt = m.node_tree
        tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = img; tn.name = "BK_TARGET"
        nt.nodes.active = tn
    for x in list(scn.objects):
        if x is not None:
            x.select_set(x == c)
    bpy.context.view_layer.objects.active = c
    R["parts"][part]["channels"] = {}
    for st_name, st in STATES.items():
        for pn in pats:
            set_state(pn, st)
        for key, per_mat in part_ch.items():
            kind = next(iter(per_mat.values()))[0]
            for i, (nt, mo, em, df, old) in enumerate(rig):
                for l in list(mo.inputs["Surface"].links):
                    nt.links.remove(l)
                for l in list(em.inputs["Color"].links) + list(df.inputs["Normal"].links):
                    nt.links.remove(l)
                if i in per_mat:
                    k2, fs, stack = per_mat[i]
                    src = add_probe(stack, fs, k2) if stack else fs
                    if k2 == "normal":
                        nt.links.new(src, df.inputs["Normal"])
                    else:
                        nt.links.new(src, em.inputs["Color"])
                else:
                    em.inputs["Color"].default_value = (0, 0, 0, 1)
                nt.links.new((df if kind == "normal" else em).outputs[0], mo.inputs["Surface"])
            # Emission Color x Emission Strength: bake the product under the colour key
            t1 = time.time()
            try:
                if kind == "normal":
                    bpy.ops.object.bake(type='NORMAL', normal_space='TANGENT', uv_layer="BakeUV", margin=6, use_clear=True)
                else:
                    bpy.ops.object.bake(type='EMIT', uv_layer="BakeUV", margin=6, use_clear=True)
            except RuntimeError as e:
                log("bake failed", part, st_name, key, e)
                continue
            px = np.empty(W * H * 4, np.float32)
            img.pixels.foreach_get(px)
            arr = px.reshape(H, W, 4)[..., :3]
            fn = f"{part}_{st_name}_{re.sub(r'[^A-Za-z0-9_.-]', '_', key)}.npy"
            np.save(os.path.join(OUT, fn), arr.astype(np.float16))
            R["parts"][part]["channels"].setdefault(key, {"kind": kind, "files": {}})["files"][st_name] = fn
            log(part, st_name, key, f"{time.time() - t1:.1f}s", [round(float(x), 4) for x in arr.reshape(-1, 3).mean(0)])
    # Emission strength is baked separately from colour; record which keys pair up
gpu_guard(False)
R["seconds"] = round(time.time() - T0, 1)
json.dump(R, open(os.path.join(OUT, "bake_channels" + ("_" + "_".join(ONLY) if ONLY else "") + ".json"), "w"), indent=1, default=str)
print("BAKE_CHANNELS_OK", OUT)
