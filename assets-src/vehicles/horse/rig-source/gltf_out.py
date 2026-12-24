"""Write a skinned + animated copy of mainHorse.glb.

Keeps the original mesh, UVs and texture untouched; adds:
  - a joint node hierarchy (rest pose = no rotation, translation = offset from parent)
  - JOINTS_0 / WEIGHTS_0 vertex attributes and a skin with inverse bind matrices
  - animations: per joint rotation tracks (+ root translation), linear interpolation
"""
import json, struct
import numpy as np
from skeleton import J, NAMES, IDX

SRC = "in/mainHorse.glb"

def _load():
    d = open(SRC, "rb").read()
    jlen = struct.unpack("<I", d[12:16])[0]
    js = json.loads(d[20:20 + jlen])
    boff = 20 + jlen
    blen = struct.unpack("<I", d[boff:boff + 4])[0]
    binb = bytearray(d[boff + 8:boff + 8 + blen])
    return js, binb

def write(path, anims, colors=None, drop_texture=False):
    js, binb = _load()
    W = np.load("weights.npz")
    def add(arr, ctype, typ, target=None, minmax=False):
        while len(binb) % 4: binb.append(0)
        off = len(binb); raw = np.ascontiguousarray(arr).tobytes(); binb.extend(raw)
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(raw)}
        if target: bv["target"] = target
        js["bufferViews"].append(bv)
        cnt = arr.shape[0]
        acc = {"bufferView": len(js["bufferViews"]) - 1, "componentType": ctype, "count": cnt, "type": typ}
        if minmax:
            a2 = arr.reshape(cnt, -1)
            acc["min"] = a2.min(0).tolist(); acc["max"] = a2.max(0).tolist()
        js["accessors"].append(acc)
        return len(js["accessors"]) - 1

    prim = js["meshes"][0]["primitives"][0]
    jj = W["joints"].copy(); jj[W["weights"] == 0] = 0     # unused slots -> joint 0
    prim["attributes"]["JOINTS_0"] = add(jj, 5121, "VEC4", 34962)
    prim["attributes"]["WEIGHTS_0"] = add(W["weights"], 5126, "VEC4", 34962)
    if colors is not None:
        prim["attributes"]["COLOR_0"] = add(colors.astype(np.float32), 5126, "VEC3", 34962)
    js["materials"][0]["doubleSided"] = True      # the AI tail is an open shell of hair cards
    if drop_texture:
        js["materials"][0]["pbrMetallicRoughness"].pop("baseColorTexture", None)

    # joint nodes
    base = len(js["nodes"])
    for n in NAMES:
        j = J[n]; p = np.array(j["pos"])
        par = np.array(J[j["parent"]]["pos"]) if j["parent"] else np.zeros(3)
        js["nodes"].append({"name": n, "translation": (p - par).tolist()})
    for n in NAMES:
        par = J[n]["parent"]
        if par:
            js["nodes"][base + IDX[par]].setdefault("children", []).append(base + IDX[n])
    js["nodes"][0]["children"].append(base + IDX["root"])

    ibm = np.zeros((len(NAMES), 16), np.float32)
    for n in NAMES:
        m = np.eye(4, dtype=np.float32); m[:3, 3] = -np.array(J[n]["pos"])
        ibm[IDX[n]] = m.T.ravel()          # glTF matrices are column-major
    js["skins"] = [{"name": "horse_rig", "joints": [base + i for i in range(len(NAMES))],
                    "skeleton": base + IDX["root"], "inverseBindMatrices": add(ibm, 5126, "MAT4")}]
    mesh_node = next(i for i, nd in enumerate(js["nodes"]) if "mesh" in nd)
    js["nodes"][mesh_node]["skin"] = 0
    # skinned mesh node should sit at the scene root (spec recommendation)
    for nd in js["nodes"]:
        if "children" in nd and mesh_node in nd["children"]: nd["children"].remove(mesh_node)
    js["scenes"][js.get("scene", 0)]["nodes"].append(mesh_node)

    # animations: anims = list of dict(name, times[T], rot{joint: [T,4] xyzw}, trans{joint: [T,3]})
    js["animations"] = []
    for a in anims:
        tacc = add(np.asarray(a["times"], np.float32), 5126, "SCALAR", minmax=True)
        samplers, channels = [], []
        for path_name, tracks in (("rotation", a["rot"]), ("translation", a.get("trans", {}))):
            for jn, vals in tracks.items():
                vals = np.asarray(vals, np.float32)
                if path_name == "translation":
                    par = np.array(J[J[jn]["parent"]]["pos"]) if J[jn]["parent"] else np.zeros(3)
                    vals = vals + (np.array(J[jn]["pos"]) - par).astype(np.float32)
                oacc = add(vals, 5126, "VEC4" if path_name == "rotation" else "VEC3")
                samplers.append({"input": tacc, "output": oacc, "interpolation": "LINEAR"})
                channels.append({"sampler": len(samplers) - 1,
                                 "target": {"node": base + IDX[jn], "path": path_name}})
        js["animations"].append({"name": a["name"], "samplers": samplers, "channels": channels})

    js["buffers"] = [{"byteLength": len(binb)}]
    js["asset"]["generator"] = "horse auto-rig (Claude)"
    jb = json.dumps(js, separators=(",", ":")).encode()
    while len(jb) % 4: jb += b" "
    while len(binb) % 4: binb.append(0)
    total = 12 + 8 + len(jb) + 8 + len(binb)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, total))
        f.write(struct.pack("<I4s", len(jb), b"JSON")); f.write(jb)
        f.write(struct.pack("<I4s", len(binb), b"BIN\x00")); f.write(binb)
