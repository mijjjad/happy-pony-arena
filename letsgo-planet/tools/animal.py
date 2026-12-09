"""Animal assembly: lobes, fur cards, rig, IK gaits, expressions, export.

Design notes
------------
* The body is ONE continuous sweep (tail base -> nose). Muscle groups and fat
  reserves are Gaussian "lobes" that push vertices along their radial direction,
  so the silhouette reads as shoulder / haunch / ribs instead of a tube.
* Limbs are separate lofts, positioned so their tops sit inside the torso.
* Fur volume: in addition to the normal-mapped coat, every animal carries a
  shell-fur layer (alpha-tested cards) around the neck, chest, belly, tail and
  cheeks — the places real canids/ursids/deer carry visible long hair.
* Rig: every bone's rest local rotation is identity, so a pose is a dict of
  WORLD rotation deltas per bone. Legs are solved with two-bone IK against a
  gait-authored foot target. That keeps animation authoring readable.
"""
import math

from .geom import MeshBuilder, grid_normals
from .layout import TORSO, HEAD, TAIL, LEGS, to_rect
from .mathx import (TAU, vadd, vsub, vmul, vdot, vcross, vlen, vnorm, vlerp, clamp,
                    lerp, smoothstep, q_axis_angle, q_mul, q_rot, q_from_to, q_norm,
                    q_slerp, m_from_qp, m_invert_rt, m_to_column_major)
from .rig import Skeleton, skin_vertices


def q_conj(q):
    return (-q[0], -q[1], -q[2], q[3])


def q_ang(q):
    return 2 * math.acos(max(-1.0, min(1.0, q[3])))


def q_relax(q, max_deg):
    """Clamp a rotation's angle (keeps animation authored values honest)."""
    a = q_ang(q)
    lim = math.radians(max_deg)
    if a <= lim:
        return q
    t = lim / a
    return q_norm((q[0] * t, q[1] * t, q[2] * t, max(-1.0, min(1.0, math.cos(math.radians(max_deg) / 2)))))


# ---------------------------------------------------------------- displacement
def apply_lobes(P, rings, segs, spine_pts, lobes):
    """Push vertices radially by Gaussian muscle/fat lobes.

    lobes: [(center_xyz, radius_xyz, amount, axis)] with axis in
    {'radial','up','side','fwd','back'}.
    """
    out = list(P)
    n = len(P)
    for r in range(rings):
        cp = spine_pts[r]
        for u in range(segs):
            i = r * segs + u
            p = out[i]
            d = vsub(p, cp)
            rad = vnorm(d)
            acc = [0.0, 0.0, 0.0]
            for (c, rr, amt, axis) in lobes:
                dx = (p[0] - c[0]) / rr[0]
                dy = (p[1] - c[1]) / rr[1]
                dz = (p[2] - c[2]) / rr[2]
                g = math.exp(-(dx * dx + dy * dy + dz * dz) * 1.6)
                if g < 0.004:
                    continue
                if axis == "up":
                    dvec = (0.0, 1.0, 0.0)
                elif axis == "side":
                    dvec = (math.copysign(1.0, p[0]) if abs(p[0]) > 1e-5 else 0.0, 0.0, 0.0)
                elif axis == "fwd":
                    dvec = (0.0, 0.0, -1.0)
                elif axis == "back":
                    dvec = (0.0, 0.0, 1.0)
                elif axis == "down":
                    dvec = (0.0, -1.0, 0.0)
                else:
                    dvec = rad
                acc[0] += dvec[0] * amt * g
                acc[1] += dvec[1] * amt * g
                acc[2] += dvec[2] * amt * g
            out[i] = (p[0] + acc[0], p[1] + acc[1], p[2] + acc[2])
    return out


# ------------------------------------------------------------------ fur cards
FUR_CARD_REC = 3


def fur_cards(mb, mat_fur, mat_card, clusters, tex_rect, alpha_tex_uv=None, seed=1,
              segments=5, length=0.11, width=0.05, curl=0.55, density=9):
    """Shell-fur tufts: swept tapered cards, alpha-masked, double sided.

    clusters: [(center, normal, radius, dir_bias, count)] — tufts are scattered
    on the tangent plane and combed along dir_bias.
    """
    import random
    rnd = random.Random(seed)
    for (center, nrm, radius, bias, count) in clusters:
        nrm = vnorm(nrm)
        # tangent basis
        ref = (0, 1, 0) if abs(vdot(nrm, (0, 1, 0))) < 0.9 else (0, 0, 1)
        t1 = vnorm(vcross(nrm, ref))
        t2 = vnorm(vcross(nrm, t1))
        for _ in range(count):
            r = radius * math.sqrt(rnd.random())
            ang = rnd.random() * TAU
            pos = vadd(center, vadd(vmul(t1, math.cos(ang) * r), vmul(t2, math.sin(ang) * r)))
            comb = vnorm(vadd(vmul(bias, 1.0), vadd(vmul(t1, rnd.uniform(-0.5, 0.5)),
                                                   vmul(t2, rnd.uniform(-0.5, 0.5)))))
            length_l = length * rnd.uniform(0.7, 1.3)
            width_l = width * rnd.uniform(0.8, 1.3)
            # a curved strand: root -> tip with droop/curl
            tip = vadd(pos, vmul(comb, length_l))
            mid = vadd(vadd(pos, vmul(comb, length_l * 0.5)), vmul(nrm, curl * length_l * 0.35))
            pts = [pos, mid, tip]
            P, U, F = _card_strip(pts, width_l, nrm)
            N = grid_normals(P, 2, segments, wrap_u=False)
            cols = [(0.86, 0.86, 0.86, 1.0)] * len(P)
            mb.add(mat_card, P, N, U, cols, F)
    return mb


def _card_strip(pts, width, nrm, segments=5):
    """Quad strip along a polyline with soft tip; UV maps onto the fur alpha strip."""
    from .geom import Spline
    sp = Spline(pts)
    P, U = [], []
    for i in range(segments):
        t = i / (segments - 1)
        c = sp.sample(t)
        # tangent
        c2 = sp.sample(min(1.0, t + 0.02))
        tan = vnorm(vsub(c2, c)) if vlen(vsub(c2, c)) > 1e-6 else (0, 1, 0)
        side = vnorm(vcross(tan, nrm))
        w = width * (1.0 - t ** 1.6)
        for k in (-1, 1):
            P.append(vadd(c, vmul(side, w * 0.5 * k)))
            U.append((0.5 + 0.5 * k * 0.98, t))
    faces = []
    for i in range(segments - 1):
        a = i * 2
        faces.append((a, a + 1, a + 3))
        faces.append((a, a + 3, a + 2))
    return P, U, faces


# ------------------------------------------------------------------------ rig
class Rig:
    """Skeleton + rest pose + pose evaluation. Bones list ordered, parents first."""

    def __init__(self, skel: Skeleton):
        self.skel = skel
        self.rest_head = [b.head for b in skel.bones]
        self.children = [[] for _ in skel.bones]
        self.root = None
        for i, b in enumerate(skel.bones):
            if b.parent >= 0:
                self.children[b.parent].append(i)
            else:
                self.root = i
        # rest direction for limbs
        self.rest_dir = []
        for b in skel.bones:
            if b.tail is not None and vlen(vsub(b.tail, b.head)) > 1e-6:
                self.rest_dir.append(vnorm(vsub(b.tail, b.head)))
            else:
                self.rest_dir.append((0.0, 1.0, 0.0))

    def chain_to(self, name):
        out = []
        i = self.skel.index[name]
        while i >= 0:
            out.append(i)
            i = self.skel.bones[i].parent
        return list(reversed(out))

    def local_rotations(self, world_q):
        """world_q: dict bone->quat delta (relative to rest, world space).
        Returns per-bone local quaternions."""
        n = len(self.skel.bones)
        out = [(0.0, 0.0, 0.0, 1.0)] * n
        gw = [(0.0, 0.0, 0.0, 1.0)] * n
        for i, b in enumerate(self.skel.bones):
            wq = world_q.get(b.name, (0.0, 0.0, 0.0, 1.0))
            gw[i] = wq
            if b.parent >= 0:
                out[i] = q_norm(q_mul(q_conj(gw[b.parent]), wq))
            else:
                out[i] = wq
        return out

    def rest_offsets(self):
        out = []
        for b in self.skel.bones:
            if b.parent >= 0:
                out.append(vsub(b.head, self.skel.bones[b.parent].head))
            else:
                out.append(b.head)
        return out

    # ------------------------------------------------------------------- IK
    def solve_leg(self, world_q, upper, lower, foot_target, hint=(0, 0, -1),
                  foot_bone=None, foot_yaw=0.0):
        """Two-bone IK in the leg plane, expressed as world rotation deltas."""
        iu, il = self.skel.index[upper], self.skel.index[lower]
        hip = self.rest_head[iu]
        L1 = vlen(vsub(self.rest_head[il], hip))
        L2 = vlen(vsub(self.skel.bones[il].tail or self.rest_head[il], self.rest_head[il]))
        target = foot_target
        d = vlen(vsub(target, hip))
        d = clamp(d, max(0.05, abs(L1 - L2) + 0.02), (L1 + L2) * 0.995)
        # aim direction
        aim = vnorm(vsub(target, hip))
        # normal of the leg plane: side axis X mostly
        plane_n = (1.0, 0.0, 0.0)
        # solve elbow angle by cosine rule
        cosA = clamp((L1 * L1 + d * d - L2 * L2) / (2 * L1 * d), -1, 1)
        A = math.acos(cosA)
        # knee bends backwards for hind legs, forwards for forelegs
        bend = -1.0
        if "shin" in lower or "hind" in lower:
            bend = 1.0
        # rotate aim around plane normal by A with the correct sense
        axis = vcross(aim, hint)
        if vlen(axis) < 1e-5:
            axis = plane_n
        axis = vnorm(axis)
        dir1 = vnorm(q_rot(q_axis_angle(axis, A * bend), aim))
        elbow = vadd(hip, vmul(dir1, L1))
        dir2 = vnorm(vsub(target, elbow))
        q1 = q_from_to(self.rest_dir[iu], dir1)
        q2 = q_from_to(self.rest_dir[il], dir2)
        world_q[upper] = q1
        world_q[lower] = q2
        if foot_bone:
            world_q[foot_bone] = q_mul(q2, q_axis_angle((1, 0, 0), foot_yaw))
        return world_q


# ------------------------------------------------------------------- morphs
def build_morph_targets(P, rings, segs, spine_pts, kind):
    """Body shape blendshapes used by the game simulation:
    'fat'    — feeding route: belly and haunch fat reserve
    'thin'   — starvation: ribs and hip bones show, belly tucks up
    'pant'   — chest expansion (heat stress / exhaustion)
    'flank'  — alert: flank muscle tense, belly tucked
    """
    d = [(0.0, 0.0, 0.0)] * len(P)
    out = []
    for r in range(rings):
        s = r / (rings - 1)
        cp = spine_pts[r]
        body_w = smoothstep(0.08, 0.22, s) * (1 - smoothstep(0.42, 0.52, s))
        for u in range(segs):
            i = r * segs + u
            p = P[i]
            rad = vnorm(vsub(p, cp))
            below = clamp(-rad[1], 0, 1)
            side = abs(rad[0])
            if kind == "fat":
                amt = body_w * (0.022 * below + 0.012 * side)
                vec = (rad[0] * amt * 1.2, -amt, rad[2] * amt * 0.8)
            elif kind == "thin":
                amt = body_w
                vec = (0.0, amt * (0.022 * below - 0.004), 0.0)
            elif kind == "pant":
                chest = smoothstep(0.26, 0.34, s) * (1 - smoothstep(0.43, 0.5, s))
                vec = (rad[0] * 0.014 * chest, rad[1] * 0.014 * chest, rad[2] * 0.014 * chest)
            else:  # flank
                amt = smoothstep(0.12, 0.2, s) * (1 - smoothstep(0.34, 0.44, s))
                vec = (rad[0] * 0.008 * amt, amt * 0.010 * below, 0.0)
            out.append(vec)
    return out


# ------------------------------------------------------------------ export
def export_animal(glb, mb, rig: Rig, skin_data, materials, anims, morphs,
                  name, extras=None, shell=None):
    """Write the animal into the GLB. Returns dict of stats."""
    skel = rig.skel
    # joints: one node per bone, parented in order
    joint_nodes = []
    for i, b in enumerate(skel.bones):
        n = glb.add_node(Node_joint(b.name, skin=0 if i == 0 else None))
        joint_nodes.append(n)
    # parenting + rest transforms
    offs = rig.rest_offsets()
    for i, b in enumerate(skel.bones):
        node = glb.nodes[joint_nodes[i]]
        node["translation"] = list(offs[i])
        if b.parent >= 0:
            glb.nodes[joint_nodes[b.parent]].setdefault("children", []).append(joint_nodes[i])
    # inverse bind matrices
    world = [None] * len(skel.bones)
    for i, b in enumerate(skel.bones):
        par = b.parent
        m = m_from_qp((0, 0, 0, 1), offs[i])
        world[i] = m_mul(world[par], m) if par >= 0 else m
    ibm = [m_to_column_major(m_invert_rt(w)) for w in world]
    skin_idx = glb.add_skin(joint_nodes, ibm, skeleton=joint_nodes[rig.root], name=name + "_skin")
    glb.nodes[joint_nodes[rig.root]]["skin"] = None
    # meshes
    mesh_nodes = []
    tris = 0
    verts = 0
    for mat_name in mb.order:
        g = mb.groups[mat_name]
        if not g["idx"]:
            continue
        joints, weights = skin_data[mat_name]
        mesh = Mesh_(name=f"{name}_{mat_name}", positions=g["pos"], normals=g["nrm"],
                     uvs=g["uv"], color=g["col"], indices=g["idx"],
                     material=materials.get(mat_name),
                     joints=joints, weights=weights,
                     targets=[(morphs[mat_name][0], [(0, 0, 0)] * len(g["pos"]))] if False else None)
        mesh.targets = []
        for (tname, deltas) in morphs.get(mat_name, []):
            mesh.targets.append((deltas, [(0.0, 0.0, 0.0)] * len(g["pos"])))
        mesh.target_names = [t[0] for t in morphs.get(mat_name, [])]
        mi = glb.add_mesh(mesh)
        node = {"name": f"{name}_{mat_name}", "mesh": mi, "skin": skin_idx}
        glb.nodes.append(node)
        mesh_nodes.append(len(glb.nodes) - 1)
        tris += len(g["idx"]) // 3
        verts += len(g["pos"])
    # parent mesh nodes under root joint
    root_node = joint_nodes[rig.root]
    for mn in mesh_nodes:
        glb.nodes[root_node].setdefault("children", []).append(mn)
    # animations
    for anim in anims:
        glb.add_animation(anim["name"], anim["channels"], anim["samplers"])
    glb.nodes[root_node].setdefault("extras", {})
    glb.nodes[root_node]["extras"].update(extras or {})
    return dict(verts=verts, tris=tris, bones=len(skel.bones), meshes=len(mesh_nodes),
                animations=len(anims))
