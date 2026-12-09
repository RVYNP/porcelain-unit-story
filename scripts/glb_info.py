"""Summarise a GLB: meshes/primitives/attributes/tris, materials + extensions, images (mime, bytes), animations, skins.
python glb_info.py FILE.glb [--json OUT]"""
import json, struct, sys


def read(path):
    b = open(path, "rb").read()
    magic, ver, length = struct.unpack_from("<4sII", b, 0)
    off, js, binc = 12, None, None
    while off < length:
        cl, ct = struct.unpack_from("<II", b, off)
        chunk = b[off + 8: off + 8 + cl]
        if ct == 0x4E4F534A:
            js = json.loads(chunk)
        else:
            binc = chunk
        off += 8 + cl
    return js, binc, len(b)


def summary(path):
    g, binc, size = read(path)
    acc = g.get("accessors", [])
    bv = g.get("bufferViews", [])
    S = {"bytes": size, "extensionsUsed": g.get("extensionsUsed", []), "meshes": [], "materials": [], "images": [],
         "animations": [], "skins": [{"joints": len(s["joints"])} for s in g.get("skins", [])], "nodes": len(g.get("nodes", []))}
    tris = 0
    for m in g.get("meshes", []):
        prims = []
        for p in m["primitives"]:
            n = acc[p["indices"]]["count"] // 3 if "indices" in p else acc[p["attributes"]["POSITION"]]["count"] // 3
            tris += n
            prims.append({"tris": n, "verts": acc[p["attributes"]["POSITION"]]["count"], "material": g["materials"][p["material"]]["name"] if "material" in p else None,
                          "attrs": {k: acc[v]["type"] + ":" + str(acc[v]["componentType"]) for k, v in p["attributes"].items()},
                          "targets": len(p.get("targets", []))})
        S["meshes"].append({"name": m["name"], "prims": prims, "target_names": m.get("extras", {}).get("targetNames")})
    S["tris"] = tris
    for m in g.get("materials", []):
        S["materials"].append({k: v for k, v in m.items() if k != "name"} | {"name": m["name"]})
    for im in g.get("images", []):
        S["images"].append({"name": im.get("name"), "mime": im.get("mimeType"), "bytes": bv[im["bufferView"]]["byteLength"] if "bufferView" in im else None})
    for a in g.get("animations", []):
        mx = 0
        for s in a["samplers"]:
            mx = max(mx, acc[s["input"]].get("max", [0])[0])
        S["animations"].append({"name": a["name"], "channels": len(a["channels"]), "duration_s": mx})
    return S


if __name__ == "__main__":
    s = summary(sys.argv[1])
    if "--json" in sys.argv:
        json.dump(s, open(sys.argv[sys.argv.index("--json") + 1], "w"), indent=1)
    print(json.dumps(s, indent=1)[:12000])
