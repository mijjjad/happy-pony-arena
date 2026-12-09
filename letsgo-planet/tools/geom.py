"""Procedural surface construction: lofts, blobs, plates and a mesh builder.

All animals are built from three primitives:
  * Tube  — a lofted surface swept along a Catmull-Rom spline, with per-ring
            anisotropic radii and optional silhouette shaping. Torsos, necks,
            limbs, tails, snouts, antlers, horns, strings.
  * Blob  — a deformed sphere with a radius field. Skulls, chests, paws, eyes,
            noses, hooves, foliage clumps.
  * Plate — a parametric quad grid (leaf blades, ears, bark strips).
Everything lands in a MeshBuilder that groups triangles per material and welds
normals so shading is smooth across seams.
"""
import math

from .mathx import (TAU, vadd, vsub, vmul, vmulv, vdot, vcross, vlen, vnorm, vlerp,
                    clamp, lerp, mix3, q_axis_angle, q_mul, q_rot, q_from_to,
                    profile_radius, smoothstep)


# --------------------------------------------------------------------- builder
class MeshBuilder:
    def __init__(self):
        self.groups = {}       # material_name -> dict of lists
        self.order = []
        self.morph_targets = []   # list of (name, {material: [dpos per vertex]})
        self.rigid = {}        # material -> matrix (applied at write time)

    def group(self, mat):
        if mat not in self.groups:
            self.groups[mat] = {"pos": [], "nrm": [], "uv": [], "col": [], "idx": []}
            self.order.append(mat)
        return self.groups[mat]

    def add(self, mat, positions, normals, uvs, colors, faces, flip=False):
        g = self.group(mat)
        base = len(g["pos"])
        g["pos"].extend(positions)
        g["nrm"].extend(normals)
        g["uv"].extend(uvs)
        g["col"].extend(colors)
        for tri in faces:
            if flip:
                g["idx"].extend((base + tri[0], base + tri[2], base + tri[1]))
            else:
                g["idx"].extend((base + tri[0], base + tri[1], base + tri[2]))
        return base

    def stats(self):
        v = sum(len(g["pos"]) for g in self.groups.values())
        t = sum(len(g["idx"]) // 3 for g in self.groups.values())
        return v, t


def _face_normal(p0, p1, p2):
    n = vcross(vsub(p1, p0), vsub(p2, p0))
    l = vlen(n)
    return (0.0, 0.0, 0.0) if l < 1e-12 else vmul(n, 1.0 / l)


# ------------------------------------------------------------------ smoothing
def grid_normals(P, NU, NV, wrap_u=True):
    """Area-weighted vertex normals for an NU x NV grid of points."""
    N = [(0.0, 0.0, 0.0)] * (NU * NV)
    acc = [[0.0, 0.0, 0.0] for _ in range(NU * NV)]
    for v in range(NV - 1):
        for u in range(NU - 1 if not wrap_u else NU):
            u0 = u
            u1 = (u + 1) % NU
            a = v * NU + u0
            b = v * NU + u1
            c = (v + 1) * NU + u1
            d = (v + 1) * NU + u0
            for (i0, i1, i2) in ((a, b, c), (a, c, d)):
                n = _face_normal(P[i0], P[i1], P[i2])
                for i in (i0, i1, i2):
                    acc[i][0] += n[0]
                    acc[i][1] += n[1]
                    acc[i][2] += n[2]
    out = []
    for a in acc:
        l = math.sqrt(a[0] ** 2 + a[1] ** 2 + a[2] ** 2)
        out.append((0.0, 1.0, 0.0) if l < 1e-12 else (a[0] / l, a[1] / l, a[2] / l))
    return out


def grid_faces(NU, NV, wrap_u=True):
    faces = []
    for v in range(NV - 1):
        for u in range(NU if wrap_u else NU - 1):
            u1 = (u + 1) % NU
            a = v * NU + u
            b = v * NU + u1
            c = (v + 1) * NU + u1
            d = (v + 1) * NU + u
            faces.append((a, b, c))
            faces.append((a, c, d))
    return faces


# ---------------------------------------------------------------------- curve
def catmull(p0, p1, p2, p3, t):
    t2 = t * t
    t3 = t2 * t
    return tuple(
        0.5 * ((2 * p1[i]) + (-p0[i] + p2[i]) * t +
               (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 +
               (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3)
        for i in range(3))


class Spline:
    def __init__(self, points, tension_points=None):
        self.pts = [tuple(p) for p in points]
        if tension_points:
            self.pts = tension_points

    def sample(self, t, closed=False):
        n = len(self.pts)
        if n == 1:
            return self.pts[0]
        if closed:
            ft = (t % 1.0) * n
            i = int(ft)
            return catmull(self.pts[(i - 1) % n], self.pts[i % n],
                           self.pts[(i + 1) % n], self.pts[(i + 2) % n], ft - i)
        ft = clamp(t, 0.0, 1.0) * (n - 1)
        i = min(int(ft), n - 2)
        p0 = self.pts[max(i - 1, 0)]
        p1 = self.pts[i]
        p2 = self.pts[i + 1]
        p3 = self.pts[min(i + 2, n - 1)]
        return catmull(p0, p1, p2, p3, ft - i)

    def resample(self, count, closed=False):
        return [self.sample(i / (count - 1) if not closed else i / count, closed)
                for i in range(count)]

    def arclengths(self, count=400, closed=False):
        pts = self.resample(count, closed)
        s = [0.0]
        for i in range(1, len(pts)):
            s.append(s[-1] + vlen(vsub(pts[i], pts[i - 1])))
        total = s[-1] if s else 0.0
        return [x / total if total else 0.0 for x in s], total


def transport_frames(pts, up=(0.0, 1.0, 0.0)):
    """Parallel-transport frames along a polyline; returns list of (T, N, B)."""
    n = len(pts)
    tangents = []
    for i in range(n):
        if i == 0:
            t = vsub(pts[1], pts[0])
        elif i == n - 1:
            t = vsub(pts[-1], pts[-2])
        else:
            t = vadd(vsub(pts[i + 1], pts[i]), vsub(pts[i], pts[i - 1]))
        tangents.append(vnorm(t))
    # initial normal: perpendicular to first tangent, close to 'up'
    t0 = tangents[0]
    ref = up if abs(vdot(t0, up)) < 0.95 else (1.0, 0.0, 0.0)
    nrm = vnorm(vsub(ref, vmul(t0, vdot(ref, t0))))
    frames = []
    prev_t = t0
    for i in range(n):
        t = tangents[i]
        q = q_from_to(prev_t, t)
        nrm = vnorm(q_rot(q, nrm))
        # re-orthogonalise
        nrm = vnorm(vsub(nrm, vmul(t, vdot(nrm, t))))
        b = vcross(t, nrm)
        frames.append((t, nrm, b))
        prev_t = t
    return frames


# ----------------------------------------------------------------------- tube
class Tube:
    """Loft a spline into a closed tube."""

    def __init__(self, points, profile, segments=24, rings=None, up=(0, 1, 0),
                 closed=False, cap_start=True, cap_end=True, uv_scale=(1.0, 1.0),
                 u_offset=0.0):
        self.spline = Spline(points)
        self.profile = sorted(profile)      # [(s, (ry, rz))]
        self.segments = segments
        self.rings = rings or max(10, int(len(points) * 5))
        self.up = up
        self.closed = closed
        self.cap_start = cap_start
        self.cap_end = cap_end
        self.uv_scale = uv_scale
        self.u_offset = u_offset

    def build(self, deform=None, s_range=(0.0, 1.0), u_range=(0.0, 1.0)):
        """deform(theta, s, pos_local, frame) -> local (dx, dy, dz) offset in frame space."""
        n = self.rings
        ts = [s_range[0] + (s_range[1] - s_range[0]) * (i / (n - 1) if not self.closed else i / n)
              for i in range(n)]
        pts = [self.spline.sample(t, self.closed) for t in ts]
        frames = transport_frames(pts, self.up)
        # arc lengths for radius lookup
        al = [0.0]
        for i in range(1, len(pts)):
            al.append(al[-1] + vlen(vsub(pts[i], pts[i - 1])))
        total = al[-1] or 1.0
        segs = self.segments
        P, UV = [], []
        for r in range(n):
            s = al[r] / total
            ry, rz = profile_radius(self.profile, s, (0.01, 0.01))
            T, Nn, B = frames[r]
            for u in range(segs):
                a = u / segs * TAU
                uu = self.u_offset + (u / segs) * (u_range[1] - u_range[0]) + u_range[0]
                ca, sa = math.cos(a), math.sin(a)
                ox, oy = ry * ca, rz * sa
                off = (0.0, 0.0, 0.0)
                if deform:
                    off = deform(a, s, (ox, oy), (T, Nn, B))
                p = vadd(pts[r], vadd(vmul(Nn, oy + off[1]), vmul(B, ox + off[2])))
                p = vadd(p, vadd(vmul(T, off[0]), (0.0, 0.0, 0.0)))
                P.append(p)
                UV.append((uu * self.uv_scale[0], s * self.uv_scale[1]))
        N = grid_normals(P, segs, n, wrap_u=True)
        faces = grid_faces(segs, n, wrap_u=True)
        return P, N, UV, faces


def tube_caps(P, N, UV, rings, segments, profile, spline, up, closed=False,
              cap_start=True, cap_end=True):
    pass  # caps are handled by letting the profile taper to ~0


# ----------------------------------------------------------------------- blob
def blob(segments=24, rings=16, radius=(1.0, 1.0, 1.0), center=(0, 0, 0),
         radial=None, squash=None):
    """Deformed ellipsoid. radial(theta, phi) -> multiplier, phi from -pi/2..pi/2."""
    P, UV = [], []
    for r in range(rings):
        v = (r + 0.5) / rings if False else r / (rings - 1)
        phi = -math.pi / 2 + math.pi * v
        cy = math.sin(phi)
        cr = math.cos(phi)
        for u in range(segments):
            th = u / segments * TAU
            m = 1.0
            if radial:
                m = radial(th, phi)
            x = math.cos(th) * cr * radius[0] * m
            y = cy * radius[1] * m
            z = math.sin(th) * cr * radius[2] * m
            if squash:
                x, y, z = squash(x, y, z, th, phi)
            P.append((center[0] + x, center[1] + y, center[2] + z))
            UV.append((u / segments, 1.0 - v))
    # poles: collapse first and last ring to a single averaged point? keep simple
    N = grid_normals(P, segments, rings, wrap_u=True)
    faces = grid_faces(segments, rings, wrap_u=True)
    return P, N, UV, faces


def plate(nu, nv, fn, uv_scale=(1, 1)):
    """Parametric quad patch. fn(u,v) -> (pos, normal_hint or None)."""
    P, UV, hints = [], [], []
    for j in range(nv):
        v = j / (nv - 1)
        for i in range(nu):
            u = i / (nu - 1)
            p, h = fn(u, v)
            P.append(p)
            UV.append((u * uv_scale[0], v * uv_scale[1]))
            hints.append(h)
    N = grid_normals(P, nu, nv, wrap_u=False)
    if any(h is not None for h in hints):
        N = [vnorm(h) if h is not None else n for h, n in zip(hints, N)]
    faces = grid_faces(nu, nv, wrap_u=False)
    # orient faces along normals
    return P, N, UV, faces


# --------------------------------------------------------------- atlas helpers
from .layout import TORSO, HEAD, TAIL, LEGS, to_rect, around_v


def tube_uv(segs, rings, rect, t0, t1, theta_top=math.pi / 2, v_env=None):
    """UVs for a Tube: U around the body, V up the body (belly -> spine)."""
    UV = []
    for r in range(rings):
        s = r / (rings - 1)
        sv = s if v_env is None else v_env(s)
        for u in range(segs):
            a = u / segs * TAU
            th = a - theta_top          # 0 at top
            vv = around_v(th)
            vv = vv * 0.82 + sv * 0.18
            UV.append(to_rect((u / segs) * 0.9 + 0.05, vv, rect))
    return UV


def blob_uv(P, rect, center, up=(0, 1, 0), v_bias=0.0):
    """Spherical UVs around a blob so the head/coat gradients line up."""
    c = center
    out = []
    for p in P:
        d = (p[0] - c[0], p[1] - c[1], p[2] - c[2])
        l = math.sqrt(d[0] ** 2 + d[1] ** 2 + d[2] ** 2) or 1.0
        u = (math.atan2(d[2], d[0]) / TAU) % 1.0
        v = 0.5 + (d[1] / l) * 0.5
        v = min(1.0, max(0.0, v * 0.8 + 0.1 + v_bias))
        out.append(to_rect(u, v, rect))
    return out


def tube_positions(spline_pts, profile, segments, rings, up=(0, 1, 0),
                   s_range=(0.0, 1.0), closed=False):
    """Same geometry as Tube.build but without UV/normals — for rig maths."""
    t = Tube(spline_pts, profile, segments, rings, up, closed)
    P, N, UV, F = t.build()
    return P
