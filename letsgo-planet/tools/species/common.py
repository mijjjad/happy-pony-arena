"""Helpers shared by species specs: profiles, limbs, eyes, atlas rects."""
import math

from ..mathx import vadd, vsub, vmul, vnorm, vlerp
from ..layout import TORSO, HEAD, TAIL, LEGS


def prof(pairs):
    """[(s, ry, rz), ...] with s in arc-length metres -> Tube profile tuples."""
    return [(s, (ry, rz)) for (s, ry, rz) in pairs]


def blend(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(len(a)))


def smooth_prof(pairs, steps=4):
    """Densify + smooth a coarse (s, ry, rz) list so silhouettes have no facets."""
    out = []
    for i in range(len(pairs) - 1):
        s0, y0, z0 = pairs[i]
        s1, y1, z1 = pairs[i + 1]
        for k in range(steps):
            t = k / steps
            t2 = t * t * (3 - 2 * t)
            out.append((s0 + (s1 - s0) * t, y0 + (y1 - y0) * t2, z0 + (z1 - z0) * t2))
    out.append(pairs[-1])
    return prof(out)


def leg(top, mid, low, toe, r_top, r_mid, r_low, foot_c, foot_r, hoof=False,
        claws=0, kind="pad"):
    return dict(top=top, elbow=mid, knee=mid, carpus=low, hock=low, toe=toe,
                profile=smooth_prof([
                    (0.0, r_top * 1.02, r_top * 1.15),
                    (0.30, r_top * 0.86, r_top * 0.86),
                    (0.55, r_mid, r_mid * 0.95),
                    (0.78, r_low, r_low * 0.9),
                    (1.0, r_low * 0.82, r_low * 0.8),
                ]),
                foot_c=foot_c, foot_r=foot_r, hoof=hoof, claws=claws, kind=kind,
                radius=(r_top + r_mid + r_low) / 3.0)
