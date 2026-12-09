"""CPU replica of what three.js does with a (non-meshopt) SEALER animation GLB: samples a clip (LINEAR: lerp, quaternion
slerp, morph-weight lerp), builds joint world matrices and skin matrices (joint world @ inverse bind), applies morph
targets before skinning (glTF relative targets) and 4-influence linear blend skinning to positions and normals (normals:
the blended matrix's 3x3, no morph normals, renormalised - as three's skinnormal_vertex / morphnormal chunks do here).
Everything comes back in Blender root space (glTF y-up undone)."""
import json, struct
import numpy as np

CT = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8, 5122: np.int16, 5120: np.int8}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
NORM = {5121: 255.0, 5123: 65535.0, 5120: 127.0, 5122: 32767.0}


def to_blender(v):
    return np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1)


def quat_mat(q):
    x, y, z, w = q
    return np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                     [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                     [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])


def slerp(a, b, u):
    d = float(np.dot(a, b))
    if d < 0:
        b, d = -b, -d
    if d > 0.9995:
        r = a + (b - a) * u
        return r / np.linalg.norm(r)
    th = np.arccos(d)
    return (np.sin((1 - u) * th) * a + np.sin(u * th) * b) / np.sin(th)


class GLB:
    def __init__(self, path):
        d = open(path, "rb").read()
        jl = struct.unpack_from("<I", d, 12)[0]
        self.G = json.loads(d[20:20 + jl])
        bl = struct.unpack_from("<I", d, 20 + jl)[0]
        self.bin = d[28 + jl:28 + jl + bl]
        G = self.G
        self._cache = {}
        self.skin = G["skins"][0]
        self.joints = self.skin["joints"]
        self.ibm = self.read(self.skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)  # column-major
        self.parent = {}
        for i, n in enumerate(G["nodes"]):
            for c in n.get("children", []):
                self.parent[c] = i
        self.anims = {a["name"]: a for a in G["animations"]}

    def read(self, ai):
        if ai not in self._cache:
            self._cache[ai] = self._read(ai)
        return self._cache[ai]

    def _read(self, ai):
        a = self.G["accessors"][ai]
        n = NC[a["type"]]
        dt = np.dtype(CT[a["componentType"]])
        if "bufferView" not in a:
            return np.zeros((a["count"], n), np.float32)
        bv = self.G["bufferViews"][a["bufferView"]]
        stride = bv.get("byteStride", dt.itemsize * n)
        off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        raw = np.frombuffer(self.bin[off:off + stride * (a["count"] - 1) + dt.itemsize * n], np.uint8)
        raw = np.lib.stride_tricks.as_strided(raw, (a["count"], dt.itemsize * n), (stride, 1)).copy()
        v = raw.view(dt).reshape(a["count"], n).astype(np.float64)
        if a.get("normalized"):
            v = v / NORM[a["componentType"]]
        return v

    def node_mesh(self, name):
        i = next(i for i, n in enumerate(self.G["nodes"]) if n.get("name") == name)
        return i, self.G["meshes"][self.G["nodes"][i]["mesh"]]

    def sample(self, clip, t):
        """local TRS of every animated node + morph weights per node at time t"""
        trs, wts = {}, {}
        an = self.anims[clip]
        for ch in an["channels"]:
            s = an["samplers"][ch["sampler"]]
            ti = self.read(s["input"])[:, 0]
            out = self.read(s["output"])
            node, path = ch["target"]["node"], ch["target"]["path"]
            if path == "weights":
                out = out.reshape(len(ti), -1)
            k = int(np.clip(np.searchsorted(ti, t) - 1, 0, len(ti) - 2))
            u = float(np.clip((t - ti[k]) / max(ti[k + 1] - ti[k], 1e-9), 0, 1))
            if path == "rotation":
                v = slerp(out[k], out[k + 1], u)
            else:
                v = out[k] + (out[k + 1] - out[k]) * u
            if path == "weights":
                wts[node] = v
            else:
                trs.setdefault(node, {})[path] = v
        return trs, wts

    def local(self, i, trs):
        n = self.G["nodes"][i]
        if "matrix" in n:
            return np.array(n["matrix"]).reshape(4, 4).T
        a = trs.get(i, {})
        t = np.array(a.get("translation", n.get("translation", [0, 0, 0])), np.float64)
        r = np.array(a.get("rotation", n.get("rotation", [0, 0, 0, 1])), np.float64)
        s = np.array(a.get("scale", n.get("scale", [1, 1, 1])), np.float64)
        M = np.eye(4)
        M[:3, :3] = quat_mat(r / np.linalg.norm(r)) * s
        M[:3, 3] = t
        return M

    def world(self, i, trs, cache):
        if i in cache:
            return cache[i]
        M = self.local(i, trs)
        if i in self.parent:
            M = self.world(self.parent[i], trs, cache) @ M
        cache[i] = M
        return M

    def skin_mats(self, trs, joints=None, ibm=None):
        cache = {}
        joints = self.joints if joints is None else joints
        ibm = self.ibm if ibm is None else ibm
        return np.stack([self.world(j, trs, cache) for j in joints]) @ ibm

    def prim_data(self, prim):
        A = prim["attributes"]
        d = {"pos": self.read(A["POSITION"]), "nrm": self.read(A["NORMAL"]), "j": self.read(A["JOINTS_0"]).astype(int), "w": self.read(A["WEIGHTS_0"])}
        d["targets"] = [self.read(tg["POSITION"]) if "POSITION" in tg else np.zeros_like(d["pos"]) for tg in prim.get("targets", [])]
        d["ntargets"] = [self.read(tg["NORMAL"]) if "NORMAL" in tg else np.zeros_like(d["nrm"]) for tg in prim.get("targets", [])]
        return d

    def deform(self, pd, S, morph_w=None, mesh_world=np.eye(4)):
        p = pd["pos"].copy()
        nb = pd["nrm"].copy()
        if morph_w is not None and len(pd["targets"]):
            for k, tgt in enumerate(pd["targets"]):
                if abs(morph_w[k]) > 0:
                    p += morph_w[k] * tgt
                    nb += morph_w[k] * pd["ntargets"][k]
        w = pd["w"] / pd["w"].sum(1, keepdims=True)
        M = np.einsum("nk,nkab->nab", w, S[pd["j"]])
        ph = np.concatenate([p, np.ones((len(p), 1))], 1)
        out = np.einsum("nab,nb->na", M, ph)[:, :3]
        nr = np.einsum("nab,nb->na", M[:, :3, :3], nb)
        nr /= np.linalg.norm(nr, axis=1, keepdims=True) + 1e-12
        return to_blender(out), to_blender(nr)
