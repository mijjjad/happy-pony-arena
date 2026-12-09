"""Scene assembly: drop props onto the playable basin and render stills.

This is the layout tool the designers use to check that a state of the world
looks right before it goes into Unity: it samples the real basin heightfield,
scatters props with the placement rules from props_registry, and renders a wide
view with the same rasterizer that previews the animals.
"""
import math
import random

import numpy as np

from .mathx import vadd
from .planet.tri_planet import Planet


class BasinMap:
    """Local terrain of the playable tile: x east, y up, z south (as exported)."""

    def __init__(self, planet=None, radius_deg=16.0, res=257):
        self.p = planet or Planet(150.0, 7)
        c = self.p.LANDMARKS["basin"]
        c = np.asarray(c, float)
        c /= np.linalg.norm(c)
        self.c = c
        self.east = np.cross(np.array([0.0, 1.0, 0.0]), c)
        self.east /= np.linalg.norm(self.east)
        self.north = np.cross(c, self.east)
        self.half = math.tan(math.radians(radius_deg)) * self.p.R
        self.res = res
        xs = np.linspace(-self.half, self.half, res)
        X, Y = np.meshgrid(xs, xs)
        D = (c[None, None, :] * self.p.R
             + self.east[None, None, :] * X[..., None]
             + self.north[None, None, :] * Y[..., None])
        D /= np.linalg.norm(D, axis=-1, keepdims=True)
        H = self.p.height(D)
        self.H = H - H.mean()
        self.xs = xs
        self.step = xs[1] - xs[0]

    def height(self, x, z):
        """Height at local (x east, z south) — z south is -north."""
        i = (x + self.half) / self.step
        j = (-z + self.half) / self.step
        i = float(np.clip(i, 0, self.res - 2))
        j = float(np.clip(j, 0, self.res - 2))
        i0, j0 = int(i), int(j)
        fi, fj = i - i0, j - j0
        h = self.H
        return float((h[j0, i0] * (1 - fi) * (1 - fj) + h[j0, i0 + 1] * fi * (1 - fj)
                      + h[j0 + 1, i0] * (1 - fi) * fj + h[j0 + 1, i0 + 1] * fi * fj))

    def slope(self, x, z):
        d = 0.5
        hx = self.height(x + d, z) - self.height(x - d, z)
        hz = self.height(x, z + d) - self.height(x, z - d)
        return math.hypot(hx, hz) / (2 * d)

    def scatter(self, rng, count, min_r=0.0, max_r=None, max_slope=0.45, avoid_center=0.0):
        out = []
        tries = 0
        rmax = max_r or self.half * 0.92
        while len(out) < count and tries < count * 60:
            tries += 1
            a = rng.uniform(0, math.tau)
            r = rmax * math.sqrt(rng.random())
            if r < avoid_center:
                continue
            x, z = math.cos(a) * r, math.sin(a) * r
            if self.slope(x, z) > max_slope:
                continue
            out.append((x, self.height(x, z), z))
        return out


def place(mb, prop_mb, x, y, z, yaw=0.0, scale=1.0):
    """Merge a prop mesh into a scene builder at a transform."""
    import numpy as np
    ca, sa = math.cos(yaw), math.sin(yaw)
    for mat in prop_mb.order:
        g = prop_mb.groups[mat]
        if not g["idx"]:
            continue
        P = np.asarray(g["pos"], np.float64) * scale
        N = np.asarray(g["nrm"], np.float64).copy()
        # yaw about +Y, then translate
        xr = P[:, 0] * ca - P[:, 2] * sa
        zr = P[:, 0] * sa + P[:, 2] * ca
        P = np.stack([xr + x, P[:, 1] + y, zr + z], 1)
        nx = N[:, 0] * ca - N[:, 2] * sa
        nz = N[:, 0] * sa + N[:, 2] * ca
        N = np.stack([nx, N[:, 1], nz], 1)
        idx = g["idx"]
        faces = [tuple(idx[k:k + 3]) for k in range(0, len(idx), 3)]
        mb.add(mat, [tuple(p) for p in P], [tuple(n) for n in N], g["uv"],
               g["col"] or [(1, 1, 1, 1)] * len(P), faces)
    return mb


def basin_mesh(bmap, color=(0.36, 0.30, 0.22), res=129):
    """The terrain shell as a MeshBuilder group named 'terrain'."""
    from .geom import MeshBuilder
    mb = MeshBuilder()
    xs = np.linspace(-bmap.half, bmap.half, res)
    step = xs[1] - xs[0]
    P, N, U, C, F = [], [], [], [], []
    h = bmap.H
    # resample the height grid to the requested render resolution
    src = bmap.res
    def h_at(i, j):
        return float(h[int(j * (src - 1) / (res - 1)), int(i * (src - 1) / (res - 1))])
    base = bmap.H.mean()
    for j in range(res):
        for i in range(res):
            x = -bmap.half + i * (2 * bmap.half) / (res - 1)
            z = -bmap.half + j * (2 * bmap.half) / (res - 1)
            P.append((x, h_at(i, j), z))
            U.append((i / (res - 1), j / (res - 1)))
    for j in range(res):
        for i in range(res):
            k = j * res + i
            i0 = max(0, i - 1), min(res - 1, i + 1)
            j0 = max(0, j - 1), min(res - 1, j + 1)
            dx = h_at(i0[1], j) - h_at(i0[0], j)
            dz = h_at(i, j0[1]) - h_at(i, j0[0])
            n = np.array([-dx, 2 * step, -dz], float)
            n /= np.linalg.norm(n) + 1e-9
            N.append(tuple(n))
            C.append(tuple(color) + (1.0,))
    for j in range(res - 1):
        for i in range(res - 1):
            a = j * res + i
            F.append((a, a + res, a + res + 1))
            F.append((a, a + res + 1, a + 1))
    mb.add("terrain", P, N, U, C, F)
    return mb
