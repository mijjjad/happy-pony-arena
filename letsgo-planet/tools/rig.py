"""Skeleton + skinning + animation baking.

A skeleton is a list of joints with a parent index, a rest head position and
(for limbs) a rest direction. We skin every vertex with a small set of "capsule
contribution" weights: a vertex votes for a joint group when it is inside that
group's capsule, and every bone inside the group shares the vote by closeness
along the capsule axis. That keeps skinning smooth at joints without needing a
bone-heat solver.
"""
import math

from .mathx import (vadd, vsub, vmul, vdot, vlen, vnorm, clamp, q_axis_angle, q_mul,
                    q_rot, q_norm, m_from_qp, m_invert_rt, m_mul, m_to_column_major,
                    smoothstep)


class Bone:
    __slots__ = ("name", "parent", "head", "tail", "segment")

    def __init__(self, name, parent, head, tail=None, segment=None):
        self.name = name
        self.parent = parent
        self.head = tuple(head)
        self.tail = tuple(tail) if tail else None
        self.segment = segment      # optional (a, b) used for capsule weighting


class Skeleton:
    def __init__(self):
        self.bones = []
        self.index = {}

    def add(self, name, parent=None, head=(0, 0, 0), tail=None, segment=None):
        assert name not in self.index, name
        pi = -1 if parent is None else self.index[parent]
        self.bones.append(Bone(name, pi, head, tail, segment))
        self.index[name] = len(self.bones) - 1
        return self.index[name]

    def parent_of(self, name):
        return self.bones[self.index[name]].parent

    def chain(self):
        """Bones in creation order (parents are always created first)."""
        return list(range(len(self.bones)))


def point_segment_dist(p, a, b):
    ab = vsub(b, a)
    l2 = vdot(ab, ab)
    if l2 < 1e-12:
        return vlen(vsub(p, a)), 0.0
    t = clamp(vdot(vsub(p, a), ab) / l2, 0.0, 1.0)
    c = vadd(a, vmul(ab, t))
    return vlen(vsub(p, c)), t


def skin_vertices(skel, positions, groups, falloff=1.6):
    """groups: list of (name, [bone names], radius, a, b, feather)

    Returns (joints, weights): for each position, 4 joint indices and weights.
    """
    n = len(positions)
    joints = [[0, 0, 0, 0] for _ in range(n)]
    weights = [[0.0, 0.0, 0.0, 0.0] for _ in range(n)]
    # contributions per vertex per bone
    contrib = [dict() for _ in range(n)]
    for (gname, bone_names, radius, a, b, feather) in groups:
        idxs = [skel.index[bn] for bn in bone_names]
        for vi, p in enumerate(positions):
            d, t = point_segment_dist(p, a, b)
            if d > radius * falloff:
                continue
            # closeness along the capsule decides which bone gets the weight
            nbn = max(1, len(idxs))
            pos = t * (nbn - 1) if nbn > 1 else 0.0
            for k, bi in enumerate(idxs):
                if nbn == 1:
                    share = 1.0
                else:
                    share = max(0.0, 1.0 - abs(pos - k))
                if share <= 0:
                    continue
                inside = 1.0 if d <= radius else smoothstep(radius * falloff, radius, d)
                w = share * inside
                if w > 0:
                    contrib[vi][bi] = contrib[vi].get(bi, 0.0) + w
    # fallback: vertices outside every capsule take the nearest bone segment
    all_bones = list({bn for (_, names, *_r) in groups for bn in names})
    segs = []
    for bn in all_bones:
        b = skel.bones[skel.index[bn]]
        a0 = b.head
        b0 = b.tail if b.tail is not None else vadd(b.head, (0, 0.05, 0))
        segs.append((skel.index[bn], a0, b0))
    for vi in range(n):
        # drop bones the vertex cannot be influenced by (< 2% of its total weight)
        if len(contrib[vi]) > 1:
            tot0 = sum(contrib[vi].values())
            contrib[vi] = {k: v for k, v in contrib[vi].items() if v > tot0 * 0.02}
        if not contrib[vi]:
            p = positions[vi]
            best = None
            for (bi, a0, b0) in segs:
                d, t = point_segment_dist(p, a0, b0)
                if best is None or d < best[0]:
                    best = (d, bi)
            if best is not None:
                contrib[vi][best[1]] = 1.0
        items = sorted(contrib[vi].items(), key=lambda kv: -kv[1])[:4]
        tot = sum(w for _, w in items) or 1.0
        acc = 0.0
        for k, (bi, w) in enumerate(items):
            joints[vi][k] = bi
            if k == len(items) - 1:
                weights[vi][k] = max(0.0, 1.0 - acc)
            else:
                weights[vi][k] = w / tot
                acc += w / tot
    return joints, weights


# ------------------------------------------------------------------- animation
class Anim:
    """Keyed poses -> glTF animation. Channels are TRS per joint."""

    def __init__(self, name, fps=20):
        self.name = name
        self.fps = fps
        self.keys = []          # list of (time, {bone: (quat, trans)})
        self.root_motion = []   # list of (time, (x,y,z), yaw_rad)

    def add_key(self, t, pose, root=None):
        self.keys.append((t, pose))
        if root is not None:
            self.root_motion.append((t, root[0], root[1]))

    def sample_pose(self, t):
        ks = self.keys
        if t <= ks[0][0]:
            return ks[0][1]
        if t >= ks[-1][0]:
            return ks[-1][1]
        for i in range(len(ks) - 1):
            t0, p0 = ks[i]
            t1, p1 = ks[i + 1]
            if t0 <= t <= t1:
                a = (t - t0) / (t1 - t0) if t1 > t0 else 0.0
                out = {}
                for b, (q, tr) in p0.items():
                    q1, tr1 = p1.get(b, (q, tr))
                    # nlerp is fine at 20fps sampling
                    qq = tuple(q[k] + (q1[k] - q[k]) * a for k in range(4))
                    n = math.sqrt(sum(c * c for c in qq)) or 1.0
                    out[b] = (tuple(c / n for c in qq),
                              tuple(tr[k] + (tr1[k] - tr[k]) * a for k in range(3)))
                return out
        return ks[-1][1]

    def sample_root(self, t):
        rm = self.root_motion
        if not rm:
            return (0, 0, 0), 0.0
        if t <= rm[0][0]:
            return rm[0][1], rm[0][2]
        if t >= rm[-1][0]:
            return rm[-1][1], rm[-1][2]
        for i in range(len(rm) - 1):
            t0, p0, y0 = rm[i]
            t1, p1, y1 = rm[i + 1]
            if t0 <= t <= t1:
                a = (t - t0) / (t1 - t0) if t1 > t0 else 0.0
                return (tuple(p0[k] + (p1[k] - p0[k]) * a for k in range(3)),
                        y0 + (y1 - y0) * a)
        return rm[-1][1], rm[-1][2]
