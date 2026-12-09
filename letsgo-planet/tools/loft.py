"""Anatomy-aware lofting.

BodySweep sweeps the WHOLE animal — tail base -> croup -> back -> withers ->
neck crest -> skull -> muzzle -> nose — along one smooth spline, so there is no
visible seam at the neck. Each ring carries:
    w      half width (side to side)
    ht     half height above the spine
    hb     half height below the spine (belly / jaw)
    yoff   vertical offset of the cross-section centre from the spline
    exp    superellipse exponent (2 = ellipse, >2 = boxier/flatter sided)
    bowl   extra flattening of the belly line
That single curve of numbers is what makes a chest read as a chest, a croup
read as a croup and a muzzle read as a muzzle.
"""
import math

from .geom import grid_faces, grid_normals
from .mathx import (TAU, vadd, vsub, vmul, vdot, vcross, vlen, vnorm, clamp, lerp,
                    smoothstep, profile_radius)
from .layout import TORSO, HEAD, TAIL, LEGS, to_rect, around_v
from .geom import Spline, transport_frames


class RingProfile:
    """Keys: (s, w, ht, hb, yoff, exp[, bowl]) — s in 0..1.
    Monotone cubic (Fritsch–Carlson) per channel: smooth silhouette, no ripples
    at the keys, no overshoot into negative radii."""

    def __init__(self, keys):
        self.k = sorted(keys, key=lambda r: r[0])
        self.n = max(len(r) for r in self.k) - 1
        self.ks = [r[0] for r in self.k]
        self.vals = []
        for r in self.k:
            v = list(r[1:]) + [2.5] * (self.n - (len(r) - 1))
            self.vals.append(v)
        self.slopes = []          # slopes per channel per key
        for ch in range(self.n):
            y = [v[ch] for v in self.vals]
            xs = self.ks
            m = [0.0] * len(y)
            for i in range(len(y) - 1):
                dx = xs[i + 1] - xs[i]
                m[i] = (y[i + 1] - y[i]) / dx if dx > 0 else 0.0
            tang = [0.0] * len(y)
            tang[0] = m[0]
            tang[-1] = m[-1]
            for i in range(1, len(y) - 1):
                tang[i] = 0.0 if m[i - 1] * m[i] <= 0 else (m[i - 1] + m[i]) * 0.5
            for i in range(len(y) - 1):
                if abs(m[i]) < 1e-12:
                    tang[i] = tang[i + 1] = 0.0
                    continue
                a, b = tang[i] / m[i], tang[i + 1] / m[i]
                h = a * a + b * b
                if h > 9.0:
                    t = 3.0 / math.sqrt(h)
                    tang[i] = t * a * m[i]
                    tang[i + 1] = t * b * m[i]
            self.slopes.append(tang)

    def at(self, s):
        ks = self.ks
        if s <= ks[0]:
            return tuple(self.vals[0])
        if s >= ks[-1]:
            return tuple(self.vals[-1])
        lo = 0
        for i in range(len(ks) - 1):
            if ks[i] <= s <= ks[i + 1]:
                lo = i
                break
        h = ks[lo + 1] - ks[lo]
        t = (s - ks[lo]) / h if h > 1e-9 else 0.0
        t2, t3 = t * t, t * t * t
        h00 = 2 * t3 - 3 * t2 + 1
        h10 = t3 - 2 * t2 + t
        h01 = -2 * t3 + 3 * t2
        h11 = t3 - t2
        out = []
        for ch in range(self.n):
            y0 = self.vals[lo][ch]
            y1 = self.vals[lo + 1][ch]
            m0 = self.slopes[ch][lo] * h
            m1 = self.slopes[ch][lo + 1] * h
            out.append(max(0.0005, h00 * y0 + h10 * m0 + h01 * y1 + h11 * m1))
        return tuple(out)


def superellipse(a, w, ht, hb, exp):
    """Point on a superellipse cross-section, a=0 at top, pi at belly."""
    c, s = math.cos(a), math.sin(a)
    e = 2.0 / max(exp, 0.5)
    x = w * math.copysign(abs(s) ** e, s)
    y = (ht if c >= 0 else hb) * math.copysign(abs(c) ** e, c)
    return x, y


class BodySweep:
    def __init__(self, points, profile: RingProfile, segments=40, rings=90,
                 up=(0, 1, 0), band_fn=None):
        self.spline = Spline(points)
        self.profile = profile
        self.segments = segments
        self.rings = rings
        self.up = up
        self.band_fn = band_fn      # s -> 'body' | 'head' | 'neck'
        self.extra_charge = None    # fn(s, a, p) -> (dx, dy, dz) world offset

    def build(self):
        n, segs = self.rings, self.segments
        pts = [self.spline.sample(i / (n - 1)) for i in range(n)]
        frames = transport_frames(pts, self.up)
        al = [0.0]
        for i in range(1, n):
            al.append(al[-1] + vlen(vsub(pts[i], pts[i - 1])))
        total = al[-1] or 1.0
        P, UV = [], []
        for r in range(n):
            s = al[r] / total
            w, ht, hb, yoff, exp = self.profile.at(s)
            T, Nn, B = frames[r]
            band = self.band_fn(s) if self.band_fn else "body"
            for u in range(segs):
                a = u / segs * TAU
                x, y = superellipse(a, w, ht, hb, exp)
                base = vadd(vadd(pts[r], vmul(Nn, y + yoff)), vmul(B, x))
                if self.extra_charge:
                    base = vadd(base, self.extra_charge(s, a, base))
                P.append(base)
                vv = around_v(a)               # a=0 top -> v=1, a=pi belly -> v=0
                # band-aware v so the neck ruff region keeps continuity
                if band == "head":
                    uv = to_rect(u / segs, vv * 0.96 + 0.02, HEAD)
                else:
                    uv = to_rect(u / segs, vv * 0.96 + 0.02, TORSO)
                UV.append(uv)
        N = grid_normals(P, segs, n, wrap_u=True)
        F = grid_faces(segs, n, wrap_u=True)
        return P, N, UV, F


class Loft:
    """Limb / tail / ear / horn loft with per-ring radii and optional taper."""

    def __init__(self, points, radius_keys, segments=20, rings=28,
                 up=(0, 1, 0), exp=2.2, uv_rect=LEGS, along_v=True):
        self.spline = Spline(points)
        self.keys = sorted(radius_keys)     # (s, rx, rz)
        self.segments = segments
        self.rings = rings
        self.up = up
        self.exp = exp
        self.uv_rect = uv_rect
        self.along_v = along_v

    def radius(self, s):
        k = self.keys
        if s <= k[0][0]:
            return k[0][1], k[0][2] if len(k[0]) > 2 else k[0][1]
        if s >= k[-1][0]:
            return k[-1][1], k[-1][2] if len(k[-1]) > 2 else k[-1][1]
        for i in range(len(k) - 1):
            if k[i][0] <= s <= k[i + 1][0]:
                a, b = k[i], k[i + 1]
                t = (s - a[0]) / (b[0] - a[0]) if b[0] > a[0] else 0
                t = t * t * (3 - 2 * t)
                az = a[2] if len(a) > 2 else a[1]
                bz = b[2] if len(b) > 2 else b[1]
                return a[1] + (b[1] - a[1]) * t, az + (bz - az) * t
        return k[-1][1], k[-1][2] if len(k[-1]) > 2 else k[-1][1]

    def build(self, deform=None):
        n, segs = self.rings, self.segments
        pts = [self.spline.sample(i / (n - 1)) for i in range(n)]
        frames = transport_frames(pts, self.up)
        al = [0.0]
        for i in range(1, n):
            al.append(al[-1] + vlen(vsub(pts[i], pts[i - 1])))
        total = al[-1] or 1.0
        P, UV = [], []
        for r in range(n):
            s = al[r] / total
            rx, rz = self.radius(s)
            T, Nn, B = frames[r]
            for u in range(segs):
                a = u / segs * TAU
                x, y = superellipse(a, rx, rz, rz, self.exp)
                p = vadd(vadd(pts[r], vmul(Nn, y)), vmul(B, x))
                if deform:
                    p = vadd(p, deform(s, a, p))
                P.append(p)
                if self.along_v:
                    # s=0 at the hip, s=1 at the paw: atlas v runs the same way
                    UV.append(to_rect(u / segs, 0.04 + s * 0.92, self.uv_rect))
                else:
                    UV.append(to_rect(u / segs, around_v(a), self.uv_rect))
        N = grid_normals(P, segs, n, wrap_u=True)
        F = grid_faces(segs, n, wrap_u=True)
        return P, N, UV, F


def ellipsoid(segments, rings, center, radius, radial=None, rot=None):
    """Rotated generic ellipsoid (paws, sockets, clumps)."""
    P, UV = [], []
    for j in range(rings):
        phi = -math.pi / 2 + math.pi * j / (rings - 1)
        cy, cr = math.sin(phi), math.cos(phi)
        for i in range(segments):
            th = i / segments * TAU
            m = radial(th, phi) if radial else 1.0
            v = (math.cos(th) * cr * radius[0] * m,
                 cy * radius[1] * m,
                 math.sin(th) * cr * radius[2] * m)
            if rot:
                v = (sum(rot[0][k] * v[k] for k in range(3)),
                     sum(rot[1][k] * v[k] for k in range(3)),
                     sum(rot[2][k] * v[k] for k in range(3)))
            P.append((center[0] + v[0], center[1] + v[1], center[2] + v[2]))
            UV.append((i / segments, 1.0 - j / (rings - 1)))
    N = grid_normals(P, segments, rings, wrap_u=True)
    F = grid_faces(segments, rings, wrap_u=True)
    return P, N, UV, F
