# Minimal, dependency-free glTF 2.0 / GLB writer.
# We build meshes procedurally in Python, so we only need the "write" half of
# the format. Everything here follows the spec closely enough that Unity,
# three.js, Blender and the glTF validator all accept the output.
#
# Coordinate system: Y-up, -Z forward (glTF / Unity import convention).
import base64
import json
import os
import struct

ARRAY_BUFFER = 34962
ELEMENT_ARRAY_BUFFER = 34963
FLOAT = 5126
UNSIGNED_SHORT = 5123
UNSIGNED_INT = 5125
UNSIGNED_BYTE = 5121
REPEAT = 10497
LINEAR = 9729
LINEAR_MIPMAP_LINEAR = 9987
CLAMP_TO_EDGE = 33071


def _pad4(b, fill=b"\x00"):
    return b + fill * ((4 - len(b) % 4) % 4)


class Mesh:
    """A single primitive (one material) plus optional blend shapes."""

    def __init__(self, name, positions, normals, uvs=None, color=None, indices=None,
                 material=None, targets=None, tangent=None, joints=None, weights=None):
        self.name = name
        self.positions = positions          # list[tuple3]
        self.normals = normals              # list[tuple3]
        self.uvs = uvs                      # list[tuple2] or None
        self.color = color                  # list[tuple4] (normalized u8) or None
        self.indices = indices              # list[int] or None (fan-less: triangles)
        self.material = material            # Material
        self.targets = targets or []        # list of (pos_deltas, normal_deltas)
        self.tangent = tangent              # list[tuple4] or None
        self.joints = joints                # list[tuple4] ints or None
        self.weights = weights              # list[tuple4] floats or None
        self.target_names = []


class Material:
    def __init__(self, name, base_color=(1, 1, 1, 1), metallic=0.0, roughness=0.85,
                 emissive=(0, 0, 0), double_sided=False, alpha_mode="OPAQUE",
                 base_color_tex=0, normal_tex=None, mr_tex=None, emissive_tex=None,
                 occlusion_tex=None, alpha_cutoff=None, extras=None,
                 normal_scale=1.0, mr_channels=None):
        self.name = name
        self.base_color = base_color
        self.metallic = metallic
        self.roughness = roughness
        self.emissive = emissive
        self.double_sided = double_sided
        self.alpha_mode = alpha_mode
        self.base_color_tex = base_color_tex
        self.normal_tex = normal_tex
        self.mr_tex = mr_tex
        self.emissive_tex = emissive_tex
        self.occlusion_tex = occlusion_tex
        self.alpha_cutoff = alpha_cutoff
        self.extras = extras or {}
        self.normal_scale = normal_scale
        # (metallic_channel, roughness_channel) swizzle for KHR_materials_pbrSpecular? no:
        # we store metallicRoughness textures in the glTF layout (G=rough, B=metal)
        self.mr_channels = mr_channels


class Node:
    def __init__(self, name, mesh=None, children=None, translation=None, rotation=None,
                 scale=None, skin=None, extras=None, weights=None, camera=None):
        self.name = name
        self.mesh = mesh
        self.children = children or []
        self.translation = translation
        self.rotation = rotation
        self.scale = scale
        self.skin = skin
        self.extras = extras or {}
        self.weights = weights
        self.camera = camera


class GLB:
    def __init__(self, generator="LETSGO asset forge", extras=None):
        self.generator = generator
        self.bin = bytearray()
        self.buffer_views = []
        self.accessors = []
        self.meshes = []
        self.nodes = []
        self.materials = []
        self.textures = []
        self.images = []
        self.samplers = []
        self.skins = []
        self.animations = []
        self._anims_pending = []
        self.extras = extras or {}
        self._mat_index = {}
        self._tex_index = {}
        self._sampler_index = {}

    # ------------------------------------------------------------------ buffers
    def _view(self, data, target=None, byte_stride=None):
        off = len(self.bin)
        self.bin.extend(data)
        self.bin.extend(b"\x00" * ((4 - len(self.bin) % 4) % 4))
        bv = {"buffer": 0, "byteOffset": off, "byteLength": len(data)}
        if target is not None:
            bv["target"] = target
        if byte_stride:
            bv["byteStride"] = byte_stride
        self.buffer_views.append(bv)
        return len(self.buffer_views) - 1

    def _accessor(self, bv, comp_type, count, typ, minv=None, maxv=None,
                  normalized=False, target_bytes=None):
        acc = {"bufferView": bv, "componentType": comp_type, "count": count, "type": typ}
        if minv is not None:
            acc["min"] = minv
        if maxv is not None:
            acc["max"] = maxv
        if normalized:
            acc["normalized"] = True
        self.accessors.append(acc)
        return len(self.accessors) - 1

    def add_floats(self, values, typ, target=ARRAY_BUFFER):
        """values: flat list of floats, typ in {'VEC2','VEC3','VEC4','SCALAR'}."""
        n = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[typ]
        cnt = len(values) // n
        data = struct.pack("<%df" % len(values), *values)
        bv = self._view(data, target)
        return self._accessor(bv, FLOAT, cnt, typ)

    def add_vec3(self, vecs, target=ARRAY_BUFFER, with_bounds=False):
        flat = [c for v in vecs for c in v]
        n = len(vecs)
        data = struct.pack("<%df" % len(flat), *flat)
        bv = self._view(data, target)
        mn = mx = None
        if with_bounds and n:
            mn = [min(v[i] for v in vecs) for i in range(3)]
            mx = [max(v[i] for v in vecs) for i in range(3)]
        return self._accessor(bv, FLOAT, n, "VEC3", mn, mx)

    def add_indices(self, idx):
        mx = max(idx) if idx else 0
        if mx < 65536:
            data = struct.pack("<%dH" % len(idx), *idx)
            ct, sz = UNSIGNED_SHORT, 2
        else:
            data = struct.pack("<%dI" % len(idx), *idx)
            ct, sz = UNSIGNED_INT, 4
        bv = self._view(data, ELEMENT_ARRAY_BUFFER)
        return self._accessor(bv, ct, len(idx), "SCALAR", [min(idx)], [mx])

    def add_joints(self, joints):
        data = bytearray()
        for js in joints:
            for j in js:
                data.extend(struct.pack("<H", int(j)))
        bv = self._view(bytes(data), ARRAY_BUFFER)
        return self._accessor(bv, UNSIGNED_SHORT, len(joints), "VEC4")

    def add_colors_u8(self, cols):
        data = bytearray()
        for c in cols:
            data.extend(bytes(max(0, min(255, int(round(x * 255)))) for x in c[:4]))
        bv = self._view(bytes(data), ARRAY_BUFFER)
        return self._accessor(bv, UNSIGNED_BYTE, len(cols), "VEC4", normalized=True)

    # ------------------------------------------------------------------ images
    def add_image(self, path, name=None):
        """Embed an image; mime type follows the file extension."""
        name = name or os.path.basename(path)
        raw = open(path, "rb").read()
        bv = self._view(raw)
        mime = "image/jpeg" if path.lower().endswith((".jpg", ".jpeg")) else "image/png"
        self.images.append({"bufferView": bv, "mimeType": mime, "name": name})
        return len(self.images) - 1

    def add_image_png(self, path, name=None):
        name = name or os.path.basename(path)
        raw = open(path, "rb").read()
        bv = self._view(raw)  # image data has no target
        self.images.append({"bufferView": bv, "mimeType": "image/png", "name": name})
        return len(self.images) - 1

    def add_sampler(self, wrap_s=REPEAT, wrap_t=REPEAT, min_filter=LINEAR_MIPMAP_LINEAR,
                    mag_filter=LINEAR):
        key = (wrap_s, wrap_t, min_filter, mag_filter)
        if key in self._sampler_index:
            return self._sampler_index[key]
        self.samplers.append({"wrapS": wrap_s, "wrapT": wrap_t,
                              "minFilter": min_filter, "magFilter": mag_filter})
        self._sampler_index[key] = len(self.samplers) - 1
        return self._sampler_index[key]

    def add_texture(self, image_index, wrap_s=REPEAT, wrap_t=REPEAT):
        s = self.add_sampler(wrap_s, wrap_t)
        key = (image_index, s)
        if key in self._tex_index:
            return self._tex_index[key]
        self.textures.append({"sampler": s, "source": image_index,
                              "name": self.images[image_index]["name"]})
        self._tex_index[key] = len(self.textures) - 1
        return self._tex_index[key]

    # ------------------------------------------------------------------ scene
    def add_material(self, m: Material):
        if m.name in self._mat_index:
            return self._mat_index[m.name]
        pbr = {"baseColorFactor": list(m.base_color),
               "metallicFactor": m.metallic,
               "roughnessFactor": m.roughness}
        if m.base_color_tex is not None and m.base_color_tex >= 0:
            pbr["baseColorTexture"] = {"index": m.base_color_tex}
        if m.mr_tex is not None:
            pbr["metallicRoughnessTexture"] = {"index": m.mr_tex}
        mat = {"name": m.name, "pbrMetallicRoughness": pbr,
               "emissiveFactor": list(m.emissive)}
        if m.normal_tex is not None:
            mat["normalTexture"] = {"index": m.normal_tex, "scale": m.normal_scale}
        if m.occlusion_tex is not None:
            mat["occlusionTexture"] = {"index": m.occlusion_tex}
        if m.emissive_tex is not None:
            mat["emissiveTexture"] = {"index": m.emissive_tex}
        if m.alpha_mode and m.alpha_mode != "OPAQUE":
            mat["alphaMode"] = m.alpha_mode
            if m.alpha_cutoff is not None:
                mat["alphaCutoff"] = m.alpha_cutoff
        if m.double_sided:
            mat["doubleSided"] = True
        if m.extras:
            mat["extras"] = m.extras
        self.materials.append(mat)
        self._mat_index[m.name] = len(self.materials) - 1
        return self._mat_index[m.name]

    def add_mesh(self, mesh: Mesh):
        prim = {"attributes": {"POSITION": self.add_vec3(mesh.positions, with_bounds=True),
                               "NORMAL": self.add_vec3(mesh.normals)}}
        if mesh.uvs is not None:
            prim["attributes"]["TEXCOORD_0"] = self.add_floats(
                [c for uv in mesh.uvs for c in uv], "VEC2")
        if mesh.color is not None:
            prim["attributes"]["COLOR_0"] = self.add_colors_u8(mesh.color)
        if mesh.tangent is not None:
            prim["attributes"]["TANGENT"] = self.add_floats(
                [c for t in mesh.tangent for c in t], "VEC4")
        if mesh.joints is not None:
            prim["attributes"]["JOINTS_0"] = self.add_joints(mesh.joints)
        if mesh.weights is not None:
            prim["attributes"]["WEIGHTS_0"] = self.add_floats(
                [w for ws in mesh.weights for w in ws], "VEC4")
        if mesh.indices:
            prim["indices"] = self.add_indices(mesh.indices)
        if mesh.material is not None:
            prim["material"] = self.add_material(mesh.material)
        if prim["attributes"]["NORMAL"] is not None:
            pass
        for pd, nd in mesh.targets:
            prim.setdefault("targets", []).append({
                "POSITION": self.add_vec3(pd),
                "NORMAL": self.add_vec3(nd),
            })
        gmesh = {"name": mesh.name, "primitives": [prim]}
        if mesh.targets:
            gmesh["weights"] = [0.0] * len(mesh.targets)
            gmesh["extras"] = {"targetNames": getattr(mesh, "target_names", [])}
        if mesh.targets:
            gmesh["extras"] = {"targetNames": getattr(mesh, "target_names", [])}
        self.meshes.append(gmesh)
        return len(self.meshes) - 1

    def add_node(self, node: Node):
        n = {"name": node.name}
        if node.mesh is not None:
            n["mesh"] = node.mesh
        if node.children:
            n["children"] = node.children
        if node.translation is not None:
            n["translation"] = list(node.translation)
        if node.rotation is not None:
            n["rotation"] = list(node.rotation)   # xyzw
        if node.scale is not None:
            n["scale"] = list(node.scale)
        if node.skin is not None:
            n["skin"] = node.skin
        if node.weights:
            n["weights"] = node.weights
        if node.extras:
            n["extras"] = node.extras
        self.nodes.append(n)
        return len(self.nodes) - 1

    def add_skin(self, joints, inverse_bind, skeleton=None, name="rig"):
        bv = self._view(struct.pack("<%df" % (16 * len(inverse_bind)), *[x for m in inverse_bind for x in m]))
        acc = self._accessor(bv, FLOAT, len(inverse_bind), "MAT4")
        skin = {"name": name, "joints": joints, "inverseBindMatrices": acc}
        if skeleton is not None:
            skin["skeleton"] = skeleton
        self.skins.append(skin)
        return len(self.skins) - 1

    def anim_channel(self, node_index, path, times, values, typ, interpolation="LINEAR"):
        tin = self.add_floats(times, "SCALAR")
        vout = self.add_floats(values, typ)
        self._anims_pending.append({"input": tin, "output": vout,
                                    "interpolation": interpolation})
        ch = {"sampler": len(self._anims_pending) - 1,
              "target": {"node": node_index, "path": path}}
        return ch

    def add_animation(self, name, channels=None, samplers=None):
        """channels come from anim_channel(); samplers live in _anims_pending."""
        if channels is None:
            channels = []
        self.animations.append({"name": name, "channels": channels,
                                "samplers": self._anims_pending})
        self._anims_pending = []
        return len(self.animations) - 1

    def add_time_inputs(self, times):
        return self.add_floats(times, "SCALAR")

    # ------------------------------------------------------------------ write
    def write(self, path):
        # root scene: all nodes without parents become scene children
        roots = []
        childed = set()
        for n in self.nodes:
            for c in n.get("children", []):
                childed.add(c)
        for i in range(len(self.nodes)):
            if i not in childed:
                roots.append(i)
        gltf = {
            "asset": {"version": "2.0", "generator": self.generator},
            "scene": 0,
            "scenes": [{"nodes": roots}],
            "nodes": self.nodes,
            "meshes": self.meshes,
            "accessors": self.accessors,
            "bufferViews": self.buffer_views,
            "buffers": [{"byteLength": len(self.bin)}],
        }
        if self.materials:
            gltf["materials"] = self.materials
        if self.textures:
            gltf["textures"] = self.textures
            gltf["images"] = self.images
            gltf["samplers"] = self.samplers
        if self.skins:
            gltf["skins"] = self.skins
        if self.animations:
            gltf["animations"] = self.animations
        used_ext = set()
        for m in self.materials:
            for e in (m.get("extensions") or {}):
                used_ext.add(e)
        for n in self.nodes:
            for e in (n.get("extensions") or {}):
                used_ext.add(e)
        if used_ext:
            gltf["extensionsUsed"] = sorted(used_ext)
        if self.extras:
            gltf["asset"]["extras"] = self.extras
        json_bytes = _pad4(json.dumps(gltf, separators=(",", ":"), ensure_ascii=False).encode("utf-8"), b" ")
        bin_bytes = _pad4(bytes(self.bin))
        total = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)
        with open(path, "wb") as f:
            f.write(struct.pack("<III", 0x46546C67, 2, total))
            f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
            f.write(json_bytes)
            f.write(struct.pack("<II", len(bin_bytes), 0x004E4942))
            f.write(bin_bytes)
        return total
