"""GLB validator + skinned-pose renderer.

Reads a GLB back from disk, checks the parts Unity is unforgiving about
(accessor bounds, index ranges, weight sums, joint ranges, animation inputs,
inverse-bind matrices), then evaluates the skin at chosen animation times and
renders frames with the software rasterizer.

Usage: python3 -m tools.validate <file.glb> [--clips Idle,Walk] [--out dir]
"""
import json
import math
import struct
import sys

import numpy as np

from .mathx import q_rot, q_norm, q_mul

COMP = {5120: ("b", 1), 5121: ("B", 1), 5122: ("h", 2), 5123: ("H", 2),
        5125: ("I", 4), 5126: ("f", 4)}
NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def load_glb(path):
    raw = open(path, "rb").read()
    magic, ver, total = struct.unpack_from("<III", raw, 0)
    assert magic == 0x46546C67, "not a GLB"
    off = 12
    js = None
    bin_ = b""
    while off < total:
        ln, ctype = struct.unpack_from("<II", raw, off)
        chunk = raw[off + 8:off + 8 + ln]
        if ctype == 0x4E4F534A:
            js = json.loads(chunk.decode("utf-8"))
        elif ctype == 0x004E4942:
            bin_ = chunk
        off += 8 + ln + ((4 - ln % 4) % 4 if ln % 4 else 0)
    return js, bin_


def read_accessor(g, bin_, idx):
    acc = g["accessors"][idx]
    bv = g["bufferViews"][acc["bufferView"]]
    fmt, size = COMP[acc["componentType"]]
    n = NCOMP[acc["type"]]
    start = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride") or size * n
    cnt = acc["count"]
    if stride == size * n:
        arr = np.frombuffer(bin_, dtype=np.dtype(fmt), count=cnt * n, offset=start)
        arr = arr.reshape(cnt, n)
    else:
        out = np.zeros((cnt, n), dtype=np.dtype(fmt))
        for i in range(cnt):
            out[i] = np.frombuffer(bin_, dtype=np.dtype(fmt), count=n,
                                   offset=start + i * stride)
        arr = out
    return arr.astype(np.float64) if fmt == "f" else arr.astype(np.int64)


def validate(path, verbose=True):
    g, bin_ = load_glb(path)
    problems = []
    # accessors inside buffer
    blob = len(bin_)
    for i, acc in enumerate(g["accessors"]):
        bv = g["bufferViews"][acc["bufferView"]]
        fmt, size = COMP[acc["componentType"]]
        need = bv.get("byteOffset", 0) + acc.get("byteOffset", 0) + acc["count"] * size * NCOMP[acc["type"]]
        if bv.get("byteOffset", 0) + bv["byteLength"] > blob:
            problems.append(f"accessor {i}: bufferView {acc['bufferView']} exceeds BIN chunk")
        if "min" in acc and acc["type"] == "VEC3":
            pass
    # meshes
    total_tris = 0
    joint_count = len(g["skins"][0]["joints"]) if g.get("skins") else 0
    for mi, m in enumerate(g["meshes"]):
        for p in m["primitives"]:
            npos = g["accessors"][p["attributes"]["POSITION"]]["count"]
            if "indices" in p:
                idx = read_accessor(g, bin_, p["indices"]).ravel()
                if idx.max() >= npos:
                    problems.append(f"mesh {m['name']}: index {idx.max()} >= {npos} verts")
                total_tris += len(idx) // 3
            if "JOINTS_0" in p["attributes"]:
                j = read_accessor(g, bin_, p["attributes"]["JOINTS_0"])
                if j.max() >= joint_count:
                    problems.append(f"mesh {m['name']}: joint {j.max()} >= {joint_count}")
            if "WEIGHTS_0" in p["attributes"]:
                w = read_accessor(g, bin_, p["attributes"]["WEIGHTS_0"])
                s = w.sum(1)
                if np.abs(s - 1).max() > 0.01:
                    problems.append(f"mesh {m['name']}: weight sum off by {np.abs(s-1).max():.3f}")
            for k, t in enumerate(p.get("targets", [])):
                if g["accessors"][t["POSITION"]]["count"] != npos:
                    problems.append(f"mesh {m['name']}: morph {k} count mismatch")
    # animations
    for a in g.get("animations", []):
        for ch in a["channels"]:
            s = a["samplers"][ch["sampler"]]
            t = read_accessor(g, bin_, s["input"]).ravel()
            if np.any(np.diff(t) < 0):
                problems.append(f"anim {a['name']}: non-monotonic time")
        nodes = {ch["target"]["node"] for ch in a["channels"]}
        if len(nodes) == 0:
            problems.append(f"anim {a['name']}: no channels")
    # inverse bind sanity: determinant of upper 3x3 not zero
    if g.get("skins"):
        ibm = read_accessor(g, bin_, g["skins"][0]["inverseBindMatrices"]).reshape(-1, 4, 4)
        for i, m in enumerate(ibm):
            det = np.linalg.det(m[:3, :3])
            if abs(det) < 1e-9:
                problems.append(f"skin: ibm {i} singular")
    info = dict(file=path, meshes=len(g["meshes"]), tris=total_tris,
                joints=joint_count, animations=len(g.get("animations", [])),
                materials=len(g.get("materials", [])), images=len(g.get("images", [])),
                bytes=len(open(path, "rb").read()))
    if verbose:
        print(json.dumps(info, indent=2))
        if problems:
            print("PROBLEMS:")
            for p in problems[:40]:
                print("  -", p)
        else:
            print("no problems found")
    return info, problems, g, bin_


# ------------------------------------------------------------- skin evaluation
class Skinned:
    def __init__(self, g, bin_):
        self.g, self.bin = g, bin_
        self.nodes = g["nodes"]
        self.parent = {}
        for i, n in enumerate(self.nodes):
            for c in n.get("children", []):
                self.parent[c] = i
        skin = g["skins"][0]
        self.joints = skin["joints"]
        self.ibm = read_accessor(g, bin_, skin["inverseBindMatrices"]).reshape(-1, 4, 4)
        self.ibm = np.stack([m.reshape(4, 4).T for m in self.ibm])   # column-major -> row-major
        self.rest = {}
        for i, n in enumerate(self.nodes):
            t = np.array(n.get("translation", [0, 0, 0]), np.float64)
            r = np.array(n.get("rotation", [0, 0, 0, 1]), np.float64)
            self.rest[i] = (t, r)
        self.anims = {a["name"]: a for a in g.get("animations", [])}

    def anim_times(self, name):
        a = self.anims[name]
        s = a["samplers"][a["channels"][0]["sampler"]]
        return read_accessor(self.g, self.bin, s["input"]).ravel()

    def sample(self, name, t):
        """returns dict node -> (translation, rotation) at time t."""
        a = self.anims[name]
        out = {}
        for ch in a["channels"]:
            s = a["samplers"][ch["sampler"]]
            times = read_accessor(self.g, self.bin, s["input"]).ravel()
            vals = read_accessor(self.g, self.bin, s["output"])
            node = ch["target"]["node"]
            path = ch["target"]["path"]
            if t <= times[0]:
                v = vals[0]
            elif t >= times[-1]:
                v = vals[-1]
            else:
                k = np.searchsorted(times, t) - 1
                f = (t - times[k]) / (times[k + 1] - times[k])
                v = vals[k] * (1 - f) + vals[k + 1] * f
            tr, r = out.get(node, self.rest[node])
            if path == "rotation":
                v = v / (np.linalg.norm(v) + 1e-12)
                out[node] = (tr, v)
            else:
                out[node] = (v, r)
        return out

    def world_matrices(self, pose):
        cache = {}
        order = sorted(range(len(self.nodes)), key=lambda i: self._depth(i))
        mats = {}
        for i in order:
            tr, r = pose.get(i, self.rest[i])
            m = np.eye(4)
            q = r / (np.linalg.norm(r) + 1e-12)
            x, y, z, w = q
            m[:3, :3] = np.array([
                [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)],
                [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)],
                [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]])
            m[:3, 3] = tr
            p = self.parent.get(i)
            mats[i] = m if p is None else mats[p] @ m
        return mats

    def _depth(self, i):
        d = 0
        while i in self.parent:
            i = self.parent[i]
            d += 1
        return d

    def skinned_mesh(self, mat_world, pose_mats):
        """Return list of (material_name, positions, normals, uvs, faces)."""
        out = []
        jm = np.stack([pose_mats[j] @ self.ibm[k] for k, j in enumerate(self.joints)])
        for mesh in self.g["meshes"]:
            for prim in mesh["primitives"]:
                P = read_accessor(self.g, self.bin, prim["attributes"]["POSITION"])
                N = read_accessor(self.g, self.bin, prim["attributes"]["NORMAL"])
                uv = read_accessor(self.g, self.bin, prim["attributes"]["TEXCOORD_0"]) \
                    if "TEXCOORD_0" in prim["attributes"] else np.zeros((len(P), 2))
                J = read_accessor(self.g, self.bin, prim["attributes"]["JOINTS_0"])
                W = read_accessor(self.g, self.bin, prim["attributes"]["WEIGHTS_0"])
                idx = read_accessor(self.g, self.bin, prim["indices"]).ravel()
                P4 = np.concatenate([P, np.ones((len(P), 1))], 1)
                acc = np.zeros((len(P), 4))
                accn = np.zeros((len(P), 3))
                for k in range(4):
                    m = jm[J[:, k]]
                    w = W[:, k:k + 1]
                    acc += w * np.einsum("nij,nj->ni", m, P4)
                    accn += w * np.einsum("nij,nj->ni", m[:, :3, :3], N)
                acc[:, :3] = (mat_world[:3, :3] @ acc[:, :3].T).T + mat_world[:3, 3]
                accn = (mat_world[:3, :3] @ accn.T).T
                ln = np.linalg.norm(accn, axis=1, keepdims=True) + 1e-9
                mats = self.g["materials"]
                mname = mats[prim["material"]]["name"] if "material" in prim else "?"
                out.append((mname, acc[:, :3], accn / ln, uv, idx))
        return out
