"""GLB export for animals (and later props).

Material set per animal:
  fur         base colour + normal + ORM from the coat atlas
  fur_card    same maps, alpha-masked shell fur (double sided)
  paw / claws / nose / inner_ear / eye / eye_rim / antler / horn / whisker
All are glTF PBR materials with explicit Texture objects so Unity imports them
with sane settings; the animal node carries extra metadata (species, scale,
clip list, morph names) that our Unity importer reads.
"""
import os
import random

from . import glb as G
from .glb import GLB, Material, Mesh, Node
from .mathx import lerp, vlerp
from .clips import Clips, build_all, DEER_CLIPS, CLIP_TABLE
from .anim import GAITS


def make_materials(glb: GLB, tex, palette, coat_name, shell=True, mr_tex=None,
                   normal_tex=None):
    """tex: dict of GLB texture indices per material role."""
    mats = {}
    base = palette
    mats["fur"] = Material(
        f"{coat_name}_fur", base_color=(1, 1, 1, 1), metallic=0.0, roughness=0.9,
        base_color_tex=tex.get("fur_base"), normal_tex=tex.get("fur_normal"),
        mr_tex=tex.get("fur_orm"), extras={"lgp_surface": "fur",
                                           "lgp_height": tex.get("fur_height", 0)})
    mats["fur_card"] = Material(
        f"{coat_name}_fur_shell", base_color=(1, 1, 1, 1), metallic=0.0, roughness=0.85,
        base_color_tex=tex.get("shell", tex.get("fur_base")),
        normal_tex=tex.get("fur_normal"),
        mr_tex=tex.get("fur_orm"), alpha_mode="MASK", alpha_cutoff=0.42,
        double_sided=True, extras={"lgp_surface": "fur_shell"})
    mats["paw"] = Material(
        f"{coat_name}_paw", base_color=palette["paw"], metallic=0.0, roughness=0.82,
        base_color_tex=tex.get("fur_base"), normal_tex=tex.get("fur_normal"),
        mr_tex=tex.get("fur_orm"))
    mats["claw"] = Material(
        f"{coat_name}_claw", base_color=palette["claw"], metallic=0.0, roughness=0.42,
        base_color_tex=tex.get("fur_base"), normal_tex=tex.get("fur_normal"))
    mats["nose"] = Material(
        f"{coat_name}_nose", base_color=palette["nose"], metallic=0.0, roughness=0.42,
        base_color_tex=tex.get("fur_base"), normal_tex=tex.get("fur_normal"))
    mats["ear"] = Material(
        f"{coat_name}_ear", base_color=(1, 1, 1, 1), metallic=0.0, roughness=0.88,
        base_color_tex=tex.get("fur_base"), normal_tex=tex.get("fur_normal"),
        mr_tex=tex.get("fur_orm"), double_sided=True,
        extras={"lgp_surface": "ear_card"})
    mats["inner_ear"] = Material(
        f"{coat_name}_inner_ear", base_color=palette["inner_ear"], metallic=0.0,
        roughness=0.68, base_color_tex=tex.get("fur_base"),
        normal_tex=tex.get("fur_normal"), double_sided=True)
    mats["eye"] = Material(
        f"{coat_name}_eye", base_color=(1, 1, 1, 1), metallic=0.0, roughness=0.08,
        base_color_tex=tex.get("eye"), extras={"lgp_surface": "eye"})
    mats["eye_white"] = Material(
        f"{coat_name}_eye_white", base_color=(0.20, 0.15, 0.12, 1), metallic=0.0,
        roughness=0.15)
    mats["eye_rim"] = Material(
        f"{coat_name}_eye_rim", base_color=palette["eye_rim"], metallic=0.0, roughness=0.5,
        base_color_tex=tex.get("fur_base"))
    mats["whisker"] = Material(
        f"{coat_name}_whisker", base_color=(0.92, 0.90, 0.86, 1), metallic=0.0,
        roughness=0.35, double_sided=True)
    mats["antler"] = Material(
        f"{coat_name}_antler", base_color=palette.get("antler", (0.72, 0.66, 0.54, 1)),
        metallic=0.0, roughness=0.72, base_color_tex=tex.get("bone_base"),
        normal_tex=tex.get("bone_normal"))
    mats["horn"] = Material(
        f"{coat_name}_horn", base_color=(0.55, 0.52, 0.46, 1), metallic=0.0, roughness=0.5)
    mats["hoof"] = Material(
        f"{coat_name}_hoof", base_color=(0.16, 0.14, 0.12, 1), metallic=0.0, roughness=0.36,
        base_color_tex=tex.get("fur_base"), normal_tex=tex.get("fur_normal"))
    return mats


def export_animal(path, builder, spec, clips: Clips, texture_dir, palette,
                  anims=None, notes=None, wetness=0.0):
    """Write one animal GLB. Returns stats dict."""
    glb = GLB()
    tex = {}
    def add_tex(fname, wrap=None):
        if not fname:
            return None
        for cand in (fname, fname[:-4] + ".jpg"):
            p = os.path.join(texture_dir, cand)
            if os.path.exists(p):
                img = glb.add_image(p, cand)
                return glb.add_texture(img)
        return None
    coat = spec["coat"]
    tex["fur_base"] = add_tex(f"{coat}_basecolor.png")
    tex["fur_normal"] = add_tex(f"{coat}_normal.png")
    tex["fur_orm"] = add_tex(f"{coat}_orm.png")
    tex["eye"] = add_tex("eye_atlas.png")
    shell_png = None
    for cand in (f"{coat}_shell.png", f"{coat}_fur_shell.png"):
        if os.path.exists(os.path.join(texture_dir, cand)):
            shell_png = cand
            break
    tex["shell"] = add_tex(shell_png) if shell_png else None
    tex["bone_base"] = add_tex("antler_basecolor.png") if os.path.exists(
        os.path.join(texture_dir, "antler_basecolor.png")) else None
    tex["bone_normal"] = add_tex("antler_normal.png") if os.path.exists(
        os.path.join(texture_dir, "antler_normal.png")) else None
    mats = make_materials(glb, tex, palette, coat)
    # ---------------------------------------------------------------- nodes
    skel = builder.skel
    joint_nodes = []
    for i, bn in enumerate(skel.bones):
        n = {"name": bn.name}
        joint_nodes.append(len(glb.nodes))
        glb.nodes.append(n)
    offs = builder.rig.rest_offsets()
    for i, bn in enumerate(skel.bones):
        node = glb.nodes[joint_nodes[i]]
        node["translation"] = list(offs[i])
        if bn.parent >= 0:
            glb.nodes[joint_nodes[bn.parent]].setdefault("children", []).append(joint_nodes[i])
    from .mathx import m_from_qp, m_invert_rt, m_mul, m_to_column_major
    world = [None] * len(skel.bones)
    for i, bn in enumerate(skel.bones):
        m = m_from_qp((0, 0, 0, 1), offs[i])
        world[i] = m_mul(world[bn.parent], m) if bn.parent >= 0 else m
    ibm = [m_to_column_major(m_invert_rt(w)) for w in world]
    skin_idx = glb.add_skin(joint_nodes, ibm, skeleton=joint_nodes[builder.rig.root],
                            name=f"{spec['id']}_skin")
    root_joint_node = joint_nodes[builder.rig.root]
    mesh_nodes = []
    tris = 0
    for mat_name in builder.mb.order:
        g = builder.mb.groups[mat_name]
        if not g["idx"]:
            continue
        material = mats.get(mat_name)
        if material is None:
            material = Material(f"{coat}_{mat_name}", base_color=(0.8, 0.8, 0.8, 1))
        joints, weights = builder.skin[mat_name]
        mesh = Mesh(name=f"{spec['id']}_{mat_name}", positions=g["pos"], normals=g["nrm"],
                    uvs=g["uv"], color=g["col"], indices=g["idx"], material=material,
                    joints=joints, weights=weights)
        mesh.targets = []
        for (tname, deltas) in builder.morphs.get(mat_name, []):
            if len(deltas) < len(g["pos"]):
                deltas = list(deltas) + [(0.0, 0.0, 0.0)] * (len(g["pos"]) - len(deltas))
            mesh.targets.append((deltas,[(0.0, 0.0, 0.0)] * len(g["pos"])))
        mesh.target_names = [t[0] for t in builder.morphs.get(mat_name, [])]
        mi = glb.add_mesh(mesh)
        glb.nodes.append({"name": f"{spec['id']}_{mat_name}", "mesh": mi, "skin": skin_idx})
        glb.nodes[root_joint_node].setdefault("children", []).append(len(glb.nodes) - 1)
        mesh_nodes.append(len(glb.nodes) - 1)
        tris += len(g["idx"]) // 3
    # ------------------------------------------------------------ animations
    node_of = {bn.name: joint_nodes[i] for i, bn in enumerate(skel.bones)}
    anim_list = anims if anims is not None else build_all(clips)
    for a in anim_list:
        frames = a["frames"]
        times = [f[0] for f in frames]
        moving = set()
        for (_, local, trans) in frames:
            for i, q in enumerate(local):
                if abs(q[3]) < 0.999999:
                    moving.add(i)
            for bname in trans:
                if bname in skel.index:
                    moving.add(skel.index[bname])
        channels = []
        for i in sorted(moving):
            bn = skel.bones[i]
            vals = []
            for (_, local, trans) in frames:
                q = local[i]
                if q[3] < 0:
                    q = tuple(-c for c in q)
                vals.extend(q)
            channels.append(glb.anim_channel(node_of[bn.name], "rotation", times, vals, "VEC4"))
        for bname in sorted({t for (_, _, tr) in frames for t in tr}):
            if bname not in skel.index:
                continue
            i = skel.index[bname]
            bn = skel.bones[i]
            base = bn.head if bn.parent < 0 else tuple(
                bn.head[k] - skel.bones[bn.parent].head[k] for k in range(3))
            vals = []
            for (_, _, tr) in frames:
                d = tr.get(bname, (0, 0, 0))
                vals.extend((base[0] + d[0], base[1] + d[1], base[2] + d[2]))
            channels.append(glb.anim_channel(node_of[bname], "translation", times, vals, "VEC3"))
        glb.add_animation(a["name"], channels)
    # ----------------------------------------------------------------- extras
    # Ground speed each gait clip is authored for, in m/s. A foot travels one
    # stride per cycle while it is planted, so the travel per second is
    # stride / (duty * duration). The runtime moves the animal at exactly this
    # speed (or time-scales the clip by speed / value) and the feet stop
    # skating — this is the number that was missing.
    gait_speed = {}
    for a in anim_list:
        key = a["name"].lower()
        if key in GAITS and a.get("duration"):
            g = GAITS[key]
            gait_speed[a["name"]] = round(g["stride"] / (g["duty"] * a["duration"]), 3)
    meta = {
        "lgp_species": spec["id"],
        "lgp_name_cn": spec.get("cn", spec["id"]),
        "lgp_latin": spec.get("latin", ""),
        "lgp_scale_note": spec.get("scale_note", ""),
        "lgp_clips": ",".join(a["name"] for a in anim_list),
        "lgp_gait_speed": ",".join(f"{k}:{v}" for k, v in gait_speed.items()),
        "lgp_morphs": [t[0] for t in builder.morphs.get("fur", [])],
        "lgp_materials": sorted(set(builder.mb.order)),
        "lgp_shell_fur": True,
        "lgp_joints": len(skel.bones),
        "lgp_wetness_hint": wetness,
        "lgp_notes": notes or "",
    }
    glb.nodes[root_joint_node]["extras"] = meta
    total = glb.write(path)
    v = sum(len(builder.mb.groups[m]["pos"]) for m in builder.mb.order)
    return dict(path=path, bytes=total, tris=tris, verts=v, joints=len(skel.bones),
                clips=len(anim_list), materials=len(builder.mb.order))
