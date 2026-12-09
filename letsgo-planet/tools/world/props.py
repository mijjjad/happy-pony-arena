"""World props for LET GO — procedural builders + GLB writers.

Prop families (the whole interactive loop of the design doc):
  vegetation: dead tree, living tree, sapling, shrub, grass tuft, fern,
              mushroom, flower cluster, fallen log, stump, rock cluster,
              boulder, moss stone, reed, dead bush
  intervention: feed pile, grain bag, automatic feeder (solar hopper),
              water trough, hand pump well, salt lick, hide shelter,
              wooden fence segments, gate, camera trap, observation post,
              protective enclosure frame, seedling tray, compost
  photography: observation camera, tripod, photo board, flag markers
  horror: glyph plank (for the four-frame anomaly), eye nest rock
Everything sits on the ground plane (y=0), faces -Z where direction matters,
and is authored in metres.
"""
import math
import random

from ..geom import MeshBuilder, grid_faces, grid_normals
from ..loft import Loft, RingProfile, BodySweep, ellipsoid
from ..mathx import (TAU, vadd, vsub, vmul, vcross, vlen, vnorm, vlerp, clamp, lerp,
                     smoothstep, q_axis_angle, q_rot, q_mul)
from ..rig import Skeleton
from .. import glb as G
from ..glb import GLB, Mesh, Material
from ..layout import to_rect, LEGS
from ..species.common import smooth_prof


def _place(mb, mat, P, N, U, F, colors=None):
    cols = colors or [(1, 1, 1, 1)] * len(P)
    mb.add(mat, P, N, U, cols, F)


# ------------------------------------------------------------------ vegetation
def dead_tree(rng, height=6.0, radius=0.16, branches=5, twist=0.4):
    mb = MeshBuilder()
    pts, prof = [], []
    for i in range(7):
        t = i / 6
        pts.append((math.sin(t * 3.1) * twist * height * 0.06,
                    t * height,
                    math.cos(t * 2.3) * twist * height * 0.05))
        r = radius * (1 - t) ** 0.75 + 0.02
        prof.append((t, r * 1.0, r * 0.9))
    P, N, U, F = Loft(pts, prof, 14, 22, exp=2.0).build()
    _place(mb, "bark", P, N, [to_rect(u, v, (0, 0, 1, 1)) for u, v in U], F)
    # bare branches, tapering, some forked
    for b in range(branches):
        a = rng.uniform(0, TAU)
        h = height * rng.uniform(0.35, 0.85)
        ln = radius * rng.uniform(9, 16) * (1 - h / height * 0.4)
        dirv = (math.cos(a), 0, math.sin(a))
        up = rng.uniform(0.35, 0.95)
        base = (math.sin((h / height) * 3.1) * twist * height * 0.06, h,
                math.cos((h / height) * 2.3) * twist * height * 0.05)
        tip = vadd(base, vadd(vmul(dirv, ln), (0, ln * up, 0)))
        mid = vlerp(base, tip, 0.55)
        mid = (mid[0] + rng.uniform(-0.2, 0.2), mid[1] + rng.uniform(-0.1, 0.2),
               mid[2] + rng.uniform(-0.2, 0.2))
        r0 = radius * 0.45 * (1 - h / height * 0.5)
        Pb, Nb, Ub, Fb = Loft([base, mid, tip],
                              [(0.0, r0, r0), (0.5, r0 * 0.55, r0 * 0.5),
                               (1.0, r0 * 0.12, r0 * 0.1)], 10, 12).build()
        _place(mb, "bark", Pb, Nb, [to_rect(u, v, (0, 0, 1, 1)) for u, v in Ub], Fb)
        if rng.random() < 0.6:
            # twig fork
            t2 = vlerp(mid, tip, 0.6)
            a2 = a + rng.uniform(-0.9, 0.9)
            tip2 = vadd(t2, (math.cos(a2) * ln * 0.5, ln * rng.uniform(0.3, 0.8),
                             math.sin(a2) * ln * 0.5))
            Pt, Nt, Ut, Ft = Loft([t2, tip2],
                                  [(0.0, r0 * 0.35, r0 * 0.35), (1.0, r0 * 0.05, r0 * 0.05)],
                                  7, 6).build()
            _place(mb, "bark", Pt, Nt, [to_rect(u, v, (0, 0, 1, 1)) for u, v in Ut], Ft)
    # root flare
    for k in range(5):
        a = k / 5 * TAU + rng.uniform(-0.3, 0.3)
        tip = (math.cos(a) * radius * 2.2, 0.02, math.sin(a) * radius * 2.2)
        Pr, Nr, Ur, Fr = Loft([(0, 0.16, 0), (math.cos(a) * radius * 1.1, 0.06, math.sin(a) * radius * 1.1), tip],
                              [(0.0, radius * 0.9, radius * 0.8), (0.6, radius * 0.4, radius * 0.3),
                               (1.0, radius * 0.08, radius * 0.06)], 9, 10).build()
        _place(mb, "bark", Pr, Nr, [to_rect(u, v, (0, 0, 1, 1)) for u, v in Ur], Fr)
    return mb


def living_tree(rng, height=7.5, radius=0.20, leaves=900, spread=1.9, leaf_mat="leaf"):
    mb = dead_tree(rng, height, radius, branches=6, twist=0.25)
    # leaf clumps: cards packed into a few lobed clusters at the crown
    clusters = []
    for k in range(14):
        a = rng.uniform(0, TAU)
        rr = spread * 0.70 * math.sqrt(rng.random())
        clusters.append((math.cos(a) * rr, height * rng.uniform(0.62, 0.98),
                         math.sin(a) * rr, rng.uniform(0.40, 0.80) * spread))
    for i in range(leaves):
        cx, cy, cz, cr = clusters[rng.randrange(len(clusters))]
        # point in a squashed ball around the cluster centre
        a = rng.uniform(0, TAU)
        b = math.acos(1 - 2 * rng.random())
        rr = cr * rng.random() ** 0.55
        c = (cx + rr * math.sin(b) * math.cos(a), cy + rr * math.cos(b) * 0.85,
             cz + rr * math.sin(b) * math.sin(a))
        sz = rng.uniform(0.115, 0.205)
        n = vnorm((rng.uniform(-1, 1), rng.uniform(0.1, 1), rng.uniform(-1, 1)))
        P, U, F = _leaf_card(c, sz, n, rng)
        _place(mb, leaf_mat, P, N0(P, n), U, F)
    return mb


def N0(P, n):
    return [n] * len(P)


def _leaf_card(c, size, n, rng, cell=None, rows=(0, 1, 2)):
    """One quad showing a single leaf from the 8x4 leaf atlas.

    rows: atlas palette rows (0-2 living green, 3 dead / autumn). The atlas is
    painted top-down while UV v runs bottom-up, so the atlas row index flips.
    """
    t1 = vnorm(vcross(n, (0.3, 1.0, 0.2)))
    t2 = vnorm(vcross(n, t1))
    if cell is None:
        cell = (rng.randrange(8), 3 - rows[rng.randrange(len(rows))])
    cu, cv = cell
    pad = 0.055
    u0 = (cu + pad) / 8.0
    u1 = (cu + 1 - pad) / 8.0
    v0 = (cv + pad) / 4.0
    v1 = (cv + 1 - pad) / 4.0
    # base of the leaf at v0 (bottom of the card), tip at v1
    rows = [(-0.5, -0.5, u0, v0), (0.5, -0.5, u1, v0),
            (0.5, 0.5, u1, v1), (-0.5, 0.5, u0, v1)]
    P, U = [], []
    for (a, b, uu, vv) in rows:
        P.append(vadd(c, vadd(vmul(t1, a * size), vmul(t2, b * size))))
        U.append((uu, vv))
    F = [(0, 1, 2), (0, 2, 3)]
    return P, U, F


def shrub(rng, size=0.9, leaves=220):
    mb = MeshBuilder()
    # woody base
    P, N, U, F = Loft([(0, 0, 0), (0, size * 0.25, 0), (0, size * 0.5, 0)],
                      [(0.0, 0.05, 0.05), (0.5, 0.035, 0.035), (1.0, 0.02, 0.02)], 8, 8).build()
    _place(mb, "bark", P, N, [to_rect(u, v, (0, 0, 1, 1)) for u, v in U], F)
    # sprig cards give the silhouette; leaf cards fill the interior
    n_sprigs = max(5, leaves // 18)
    for i in range(n_sprigs):
        a = rng.uniform(0, TAU)
        rr = size * rng.uniform(0.10, 0.40)
        c = (math.cos(a) * rr, size * rng.uniform(0.16, 0.42), math.sin(a) * rr)
        h = size * rng.uniform(0.34, 0.62)
        cell = PLANT_CELLS["sprig"] if rng.random() < 0.7 else PLANT_CELLS["sprig_young"]
        P, N, U, F = _plant_card(c, h * 0.8, h, a, rng, cell, "plant",
                                 tilt=rng.uniform(0.6, 1.2),
                                 bend=rng.uniform(0.1, 0.35))
        _place(mb, "plant", P, N, U, F)
    for i in range(leaves):
        a = rng.uniform(0, TAU)
        rr = size * 0.55 * rng.random() ** 0.5
        y = size * (0.12 + 0.72 * rng.random() ** 0.9)
        c = (math.cos(a) * rr, y, math.sin(a) * rr)
        n = vnorm((math.cos(a), rng.uniform(0.3, 1), math.sin(a)))
        P, U, F = _leaf_card(c, size * rng.uniform(0.045, 0.085), n, rng)
        _place(mb, "leaf", P, N0(P, n), U, F)
    # a few thicker stems poking out of the mass
    for k in range(6):
        a = rng.uniform(0, TAU)
        tip = (math.cos(a) * size * 0.55, size * rng.uniform(0.5, 1.0), math.sin(a) * size * 0.55)
        P, N, U, F = Loft([(0, size * 0.25, 0), vlerp((0, size * 0.25, 0), tip, 0.6), tip],
                          [(0.0, 0.018, 0.018), (0.6, 0.010, 0.010), (1.0, 0.004, 0.004)],
                          6, 5).build()
        _place(mb, "bark", P, N, U, F)
    return mb


# Plant atlas layout: 4 columns x 2 rows, row 0 at the top of the image.
#   (col, row) -> 0,0 dry grass   1,0 straw      2,0 fern      3,0 dry fern
#                0,1 shrub sprig 1,1 young sprig 2,1 reed     3,1 dead straw
PLANT_CELLS = {
    "dry_grass": (0, 0), "straw": (1, 0), "fern": (2, 0), "fern_dry": (3, 0),
    "sprig": (0, 1), "sprig_young": (1, 1), "reed": (2, 1), "straw_dead": (3, 1),
    "lush_grass": (0, 2), "meadow": (1, 2), "fern_lush": (2, 2), "broadleaf": (3, 2),
}


def plant_uv(cell, cols=4, rows=3, pad=0.004):
    """UV rect for one plant-atlas cell, returned as (u0, u1, v0, v1)."""
    cu, cr = cell
    u0 = cu / cols + pad
    u1 = (cu + 1) / cols - pad
    # atlas rows run downward, UV v runs upward
    v1 = 1.0 - cr / rows - pad
    v0 = 1.0 - (cr + 1) / rows + pad
    return u0, u1, v0, v1


def _plant_card(c, width, height, yaw, rng, cell, mat, tilt=0.0, bend=0.0,
                lean=0.0, segments=3):
    """One upright alpha-cut card planted at c, spanning width x height."""
    cu, cr = cell
    u0, u1, v0, v1 = plant_uv(cell)
    dx = math.cos(yaw)
    dz = math.sin(yaw)
    # the card's left/right axis is horizontal, perpendicular to its yaw
    ax = (-dz * width * 0.5, 0.0, dx * width * 0.5)
    P, U, F = [], [], []
    segs = segments
    for i in range(segs + 1):
        t = i / segs
        y = height * t
        off = bend * height * (t ** 2) + lean * height * t
        nrm = (dx, tilt, dz)
        nrm = vnorm(nrm)
        P.append((c[0] - ax[0] + dx * off, c[1] + y, c[2] - ax[2] + dz * off))
        P.append((c[0] + ax[0] + dx * off, c[1] + y, c[2] + ax[2] + dz * off))
        U.append((u0, v0 + (v1 - v0) * t))
        U.append((u1, v0 + (v1 - v0) * t))
    for i in range(segs):
        k = i * 2
        F.append((k, k + 1, k + 3))
        F.append((k, k + 3, k + 2))
    n = vnorm((dx, 0.35, dz))
    return P, [n] * len(P), U, F


def grass_tuft(rng, n=9, height=0.34, mat="grass_card", cell="dry_grass"):
    """A clump of alpha-cut grass cards, fanned and rotated."""
    mb = MeshBuilder()
    for i in range(n):
        a = rng.uniform(0, TAU)
        rr = rng.uniform(0.0, 0.10)
        c = (math.cos(a) * rr, 0.0, math.sin(a) * rr)
        h = height * rng.uniform(0.72, 1.15)
        w = h * rng.uniform(0.75, 1.0)
        P, N, U, F = _plant_card(c, w, h, a + math.pi / 2, rng, PLANT_CELLS[cell],
                                 mat, tilt=rng.uniform(0.15, 0.5),
                                 bend=rng.uniform(-0.10, 0.10))
        _place(mb, mat, P, N, U, F)
    return mb


def _blade(base, mid, tip, w, a):
    side = (math.sin(a), 0, -math.cos(a))
    P = [vadd(base, vmul(side, -w)), vadd(base, vmul(side, w)),
         vadd(mid, vmul(side, w * 0.6)), vadd(mid, vmul(side, -w * 0.6)),
         tip]
    U = [(0.05, 0.05), (0.45, 0.05), (0.45, 0.55), (0.05, 0.55), (0.25, 0.95)]
    F = [(0, 1, 2), (0, 2, 3), (3, 2, 4)]
    return P, U, F


def rock(rng, size=1.0, detail=3):
    mb = MeshBuilder()
    base = (rng.uniform(0, 9), rng.uniform(0, 9))
    seg, rings = 20 + detail * 4, 14 + detail * 3

    def radial(th, ph):
        return (1.0 + 0.22 * math.sin(th * 3 + base[0]) * math.cos(ph * 2 + base[1])
                + 0.10 * math.sin(th * 7 + ph * 5))
    P, N, U, F = ellipsoid(seg, rings, (0, size * 0.42, 0),
                           (size, size * 0.52, size * 0.85), radial=radial)
    # flatten the bottom into the ground
    P2 = []
    for p in P:
        if p[1] < 0.02:
            p = (p[0], 0.02, p[2])
        P2.append(p)
    N = grid_normals(P2, seg, rings, wrap_u=True)
    _place(mb, "rock", P2, N, [(u * 2, v * 2) for u, v in U], F)
    return mb


def boulder_cluster(rng, n=3, size=1.2):
    mb = MeshBuilder()
    for i in range(n):
        m2 = rock(rng, size * rng.uniform(0.45, 1.0), detail=2)
        ang = rng.uniform(0, TAU)
        rr = size * rng.uniform(0.2, 0.8)
        off = (math.cos(ang) * rr, 0.0, math.sin(ang) * rr)
        for mat in m2.order:
            g = m2.groups[mat]
            _place(mb, mat, [vadd(p, off) for p in g["pos"]], g["nrm"], g["uv"],
                   [tuple(g["idx"][k:k + 3]) for k in range(0, len(g["idx"]), 3)])
    return mb


def fallen_log(rng, length=2.4, radius=0.22):
    mb = MeshBuilder()
    yaw = rng.uniform(0, TAU)
    d = (math.cos(yaw), 0, math.sin(yaw))
    a = vmul(d, -length / 2)
    b = vmul(d, length / 2)
    pts = [vadd(a, (0, radius * 0.85, 0)), vadd(vlerp(a, b, 0.5), (0, radius * 0.8, 0)),
           vadd(b, (0, radius * 0.8, 0))]
    P, N, U, F = Loft(pts, [(0.0, radius * 0.95, radius * 0.95), (0.5, radius, radius),
                            (1.0, radius * 0.85, radius * 0.85)], 16, 16).build()
    _place(mb, "bark", P, N, [(u * 3, v * 3) for u, v in U], F)
    # moss cap on top
    Pm, Nm, Um, Fm = ellipsoid(18, 10, vlerp(a, b, 0.5), (length * 0.42, radius * 0.30, radius * 0.8))
    Pm = [(p[0], max(p[1], radius * 0.72), p[2]) for p in Pm]
    Nm = grid_normals(Pm, 18, 10, wrap_u=True)
    _place(mb, "moss", Pm, Nm, [(u * 2, v * 2) for u, v in Um], Fm)
    return mb


def stump(rng, radius=0.3, height=0.45):
    mb = MeshBuilder()
    P, N, U, F = Loft([(0, 0, 0), (0, height * 0.5, 0), (0, height, 0)],
                      [(0.0, radius * 1.15, radius * 1.15), (0.5, radius, radius),
                       (1.0, radius * 0.95, radius * 0.95)], 18, 10).build()
    _place(mb, "bark", P, N, [(u * 2, v * 2) for u, v in U], F)
    # cut face rings
    Pc, Nc, Uc, Fc = ellipsoid(20, 6, (0, height, 0), (radius * 0.95, 0.02, radius * 0.95))
    _place(mb, "wood", Pc, Nc, [(u * 4, v * 4) for u, v in Uc], Fc)
    return mb


def mushroom(rng, n=7):
    mb = MeshBuilder()
    for i in range(n):
        a = rng.uniform(0, TAU)
        rr = rng.uniform(0, 0.35)
        c = (math.cos(a) * rr, 0, math.sin(a) * rr)
        h = rng.uniform(0.05, 0.16)
        stem_r = rng.uniform(0.008, 0.018)
        P, N, U, F = Loft([c, (c[0], h, c[2])],
                          [(0.0, stem_r, stem_r), (1.0, stem_r * 0.8, stem_r * 0.8)],
                          8, 5).build()
        _place(mb, "mush_stem", P, N, U, F)
        cap_r = rng.uniform(0.03, 0.07)
        Pc, Nc, Uc, Fc = ellipsoid(14, 8, (c[0], h, c[2]), (cap_r, cap_r * 0.55, cap_r))
        Nc = grid_normals(Pc, 14, 8, wrap_u=True)
        _place(mb, "mush_cap", Pc, Nc, Uc, Fc)
    return mb


def fern(rng, size=0.7, fronds=11):
    """Fern: arching rachis with pinnae as leaf cards laid in the frond plane."""
    mb = MeshBuilder()
    for f in range(fronds):
        a = f / fronds * TAU + rng.uniform(-0.25, 0.25)
        lean = rng.uniform(0.60, 1.00)
        ln = size * rng.uniform(0.75, 1.10)
        base = (0.0, 0.01, 0.0)
        tip = (math.cos(a) * ln * lean, size * rng.uniform(0.55, 0.95),
               math.sin(a) * ln * lean)
        mid = vlerp(base, tip, 0.42)
        mid = (mid[0], mid[1] * 1.42, mid[2])     # arch: rises then falls
        # rachis
        P, N, U, F = Loft([base, mid, tip],
                          [(0.0, 0.011, 0.011), (0.55, 0.007, 0.007), (1.0, 0.002, 0.002)],
                          6, 6).build()
        _place(mb, "stem", P, N, U, F)
        out = math.atan2(tip[2], tip[0])
        # frond plane: the cards lie in the vertical plane containing the frond
        plane_n = (-math.sin(out), 0.0, math.cos(out))
        pairs = 11
        for i in range(pairs):
            t = 0.10 + 0.88 * i / (pairs - 1)
            c = _quad_on(base, mid, tip, t)
            # pinnae sweep out sideways AND slightly down within the frond plane
            for sgn in (-1, 1):
                pdir = vnorm(vadd((math.cos(out) * sgn * 1.0, -0.55,
                                   math.sin(out) * sgn * 1.0), (0, 0, 0)))
                pin = ln * 0.42 * (1.0 - 0.62 * t) * rng.uniform(0.85, 1.15)
                pc = vadd(c, vmul(pdir, pin * 0.42))
                P2, U2, F2 = _oriented_leaf(pc, pin, pdir, plane_n, rng)
                _place(mb, "leaf", P2, N0(P2, plane_n), U2, F2)
    return mb


def _quad_on(base, mid, tip, t):
    if t < 0.5:
        return vlerp(base, mid, t * 2)
    return vlerp(mid, tip, (t - 0.5) * 2)


def _oriented_leaf(c, size, dirv, nrm, rng):
    """Leaf card whose long axis points along dirv."""
    lng = vnorm(vsub(dirv, vmul(nrm, 0.0)))
    wdt = vnorm(vcross(nrm, lng))
    cu = rng.randrange(8)
    cv = rng.choice((0, 1, 2))
    pad = 0.055
    u0 = (cu + pad) / 8.0
    u1 = (cu + 1 - pad) / 8.0
    v0 = (cv + pad) / 4.0
    v1 = (cv + 1 - pad) / 4.0
    P, U = [], []
    for (aa, bb, uu, vv) in ((-0.5, -0.5, u0, v0), (0.5, -0.5, u1, v0),
                             (0.5, 0.5, u1, v1), (-0.5, 0.5, u0, v1)):
        P.append(vadd(c, vadd(vmul(wdt, aa * size * 0.5), vmul(lng, bb * size))))
        U.append((uu, vv))
    return P, U, [(0, 1, 2), (0, 2, 3)]


def reed(rng, n=10, height=1.4):
    """Reed bed: card reeds with a few seed heads."""
    mb = MeshBuilder()
    for i in range(n):
        a = rng.uniform(0, TAU)
        rr = rng.uniform(0, 0.22)
        c = (math.cos(a) * rr, 0, math.sin(a) * rr)
        h = height * rng.uniform(0.65, 1.20)
        w = h * rng.uniform(0.75, 1.05)
        P, N, U, F = _plant_card(c, w, h, a, rng, PLANT_CELLS["reed"], "reed",
                                 tilt=rng.uniform(0.1, 0.4), bend=rng.uniform(-0.06, 0.06))
        _place(mb, "reed", P, N, U, F)
        if rng.random() < 0.35:
            Py, Ny, Uy, Fy = ellipsoid(7, 5, (c[0], h * 0.98, c[2]), (0.012, 0.045, 0.012))
            _place(mb, "reed_head", Py, Ny, Uy, Fy)
    return mb


def fern(rng, size=0.7, fronds=9):
    """Fern clump: frond cards radiating from a common crown."""
    mb = MeshBuilder()
    for f in range(fronds):
        a = f / fronds * TAU + rng.uniform(-0.3, 0.3)
        h = size * rng.uniform(0.42, 0.70)
        w = h * rng.uniform(1.05, 1.45)
        cell = PLANT_CELLS["fern"] if rng.random() < 0.7 else PLANT_CELLS["fern_lush"]
        c = (math.cos(a) * size * 0.12, 0.0, math.sin(a) * size * 0.12)
        P, N, U, F = _plant_card(c, w, h, a, rng, cell, "plant",
                                 tilt=rng.uniform(0.5, 1.1),
                                 lean=rng.uniform(0.25, 0.55))
        _place(mb, "plant", P, N, U, F)
    return mb


def dead_bush(rng, size=1.1, twigs=22):
    mb = MeshBuilder()
    for k in range(max(3, twigs // 6)):
        a = rng.uniform(0, TAU)
        c = (math.cos(a) * size * 0.06, 0.0, math.sin(a) * size * 0.06)
        h = size * rng.uniform(0.30, 0.62)
        P, N, U, F = _plant_card(c, h * 0.7, h, a, rng, PLANT_CELLS["straw_dead"],
                                 "grass_card", tilt=rng.uniform(0.4, 1.0),
                                 bend=rng.uniform(-0.05, 0.10))
        _place(mb, "grass_card", P, N, U, F)
    for i in range(twigs):
        a = rng.uniform(0, TAU)
        lean = rng.uniform(0.3, 1.0)
        ln = size * rng.uniform(0.4, 0.9)
        base = (rng.uniform(-0.06, 0.06), 0, rng.uniform(-0.06, 0.06))
        tip = (base[0] + math.cos(a) * ln * lean, ln * rng.uniform(0.5, 1.1),
               base[2] + math.sin(a) * ln * lean)
        r0 = rng.uniform(0.006, 0.014)
        P, N, U, F = Loft([base, vlerp(base, tip, 0.5), tip],
                          [(0.0, r0, r0), (0.6, r0 * 0.6, r0 * 0.6), (1.0, r0 * 0.15, r0 * 0.15)],
                          6, 6).build()
        _place(mb, "bark", P, N, [(u, v) for u, v in U], F)
    return mb


# --------------------------------------------------------------- intervention
def feed_pile(rng, n=180, radius=0.55, mat="grain"):
    """A scatter of pellets/grain the player drops. Reads as an unnatural patch."""
    mb = MeshBuilder()
    for i in range(n):
        a = rng.uniform(0, TAU)
        rr = radius * math.sqrt(rng.random())
        c = (math.cos(a) * rr, 0.01 + rng.uniform(0, 0.02), math.sin(a) * rr)
        r = rng.uniform(0.010, 0.020)
        P, N, U, F = ellipsoid(6, 4, c, (r, r * 0.7, r * 1.6))
        _place(mb, mat, P, N, U, F)
    # a faint flattened ring of trampled soil
    P, N, U, F = ellipsoid(28, 5, (0, 0.004, 0), (radius * 1.15, 0.004, radius * 1.15))
    _place(mb, "soil", P, N, U, F)
    return mb


def grain_bag(rng, size=0.55):
    mb = MeshBuilder()
    # sack: lofted, slightly slumped
    pts = [(0, 0.02, 0), (0, size * 0.35, 0.02), (0, size * 0.75, 0.0), (0, size * 0.95, -0.02)]
    P, N, U, F = Loft(pts, [(0.0, size * 0.42, size * 0.30), (0.35, size * 0.50, size * 0.34),
                            (0.75, size * 0.40, size * 0.30), (1.0, size * 0.16, size * 0.14)],
                      18, 14, exp=2.6).build()
    _place(mb, "sack", P, N, [(u * 2, v * 2) for u, v in U], F)
    # stencil band
    P2, N2, U2, F2 = Loft([(0, size * 0.45, 0), (0, size * 0.58, 0)],
                          [(0.0, size * 0.51, size * 0.35), (1.0, size * 0.50, size * 0.35)],
                          18, 4, exp=2.6).build()
    _place(mb, "sack_label", P2, N2, [(u * 2, v * 2) for u, v in U2], F2)
    # neck tie
    P3, N3, U3, F3 = Loft([(0, size * 0.92, 0), (0, size * 1.02, 0)],
                          [(0.0, size * 0.12, size * 0.11), (1.0, size * 0.18, size * 0.16)],
                          14, 4).build()
    _place(mb, "sack", P3, N3, U3, F3)
    return mb


def auto_feeder(rng):
    """Solar hopper feeder: legs, hopper, battery box, solar panel, spreader."""
    mb = MeshBuilder()
    h = 1.05
    for sx in (-1, 1):
        for sz in (-1, 1):
            leg = [(sx * 0.24, 0, sz * 0.20), (sx * 0.20, h * 0.6, sz * 0.16),
                   (sx * 0.16, h, sz * 0.12)]
            P, N, U, F = Loft(leg, [(0.0, 0.022, 0.022), (1.0, 0.018, 0.018)], 8, 4).build()
            _place(mb, "metal", P, N, U, F)
    # hopper: tapered box
    P, N, U, F = Loft([(0, h, 0), (0, h + 0.28, 0), (0, h + 0.62, 0)],
                      [(0.0, 0.14, 0.12), (0.6, 0.30, 0.22), (1.0, 0.26, 0.20)],
                      4, 6, exp=6.0).build()
    # rotate 45 deg so it reads as a box: rebuild with explicit square profile
    mb2 = MeshBuilder()
    sq = 0.0
    P, N, U, F = _box((0, h + 0.42, 0), (0.62, 0.42, 0.48), "metal")
    _place(mb, "metal", P, N, U, F)
    P, N, U, F = _box((0, h + 0.06, 0), (0.54, 0.34, 0.42), "metal")
    _place(mb, "metal", P, N, U, F)
    # funnel underside
    P, N, U, F = Loft([(0, h - 0.04, 0), (0, h - 0.22, 0)],
                      [(0.0, 0.22, 0.18), (1.0, 0.06, 0.05)], 16, 4, exp=2.0).build()
    _place(mb, "metal", P, N, [(u, v) for u, v in U], F)
    # spreader plate
    P, N, U, F = Loft([(0, h - 0.28, 0), (0, h - 0.30, 0)],
                      [(0.0, 0.14, 0.14), (1.0, 0.16, 0.16)], 16, 3).build()
    _place(mb, "metal_dark", P, N, U, F)
    # solar panel, tilted
    P, N, U, F = _box((0, h + 0.72, -0.04), (0.70, 0.035, 0.46), "panel")
    # tilt it
    ang = math.radians(28)
    ca, sa = math.cos(ang), math.sin(ang)
    P = [((p[0]), (p[1] - (h + 0.72)) * ca - (p[2] + 0.04) * sa + (h + 0.72),
          (p[1] - (h + 0.72)) * sa + (p[2] + 0.04) * ca - 0.04) for p in P]
    N = [(n[0], n[1] * ca - n[2] * sa, n[1] * sa + n[2] * ca) for n in N]
    _place(mb, "panel", P, N, U, F)
    # control box + timer display
    P, N, U, F = _box((0.0, h + 0.20, -0.27), (0.16, 0.12, 0.05), "metal_dark")
    _place(mb, "metal_dark", P, N, U, F)
    P, N, U, F = _box((0.0, h + 0.22, -0.295), (0.10, 0.05, 0.008), "led")
    _place(mb, "led", P, N, U, F)
    # feed spill under the spreader
    m3 = feed_pile(rng, 90, 0.35)
    for mat in m3.order:
        g = m3.groups[mat]
        _place(mb, mat, [vadd(p, (0, 0, 0)) for p in g["pos"]], g["nrm"], g["uv"],
               [tuple(g["idx"][k:k + 3]) for k in range(0, len(g["idx"]), 3)])
    return mb


def _box(center, size, mat):
    """Axis-aligned box with outward normals (quick builder for man-made props)."""
    cx, cy, cz = center
    sx, sy, sz = size[0] / 2, size[1] / 2, size[2] / 2
    verts = [(-sx, -sy, -sz), (sx, -sy, -sz), (sx, sy, -sz), (-sx, sy, -sz),
             (-sx, -sy, sz), (sx, -sy, sz), (sx, sy, sz), (-sx, sy, sz)]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5),
             (2, 3, 7, 6), (3, 0, 4, 7)]
    P, N, U, F = [], [], [], []
    for k, quad in enumerate(faces):
        base = len(P)
        nrm = vnorm(vcross(vsub((verts[quad[1]][0] + cx, verts[quad[1]][1] + cy, verts[quad[1]][2] + cz),
                                 (verts[quad[0]][0] + cx, verts[quad[0]][1] + cy, verts[quad[0]][2] + cz)),
                           vsub((verts[quad[2]][0] + cx, verts[quad[2]][1] + cy, verts[quad[2]][2] + cz),
                                 (verts[quad[0]][0] + cx, verts[quad[0]][1] + cy, verts[quad[0]][2] + cz))))
        for i, vi in enumerate(quad):
            P.append((verts[vi][0] + cx, verts[vi][1] + cy, verts[vi][2] + cz))
            N.append(nrm)
            U.append(((i in (1, 2)) * 0.9 + 0.05, (i in (2, 3)) * 0.9 + 0.05))
        F.append((base, base + 1, base + 2))
        F.append((base, base + 2, base + 3))
    return P, N, U, F


def water_trough(rng):
    """Galvanised stock trough: four walls, water inside, a float valve.

    It has to read as *water* from above — a solid block with a lid on it is
    the one thing a player will never recognise as a water source.
    """
    mb = MeshBuilder()
    L, W, H, t = 1.60, 0.52, 0.46, 0.05          # length, width, height, wall
    y0 = 0.30                                     # rim height above the legs
    # floor
    P, N, U, F = _box((0, y0 + t * 0.5, 0), (L, t, W), "trough")
    _place(mb, "trough", P, N, U, F)
    # four walls
    for (x, z, sx, sz) in ((0, -(W / 2 - t / 2), L, t), (0, W / 2 - t / 2, L, t),
                           (-(L / 2 - t / 2), 0, t, W), (L / 2 - t / 2, 0, t, W)):
        P, N, U, F = _box((x, y0 + H * 0.5, z), (sx, H, sz), "trough")
        _place(mb, "trough", P, N, U, F)
    # water surface, a touch below the rim, with a lazy ripple
    P, N, U, F = _box((0, y0 + H - 0.07, 0), (L - t * 2.2, 0.012, W - t * 2.2), "water")
    P = [(p[0], p[1] + 0.010 * math.sin(p[0] * 9.0) * math.cos(p[2] * 7.0), p[2]) for p in P]
    _place(mb, "water", P, N, U, F, [(1, 1, 1, 0.9)] * len(P))
    # rim lip
    for (x, z, sx, sz) in ((0, -(W / 2 - t / 2), L + 0.02, t * 1.3),
                           (0, W / 2 - t / 2, L + 0.02, t * 1.3),
                           (-(L / 2 - t / 2), 0, t * 1.3, W + 0.02),
                           (L / 2 - t / 2, 0, t * 1.3, W + 0.02)):
        P, N, U, F = _box((x, y0 + H + 0.008, z), (sx, 0.035, sz), "trough")
        _place(mb, "trough", P, N, U, F)
    # legs: two trestles, so it reads as furniture rather than a kerb
    for sx in (-1, 1):
        for sz in (-1, 1):
            P, N, U, F = _box((sx * (L / 2 - 0.16), y0 * 0.5, sz * (W / 2 - 0.08)),
                              (0.07, y0, 0.07), "metal")
            _place(mb, "metal", P, N, U, F)
        P, N, U, F = _box((sx * (L / 2 - 0.16), y0 - 0.03, 0), (0.06, 0.05, W - 0.1), "metal")
        _place(mb, "metal", P, N, U, F)
    # float valve on one end, with a short spout over the water
    P, N, U, F = _box((L / 2 - 0.05, y0 + H + 0.10, 0), (0.10, 0.26, 0.10), "metal")
    _place(mb, "metal", P, N, U, F)
    P, N, U, F = Loft([(L / 2 - 0.05, y0 + H + 0.20, 0),
                       (L / 2 - 0.14, y0 + H + 0.20, 0),
                       (L / 2 - 0.20, y0 + H + 0.12, 0)],
                      [(0.0, 0.030, 0.030), (0.6, 0.026, 0.026), (1.0, 0.022, 0.022)],
                      10, 6).build()
    _place(mb, "metal", P, N, U, F)
    return mb


def well_pump(rng):
    """Hand pump on a concrete base: a water source the player builds."""
    mb = MeshBuilder()
    P, N, U, F = _box((0, 0.09, 0), (0.70, 0.18, 0.70), "concrete")
    _place(mb, "concrete", P, N, U, F)
    P, N, U, F = Loft([(0, 0.18, 0), (0, 0.95, 0)],
                      [(0.0, 0.09, 0.09), (0.5, 0.075, 0.075), (1.0, 0.07, 0.07)], 14, 8).build()
    _place(mb, "metal", P, N, U, F)
    # spout
    P, N, U, F = Loft([(0, 0.86, 0), (0.10, 0.90, 0.0), (0.20, 0.84, 0.0)],
                      [(0.0, 0.045, 0.045), (0.6, 0.035, 0.035), (1.0, 0.030, 0.030)], 10, 8).build()
    _place(mb, "metal", P, N, U, F)
    # handle
    P, N, U, F = Loft([(0, 1.06, 0.0), (0.0, 1.10, 0.30)],
                      [(0.0, 0.022, 0.022), (1.0, 0.016, 0.016)], 8, 4).build()
    _place(mb, "metal_dark", P, N, U, F)
    # bucket
    P, N, U, F = Loft([(0.34, 0.0, 0.0), (0.34, 0.24, 0.0)],
                      [(0.0, 0.10, 0.10), (1.0, 0.13, 0.13)], 14, 5).build()
    _place(mb, "metal_dark", P, N, U, F)
    return mb


def salt_lick(rng):
    mb = MeshBuilder()
    P, N, U, F = Loft([(0, 0.02, 0), (0, 0.22, 0), (0, 0.40, 0.01)],
                      [(0.0, 0.14, 0.14), (0.5, 0.10, 0.10), (1.0, 0.06, 0.06)], 14, 6).build()
    _place(mb, "salt", P, N, [(u * 2, v * 2) for u, v in U], F)
    P, N, U, F = _box((0, 0.42, 0.01), (0.14, 0.06, 0.14), "salt")
    _place(mb, "salt", P, N, U, F)
    return mb


def hide_shelter(rng):
    """Open wooden hide: three sides, a roof, dark interior."""
    mb = MeshBuilder()
    w, d, h = 1.6, 1.3, 1.1
    # front (facing -Z) stays open: that is the whole point of a hide
    for (x, z, sx, sz) in ((-w / 2, 0, 0.08, d), (w / 2, 0, 0.08, d)):
        P, N, U, F = _box((x, h / 2, z), (sx, h, sz), "plank")
        _place(mb, "plank", P, N, U, F)
    # back wall
    P, N, U, F = _box((0, h / 2, d / 2), (w, h, 0.08), "plank")
    _place(mb, "plank", P, N, U, F)
    # the viewing slit: a low rail plus a big letterbox opening
    P, N, U, F = _box((0, 0.22, -d / 2), (w, 0.44, 0.08), "plank")
    _place(mb, "plank", P, N, U, F)
    P, N, U, F = _box((0, h - 0.08, -d / 2), (w, 0.16, 0.08), "plank")
    _place(mb, "plank", P, N, U, F)
    # roof, sloped
    P, N, U, F = _box((0, h + 0.06, 0), (w + 0.24, 0.08, d + 0.24), "roof")
    _place(mb, "roof", P, N, U, F)
    # interior dark slab
    P, N, U, F = _box((0, 0.02, 0.2), (w - 0.2, 0.02, d - 0.2), "dark")
    _place(mb, "dark", P, N, U, F)
    return mb


def fence_segment(rng, length=2.4, height=1.1, posts=3):
    mb = MeshBuilder()
    for i in range(posts):
        x = -length / 2 + length * i / (posts - 1)
        P, N, U, F = Loft([(x, 0, 0), (x, height * 0.5, 0), (x, height, 0)],
                          [(0.0, 0.055, 0.055), (0.6, 0.05, 0.05), (1.0, 0.045, 0.045)], 8, 6).build()
        _place(mb, "timber", P, N, U, F)
        # post cap
        P, N, U, F = Loft([(x, height, 0), (x, height + 0.06, 0)],
                          [(0.0, 0.058, 0.058), (1.0, 0.02, 0.02)], 8, 3).build()
        _place(mb, "timber", P, N, U, F)
    for y in (height * 0.35, height * 0.75):
        P, N, U, F = _box((0, y, 0), (length, 0.09, 0.04), "timber")
        _place(mb, "timber", P, N, U, F)
    # wire mesh hint: thin vertical strands
    for k in range(9):
        x = -length / 2 + length * (k + 0.5) / 9
        P, N, U, F = _box((x, height * 0.55, 0), (0.008, height * 0.5, 0.008), "metal_dark")
        _place(mb, "metal_dark", P, N, U, F)
    return mb


def camera_trap(rng):
    """Trail camera strapped to a trunk: body, lens, antenna, status LED.

    The strap is a band around the (imaginary) trunk *behind* the body, and the
    body sits on a small bracket — a ring drawn around the camera itself just
    reads as a white collar wrapping the lens.
    """
    mb = MeshBuilder()
    body_z = -0.065
    P, N, U, F = _box((0, 0.30, body_z), (0.13, 0.18, 0.10), "cam_body")
    _place(mb, "cam_body", P, N, U, F)
    # lens barrel poking out of the front face
    P, N, U, F = Loft([(0, 0.30, body_z - 0.055), (0, 0.30, body_z - 0.095)],
                      [(0.0, 0.038, 0.038), (1.0, 0.034, 0.034)], 16, 4).build()
    _place(mb, "lens", P, N, U, F)
    P, N, U, F = _box((0, 0.30, body_z - 0.098), (0.052, 0.052, 0.008), "metal_dark")
    _place(mb, "lens", P, N, U, F)
    # antenna + status LED
    P, N, U, F = _box((0.055, 0.44, body_z + 0.02), (0.014, 0.10, 0.014), "metal_dark")
    _place(mb, "metal_dark", P, N, U, F)
    P, N, U, F = _box((-0.045, 0.345, body_z - 0.058), (0.014, 0.020, 0.010), "led")
    _place(mb, "led", P, N, U, F)
    # bracket between body and trunk
    P, N, U, F = _box((0, 0.30, 0.02), (0.05, 0.05, 0.13), "metal_dark")
    _place(mb, "metal_dark", P, N, U, F)
    # stake: the camera is strapped to a short post (that is what the strap
    # squashes against; a ring floating in air reads as nothing at all)
    P, N, U, F = _box((0, 0.28, 0.135), (0.075, 0.56, 0.075), "timber")
    _place(mb, "timber", P, N, U, F)
    P, N, U, F = Loft([(0, 0.56, 0.135), (0, 0.60, 0.135)],
                      [(0.0, 0.055, 0.055), (1.0, 0.012, 0.012)], 8, 3).build()
    _place(mb, "timber", P, N, U, F)
    # strap: a band around the post
    P, N, U, F = [], [], [], []
    R, tz = 0.075, 0.115
    segs = 22
    for i in range(segs + 1):
        a = i / segs * TAU
        ca, sa = math.cos(a), math.sin(a)
        for dy in (-0.5, 0.5):
            P.append((ca * R, 0.30 + dy * 0.05, tz + sa * R))
            N.append((ca, 0.0, sa))
            U.append((i / segs, 0.5 + dy * 0.5))
    for i in range(segs):
        k = i * 2
        F.append((k, k + 1, k + 3))
        F.append((k, k + 3, k + 2))
    _place(mb, "strap", P, N, U, F)
    return mb


def observe_post(rng):
    """Raised wooden observation platform with a hand rail (the player's base)."""
    mb = MeshBuilder()
    h = 1.4
    for sx in (-1, 1):
        for sz in (-1, 1):
            P, N, U, F = Loft([(sx * 1.1, 0, sz * 1.1), (sx * 1.05, h, sz * 1.05)],
                              [(0.0, 0.07, 0.07), (1.0, 0.06, 0.06)], 8, 5).build()
            _place(mb, "timber", P, N, U, F)
    P, N, U, F = _box((0, h, 0), (2.5, 0.10, 2.5), "plank")
    _place(mb, "plank", P, N, U, F)
    for (x, z, sx, sz) in ((0, -1.22, 2.5, 0.06), (0, 1.22, 2.5, 0.06),
                           (-1.22, 0, 0.06, 2.5), (1.22, 0, 0.06, 2.5)):
        P, N, U, F = _box((x, h + 0.50, z), (sx, 0.06, sz), "timber")
        _place(mb, "timber", P, N, U, F)
    for sx in (-1, 1):
        for sz in (-1, 1):
            P, N, U, F = _box((sx * 1.22, h + 0.25, sz * 1.22), (0.06, 0.5, 0.06), "timber")
            _place(mb, "timber", P, N, U, F)
    # steps
    for i in range(4):
        P, N, U, F = _box((0, 0.18 + i * 0.30, 1.55 + i * 0.12), (0.9, 0.06, 0.32), "plank")
        _place(mb, "plank", P, N, U, F)
    return mb


def photo_camera(rng):
    """Handheld camera: body, lens barrel with a hood, top handle, screen.

    Shipped at 0.2 m tall with a 0.1 m body, i.e. toy sized, which made the
    lens look like a pipe sticking out of a toaster. Real mirrorless body is
    ~0.11 m tall and the lens is the *big* part.
    """
    mb = MeshBuilder()
    # body: 0.10 x 0.07 x 0.045 (h x w x d)
    P, N, U, F = _box((0, 0.058, 0.0), (0.11, 0.078, 0.048), "cam_body")
    _place(mb, "cam_body", P, N, U, F)
    # lens barrel along -Z, with a hood ring at the front
    P, N, U, F = Loft([(0, 0.055, -0.020), (0, 0.055, -0.055), (0, 0.055, -0.075)],
                      [(0.0, 0.030, 0.030), (0.65, 0.031, 0.031), (1.0, 0.034, 0.034)],
                      18, 5).build()
    _place(mb, "lens", P, N, U, F)
    P, N, U, F = Loft([(0, 0.055, -0.075), (0, 0.055, -0.080)],
                      [(0.0, 0.025, 0.025), (1.0, 0.023, 0.023)], 18, 3).build()
    _place(mb, "lens", P, N, U, F)
    # top handle + shutter button
    P, N, U, F = _box((0, 0.100, 0.004), (0.052, 0.012, 0.030), "cam_body")
    _place(mb, "cam_body", P, N, U, F)
    for sx in (-1, 1):
        P, N, U, F = _box((sx * 0.022, 0.094, 0.004), (0.010, 0.014, 0.028), "cam_body")
        _place(mb, "cam_body", P, N, U, F)
    P, N, U, F = Loft([(0.036, 0.092, -0.010), (0.036, 0.100, -0.010)],
                      [(0.0, 0.008, 0.008), (1.0, 0.007, 0.007)], 10, 3).build()
    _place(mb, "metal_dark", P, N, U, F)
    # grip and rear screen
    P, N, U, F = _box((0.040, 0.052, 0.028), (0.024, 0.062, 0.030), "grip")
    _place(mb, "grip", P, N, U, F)
    P, N, U, F = _box((0, 0.058, 0.024), (0.072, 0.048, 0.004), "screen")
    _place(mb, "screen", P, N, U, F)
    return mb


def glyph_plank(rng):
    """A warped plank with carved eye glyphs — the four-frame anomaly prop."""
    mb = MeshBuilder()
    # bigger than a person: these are meant to loom
    P, N, U, F = _box((0, 1.15, 0), (1.15, 2.3, 0.06), "plank")
    _place(mb, "plank", P, N, U, F)
    for i in range(9):
        c = (rng.uniform(-0.42, 0.42), rng.uniform(0.35, 2.0), -0.034)
        P, N, U, F = ellipsoid(10, 6, c, (0.07, 0.034, 0.008))
        _place(mb, "glyph", P, N, U, F)
        P, N, U, F = ellipsoid(8, 5, (c[0], c[1], -0.040), (0.026, 0.026, 0.008))
        _place(mb, "glyph_pupil", P, N, U, F)
    return mb
