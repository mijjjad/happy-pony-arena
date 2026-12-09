"""Gait, pose and expression authoring -> glTF animation sampling.

The animal rig uses world-space rotation deltas. A pose is:

    { bone_name: (axis, degrees) }        # additive world rotation

Gaits are procedural: a phase-driven cyclical pose using the physics of lateral
sequence walking / trotting / galloping, with body bob, spine flex, head
stabilisation and tail carriage. Foot targets are IK-solved, so feet stay on the
ground plane instead of sliding through it.

Named clips for wolf and deer follow real ethology:
  idle / alert / graze / stalk / approach / trot / gallop / bite / feed /
  paw_ground / howl / threat / flee / rest / look_around / sniff /
  ear_perk / lower_head / death / drag
"""
import math

from .mathx import (TAU, vadd, vsub, vmul, vdot, vcross, vlen, vnorm, vlerp, clamp,
                    lerp, smoothstep, q_axis_angle, q_mul, q_rot, q_norm, q_slerp)
from .animal import Rig


def rot(axis, deg):
    return q_axis_angle(axis, math.radians(deg))


def compose(*pairs):
    """compose([((0,1,0), 10), ((1,0,0), -5)]) — applied left to right."""
    q = (0.0, 0.0, 0.0, 1.0)
    for axis, deg in pairs:
        q = q_mul(rot(axis, deg), q)
    return q


class Animator:
    def __init__(self, rig: Rig, spec):
        self.rig = rig
        self.spec = spec

    # ---------------------------------------------------------------- helpers
    def base_pose(self):
        return {}

    def solve(self, world_q, feet, body_y=0.0, root_z=0.0):
        """feet: dict 'FL','FR','HL','HR' -> (x,y,z) targets."""
        legs = {
            "FL": ("upperarm_L", "forearm_L", "forepaw_L"),
            "FR": ("upperarm_R", "forearm_R", "forepaw_R"),
            "HL": ("thigh_L", "shin_L", "hindpaw_L"),
            "HR": ("thigh_R", "shin_R", "hindpaw_R"),
        }
        for k, (u, l, f) in legs.items():
            tgt = feet.get(k)
            if tgt is None:
                continue
            self.rig.solve_leg(world_q, u, l, tgt, foot_bone=f)
        return world_q

    def rest_feet(self):
        s = self.spec
        f = s["fore_leg"]; h = s["hind_leg"]
        return {
            "FL": (f["bone_pts"][-1][0], 0.0, f["bone_pts"][-1][2]),
            "FR": (-f["bone_pts"][-1][0], 0.0, f["bone_pts"][-1][2]),
            "HL": (h["bone_pts"][-1][0], 0.0, h["bone_pts"][-1][2]),
            "HR": (-h["bone_pts"][-1][0], 0.0, h["bone_pts"][-1][2]),
        }

    # ------------------------------------------------------------------ gaits
    def gait_pose(self, t, kind, speed=1.0):
        """Returns (world_q, feet dict, body offset)."""
        s = self.spec
        g = GAITS[kind]
        wq = {}
        # ---- spine undulation & body bob
        ph = t * TAU
        bob = math.sin(ph * 2) * g["bob"] * speed
        sway = math.sin(ph) * g["sway"] * speed
        spine = sin_deg(ph, g["spine"], speed)
        wq["pelvis"] = compose(((0, 0, 1), sway), ((1, 0, 0), spine * 0.6))
        wq["spine_01"] = compose(((1, 0, 0), spine))
        wq["spine_02"] = compose(((1, 0, 0), spine * 0.8))
        wq["chest"] = compose(((1, 0, 0), -spine * 0.4), ((0, 0, 1), -sway * 0.5))
        wq["neck_01"] = compose(((1, 0, 0), -spine * 0.8 + g["neck_pump"] * math.sin(ph * 2) * speed))
        wq["neck_02"] = compose(((1, 0, 0), g["head_bob"] * math.sin(ph * 2 + 0.6) * speed))
        wq["head"] = compose(((1, 0, 0), -g["head_bob"] * math.sin(ph * 2 + 0.3) * speed))
        tail_w = g["tail"] * speed
        for i, bn in enumerate(("tail_01", "tail_02", "tail_03", "tail_04")):
            wq[bn] = compose(((0, 0, 1), math.sin(ph * 2 + i * 0.7) * tail_w),
                             ((1, 0, 0), -g["tail_lift"] * (0.4 if i == 0 else 0.15)))
        # ---- feet cycle
        feet = self.rest_feet()
        stride = g["stride"] * speed
        lift = g["lift"] * speed
        yaw_off = 0.0
        for leg_key, off in g["phase"].items():
            p = (t + off) % 1.0
            duty = g["duty"]
            if p < duty:
                # stance: foot slides backwards relative to body
                u = p / duty
                z = lerp(stride * 0.5, -stride * 0.5, u)
                y = 0.0
            else:
                u = (p - duty) / (1 - duty)
                y = math.sin(u * math.pi) * lift
                z = lerp(-stride * 0.5, stride * 0.5, smoothstep(0, 1, u))
            key = leg_key
            x0, _, z0 = feet[key]
            feet[key] = (x0, y, z0 + z)
        # root body offset
        root = (0.0, bob, 0.0)
        if g.get("body_pitch"):
            wq["root"] = rot((1, 0, 0), g["body_pitch"] * math.sin(ph * 2) * speed)
        return wq, feet, root, bob

    # ------------------------------------------------------------- clip baking
    def bake(self, name, duration, fps, pose_fn, root_motion=None, loop=True):
        """pose_fn(t01) -> (world_q, feet, body_offset, extra_translations)."""
        n = max(2, int(round(duration * fps)))
        times = [duration * i / (n - 1) for i in range(n)]
        frames = []
        for tm in times:
            t01 = tm / duration
            wq, feet, body, extra = pose_fn(t01)
            wq = dict(wq)
            self.solve(wq, feet)
            local = self.rig.local_rotations(wq)
            trans = dict(extra or {})
            if body:
                trans["root"] = tuple(trans.get("root", (0, 0, 0))[k] + body[k] for k in range(3))
            frames.append((tm, local, trans))
        return frames

    def to_gltf(self, glb, node_index_of_bone, name, frames, root_node=None,
                root_motion=None, fps=30):
        """Write sampled TRS channels for every bone that actually moves."""
        skel = self.rig.skel
        n = len(skel.bones)
        times = [f[0] for f in frames]
        moving = set()
        for (_, local, trans) in frames:
            for i, q in enumerate(local):
                if abs(q[3]) < 0.999999:
                    moving.add(i)
            for bname in trans:
                if bname in skel.index:
                    moving.add(skel.index[bname])
        for i in sorted(moving):
            b = skel.bones[i]
            node = node_index_of_bone[b.name]
            tr_vals = []
            for (_, local, trans) in frames:
                q = q_norm(local[i])
                if q[3] < 0:
                    q = tuple(-c for c in q)
                tr_vals.extend(q)
            glb.anim_channel(node, "rotation", times, tr_vals, "VEC4")
        # translation channels (body bob, jaw drift etc.)
        for bname in {t for (_, _, tr) in frames for t in tr}:
            if bname not in skel.index:
                continue
            i = skel.index[bname]
            node = node_index_of_bone[bname]
            base = self.rig.skel.bones[i].head if self.rig.skel.bones[i].parent < 0 else \
                vsub(self.rig.skel.bones[i].head, self.rig.skel.bones[self.rig.skel.bones[i].parent].head)
            vals = []
            for (_, _, tr) in frames:
                d = tr.get(bname, (0, 0, 0))
                vals.extend((base[0] + d[0], base[1] + d[1], base[2] + d[2]))
            glb.anim_channel(node, "translation", times, vals, "VEC3")
        # root motion channel if present
        if root_motion:
            node = node_index_of_bone[skel.bones[self.rig.root].name]
            vals = []
            for (tm, pos, yaw) in root_motion:
                vals.extend(pos)
            rt = [r[0] for r in root_motion]
            glb.anim_channel(node, "translation", rt, vals, "VEC3")


def sin_deg(ph, amp, speed=1.0):
    return math.sin(ph) * amp * speed


# ---------------------------------------------------------------------- gaits
GAITS = {
    # lateral-sequence walk: LH, LF, RH, RF (offsets 0, .25, .5, .75)
    "walk": dict(stride=0.34, lift=0.075, duty=0.62, bob=0.004, sway=1.2,
                 spine=1.2, neck_pump=1.0, head_bob=1.4, tail=4.0, tail_lift=18.0,
                 phase={"FL": 0.25, "FR": 0.75, "HL": 0.0, "HR": 0.5}),
    "trot": dict(stride=0.62, lift=0.14, duty=0.46, bob=0.011, sway=0.6,
                 spine=1.8, neck_pump=2.0, head_bob=2.6, tail=6.0, tail_lift=25.0,
                 phase={"FL": 0.0, "FR": 0.5, "HL": 0.5, "HR": 0.0}),
    # rotary gallop: LH, RH, LF, RF with a gathered suspension
    "gallop": dict(stride=1.55, lift=0.25, duty=0.30, bob=0.030, sway=0.4,
                   spine=4.5, neck_pump=4.0, head_bob=5.0, tail=8.0, tail_lift=42.0,
                   body_pitch=1.6,
                   phase={"FL": 0.55, "FR": 0.62, "HL": 0.10, "HR": 0.22}),
    # stalking: slow, crouched, paws placed one at a time
    "stalk": dict(stride=0.24, lift=0.055, duty=0.70, bob=0.002, sway=0.9,
                  spine=0.8, neck_pump=0.4, head_bob=0.8, tail=2.0, tail_lift=8.0,
                  phase={"FL": 0.25, "FR": 0.75, "HL": 0.0, "HR": 0.5}),
    # canter (deer fleeing, slightly slower than gallop)
    "canter": dict(stride=1.15, lift=0.20, duty=0.38, bob=0.022, sway=0.3,
                   spine=3.0, neck_pump=3.0, head_bob=3.5, tail=5.0, tail_lift=55.0,
                   body_pitch=1.1,
                   phase={"FL": 0.58, "FR": 0.70, "HL": 0.08, "HR": 0.30}),
}
