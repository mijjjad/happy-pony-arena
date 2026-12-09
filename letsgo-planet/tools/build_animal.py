"""Assemble one animal from a species spec: mesh, fur, rig, skin, clips, GLB.

Species specs live in tools/species/*.py and only carry numbers (proportions),
so the construction stays consistent across the cast and is easy to retune
against reference photos.
"""
import math

from .geom import MeshBuilder, grid_normals, grid_faces
from .loft import BodySweep, RingProfile, Loft, ellipsoid
from .layout import TORSO, HEAD, TAIL, LEGS, to_rect
from .mathx import (TAU, vadd, vsub, vmul, vdot, vcross, vlen, vnorm, vlerp, clamp,
                    lerp, smoothstep, q_axis_angle, q_mul, q_rot, q_from_to, q_norm,
                    q_slerp)
from .animal import apply_lobes, q_conj, q_ang, Rig, build_morph_targets
from .animal import _card_strip as _fur_strip
from .rig import Skeleton, skin_vertices
from . import glb as G
from .anim import Animator, GAITS, rot, compose


def _s_along(points, p):
    """Arc fraction of the closest point on a polyline (for bone anchors)."""
    pts = points
    best = (1e9, 0.0)
    seglen = [0.0]
    for i in range(1, len(pts)):
        seglen.append(seglen[-1] + vlen(vsub(pts[i], pts[i - 1])))
    total = seglen[-1] or 1.0
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        ab = vsub(b, a)
        l2 = vdot(ab, ab)
        t = clamp(vdot(vsub(p, a), ab) / l2, 0, 1) if l2 > 1e-9 else 0
        c = vadd(a, vmul(ab, t))
        d = vlen(vsub(p, c))
        if d < best[0]:
            best = (d, (seglen[i] + t * vlen(ab)) / total)
    return best[1]


class AnimalBuilder:
    def __init__(self, spec):
        self.s = spec
        self.mb = MeshBuilder()
        self.sweep_P = None
        self.sweep_rings = None
        self.sweep_segs = None
        self.sweep_s = None
        self.sweep_angle = None
        self.spine_pts = None
        self.skel = None
        self.rig = None
        self.skin = {}
        self.morphs = {}

    # ------------------------------------------------------------------ body
    def build_sweep(self):
        s = self.s
        segs = s.get("segs", 40)
        rings = s.get("rings", 110)
        self.sweep_segs, self.sweep_rings = segs, rings
        hs = s.get("head_s0", 0.74)
        band_fn = s.get("band_fn") or (lambda ss: "head" if ss >= hs else "body")
        sweep = BodySweep(s["spine"], RingProfile(s["rings_profile"]), segs, rings,
                          band_fn=band_fn)
        P, N, UV, F = sweep.build()
        pts = [sweep.spline.sample(i / (rings - 1)) for i in range(rings)]
        self.spine_pts = pts
        self.sweep_P = apply_lobes(P, rings, segs, pts, s.get("lobes", []))
        N = grid_normals(self.sweep_P, segs, rings, wrap_u=True)
        self.sweep_N = N
        # per-vertex parametric coordinates for skinning & fur placement
        ss, ang = [], []
        al = [0.0]
        for i in range(1, rings):
            al.append(al[-1] + vlen(vsub(pts[i], pts[i - 1])))
        tot = al[-1] or 1
        for r in range(rings):
            for u in range(segs):
                ss.append(al[r] / tot)
                ang.append(u / segs * TAU)
        self.sweep_s, self.sweep_angle = ss, ang
        # The sweep is an open tube. Both ends get a flat fan cap so the muzzle
        # and rump never show an interior hole.
        for ring, sense in ((rings - 1, 1), (0, -1)):
            base = ring * segs
            cx = [sum(self.sweep_P[base + u][k] for u in range(segs)) / segs for k in range(3)]
            nx = [sum(N[base + u][k] for u in range(segs)) / segs for k in range(3)]
            ln = math.sqrt(sum(c * c for c in nx)) or 1.0
            nx = tuple(c / ln * sense for c in nx)
            ci = len(self.sweep_P)
            self.sweep_P.append(tuple(cx))
            N.append(nx)
            UV.append((0.5, 0.5) if sense > 0 else (0.5, 0.02))
            ss.append(1.0 if sense > 0 else 0.0)
            ang.append(0.0)
            for u in range(segs):
                u2 = (u + 1) % segs
                if sense > 0:
                    F.append((base + u, base + u2, ci))
                else:
                    F.append((base + u2, base + u, ci))
        cols = []
        for i, p in enumerate(self.sweep_P):
            a = clamp(0.55 + p[1] * 0.55, 0.45, 1.0)
            cols.append((a, a, a, 1.0))
        self.mb.add(s.get("mat_fur", "fur"), self.sweep_P, N, UV, cols, F)
        # morph targets on the body
        self.morphs["fur"] = []
        extra = len(self.mb.groups.get(s.get("mat_fur", "fur"), {"pos": []})["pos"]) - len(self.sweep_P)
        for kind in s.get("morphs", ["fat", "thin"]):
            d = build_morph_targets(self.sweep_P, rings, segs, pts, kind)
            self.morphs["fur"].append((kind, d + [(0.0, 0.0, 0.0)] * max(0, extra)))
        return self

    # ----------------------------------------------------------------- limbs
    def build_limbs(self):
        s = self.s
        for sx, side in ((1, "L"), (-1, "R")):
            for kind, key in (("fore", "fore_leg"), ("hind", "hind_leg")):
                L = s[key]
                pts = [self._mx(p, sx) for p in L["pts"]]
                loft = Loft(pts, L["radii"], s.get("leg_segs", 20),
                            s.get("leg_rings", 34), exp=L.get("exp", 2.3),
                            uv_rect=LEGS)
                P, N, UV, F = loft.build(deform=L.get("deform"))
                cols = [(0.9, 0.9, 0.9, 1.0)] * len(P)
                self.mb.add("fur", P, N, UV, cols, F)
                # joint bulges (knee, hock, elbow, shoulder) keep limbs organic
                for (c, r) in L.get("joints", []):
                    Pj, Nj, Uj, Fj = ellipsoid(14, 10, self._mx(c, sx), r)
                    Uj = [to_rect(u, v, LEGS) for (u, v) in Uj]
                    self.mb.add("fur", Pj, Nj, Uj, [(0.9, 0.9, 0.9, 1)] * len(Pj), Fj)
                # foot: paw pads, hooves, claws
                self._foot(L, sx)
        return self

    def _mx(self, p, sx):
        return (p[0] * sx, p[1], p[2])

    def _foot(self, L, sx):
        F = L["foot"]
        mat = F.get("mat", "paw")
        c = self._mx(F["center"], sx)
        P, N, U, Fc = ellipsoid(20, 14, c, F["radius"])
        U = [to_rect(u * 0.3, v * 0.3 + 0.1, LEGS) for (u, v) in U]
        self.mb.add(mat, P, N, U, [(1, 1, 1, 1)] * len(P), Fc)
        # toes
        for (tc, tr) in F.get("toes", []):
            Pj, Nj, Uj, Fj = ellipsoid(12, 9, self._mx(tc, sx), tr)
            Uj = [to_rect(u * 0.2, v * 0.2 + 0.4, LEGS) for (u, v) in Uj]
            self.mb.add(mat, Pj, Nj, Uj, [(1, 1, 1, 1)] * len(Pj), Fj)
        for (cc, cr) in F.get("claws", []):
            # curved cone pointing forward-down (real claws are not beads)
            base = self._mx(cc, sx)
            ln = cr[2] * 3.2
            mid = (base[0], base[1] - ln * 0.28, base[2] - ln * 0.55)
            tip = (base[0], base[1] - ln * 0.75, base[2] - ln * 0.92)
            Pj, Nj, Uj, Fj = Loft([base, mid, tip],
                                  [(0.0, cr[0], cr[0]), (0.55, cr[0] * 0.6, cr[0] * 0.6),
                                   (1.0, cr[0] * 0.08, cr[0] * 0.08)], 8, 8).build()
            Uj = [to_rect(u * 0.1, v * 0.1 + 0.8, LEGS) for (u, v) in Uj]
            self.mb.add("claw", Pj, Nj, Uj, [(1, 1, 1, 1)] * len(Pj), Fj)

    # ---------------------------------------------------------- head details
    def build_head_details(self):
        s = self.s
        # ears: explicit leaf cards with a sharp rim (full control of the blade
        # plane, unlike a swept tube which cannot go thin without pinching).
        e = s["ears"]
        for side, sx in (("L", 1), ("R", -1)):
            self._ear_card(e, sx)
        # eyes
        for side, sx in (("L", 1), ("R", -1)):
            eye = s["eyes"][side]
            self._eye(eye, sx)
        # nose
        nz = s["nose"]
        P, N, U, F = ellipsoid(22, 16, self._mx(nz["center"], 1), nz["radius"],
                               radial=lambda th, ph: 1.0 + 0.06 * math.cos(th * 3))
        U = [to_rect(u * 0.2, v * 0.2, HEAD) for (u, v) in U]
        self.mb.add("nose", P, N, U, [(1, 1, 1, 1)] * len(P), F)
        for sx in (1, -1):
            nc = vadd(self._mx(nz["center"], sx), (sx * nz["radius"][0] * 0.42, -nz["radius"][1] * 0.2,
                                                   -nz["radius"][2] * 1.02))
            Pj, Nj, Uj, Fj = ellipsoid(12, 9, nc, (nz["radius"][0] * 0.16, nz["radius"][1] * 0.24,
                                                    nz["radius"][0] * 0.34))
            Uj = [to_rect(u * 0.1, v * 0.1, HEAD) for (u, v) in Uj]
            self.mb.add("nose", Pj, Nj, Uj, [(1, 1, 1, 1)] * len(Pj), Fj)
        # whiskers
        if s.get("whiskers"):
            w = s["whiskers"]
            for sx in (1, -1):
                for i in range(w["count"]):
                    a = (i - (w["count"] - 1) / 2) * 0.14
                    b0 = self._mx(w["base"], sx)
                    tip = vadd(b0, (sx * w["len"] * math.cos(a), math.sin(a) * w["len"] * 0.35,
                                    -w["len"] * 0.55 * math.cos(a)))
                    Pw, Nw, Uw, Fw = Loft([b0, vlerp(b0, tip, 0.55), tip],
                                          [(0.0, 0.0018, 0.0018), (1.0, 0.0005, 0.0005)],
                                          5, 7).build()
                    self.mb.add("whisker", Pw, Nw, Uw, [(1, 1, 1, 1)] * len(Pw), Fw)
        # horns / antlers / tusks
        for extra in s.get("extras", []):
            if extra["kind"] == "branch":
                for sx in (1, -1):
                    for br in extra["branches"]:
                        pts = [self._mx(p, sx) for p in br["pts"]]
                        r0 = br["r"]
                        loft = Loft(pts, [(0.0, r0, r0 * 0.92), (0.45, r0 * 0.62, r0 * 0.58),
                                          (0.8, r0 * 0.34, r0 * 0.32), (1.0, r0 * 0.1, r0 * 0.1)],
                                    br.get("segs", 12), br.get("rings", 20), exp=2.1,
                                    uv_rect=LEGS)
                        P, N, U, F = loft.build()
                        U = [to_rect(u * 0.15, v * 0.15 + 0.8, LEGS) for (u, v) in U]
                        self.mb.add(extra.get("mat", "antler"), P, N, U,
                                    [(1, 1, 1, 1)] * len(P), F)
            elif extra["kind"] == "tusk":
                for sx in (1, -1):
                    pts = [self._mx(p, sx) for p in extra["pts"]]
                    r0 = extra["r"]
                    P, N, U, F = Loft(pts, [(0.0, r0, r0), (0.5, r0 * 0.6, r0 * 0.55),
                                            (1.0, r0 * 0.08, r0 * 0.08)], 12, 16).build()
                    U = [to_rect(u * 0.1, v * 0.1 + 0.8, LEGS) for (u, v) in U]
                    self.mb.add("horn", P, N, U, [(1, 1, 1, 1)] * len(P), F)
        return self

    def _ear_card(self, e, sx):
        """Leaf-shaped ear: front/back surfaces meeting at a sharp rim."""
        b = self._mx(e["pts"][0], sx)
        m = self._mx(e["pts"][len(e["pts"]) // 2], sx)
        t = self._mx(e["pts"][-1], sx)
        fwd = vnorm(e.get("facing", (0.35 * sx, 0.12, -1.0)))
        dirv = vnorm(vsub(t, b))
        n = vnorm(vsub(fwd, vmul(dirv, vdot(fwd, dirv))))
        xa = vnorm(vcross(dirv, n))               # width direction
        w0 = e["width"]
        thick = e.get("thick", 0.010)
        scoop = e.get("scoop", 0.018)
        nu, nv = 9, 9
        PP = []
        for j in range(nv):
            v = j / (nv - 1)
            # centreline bows slightly outward and back
            c = vlerp(b, t, v) if len(e["pts"]) == 2 else None
            if c is None:
                c = vlerp(b, m, v * 2) if v <= 0.5 else vlerp(m, t, (v - 0.5) * 2)
            w = w0 * (0.92 * (1 - v) ** 0.75 + 0.06)
            th = thick * (0.35 + 0.65 * (1 - v) ** 2)
            for i in range(nu):
                u = i / (nu - 1)
                k = (u - 0.5) * 2.0
                lens = math.sqrt(max(0.0, 1.0 - k * k))
                surf = lens * th * 0.5
                if 0 < i < nu - 1:
                    surf -= scoop * (1 - v) * (1 - lens)
                PP.append(vadd(vadd(c, vmul(xa, k * w)), vmul(n, surf)))
        F = []
        for j in range(nv - 1):
            for i in range(nu - 1):
                a = j * nu + i
                b2 = a + 1
                c2 = a + nu
                d2 = c2 + 1
                F.append((a, b2, d2))
                F.append((a, d2, c2))
        N = grid_normals(PP, nu, nv, wrap_u=False)
        U = []
        for j in range(nv):
            for i in range(nu):
                U.append(to_rect(0.12 + 0.5 * i / (nu - 1), 0.45 + 0.5 * j / (nv - 1), HEAD))
        self.mb.add("ear", PP, N, U, [(1.0, 1.0, 1.0, 1)] * len(PP), F)
        # inner ear: same grid pushed forward, narrower
        IP = []
        for j in range(nv):
            v = j / (nv - 1)
            c = vlerp(b, m, v * 2) if v <= 0.5 else vlerp(m, t, (v - 0.5) * 2)
            w = w0 * 0.66 * (0.9 * (1 - v) ** 0.8 + 0.04)
            for i in range(nu):
                u = i / (nu - 1)
                k = (u - 0.5) * 2.0
                IP.append(vadd(vadd(c, vmul(xa, k * w)), vmul(n, thick * 0.10 - scoop * (1 - v) * (1 - abs(k)) * 0.9)))
        NN = grid_normals(IP, nu, nv, wrap_u=False)
        UU = [to_rect(0.12 + 0.5 * i / (nu - 1), 0.45 + 0.5 * j / (nv - 1), HEAD)
              for j in range(nv) for i in range(nu)]
        self.mb.add("inner_ear", IP, NN, UU, [(1, 1, 1, 1)] * len(IP), F,
                    )
        self._ear_anchor = e

    def _ear_inner_patch(self, sx, e):
        """Pink inner ear: a lobe-shaped patch inset into the ear's front face."""
        import math as _m
        b, t = e["pts"][0], e["pts"][-1]
        d = vnorm(vsub(t, b))
        n = 12
        ln = vlen(vsub(t, b))
        P, U, N = [], [], []
        for i in range(n):
            tt = 0.06 + 0.84 * (i / (n - 1))
            c = vlerp(b, t, tt)
            w = e["width"] * (0.52 * (1 - tt) + 0.03)
            depth = e["scoop"] * (0.45 + 0.25 * (1 - tt))
            for k in (-1, 1):
                P.append((c[0] * sx + k * w, c[1] + 0.25 * (c[1] - b[1]) * 0, c[2] - depth))
                U.append(to_rect(0.5 + 0.4 * k * (1 - tt), tt, HEAD))
                N.append((0.0, 0.0, -1.0 if sx < 0 else 1.0))
        F = grid_faces(2, n, wrap_u=False)
        self.mb.add("inner_ear", P, N, U, [(1, 1, 1, 1)] * len(P), F)

    def _eye(self, eye, sx):
        """Eyeball = sphere; iris = a spherical cap laid on the same sphere.

        Using a cap (instead of a flat disc) means the iris can never sink into
        the sclera or poke out through it, whatever the eye radius.
        """
        c = self._mx(eye["center"], sx)
        r = eye["r"]
        look = vnorm(self._mx(eye["look"], sx))
        up = (0.0, 1.0, 0.0)
        if abs(vdot(up, look)) > 0.95:
            up = (0.0, 0.0, -1.0)
        right = vnorm(vcross(look, up))
        up2 = vcross(right, look)
        # ---- sclera sphere (dark; only the corners of the eye ever show)
        nu, nv = 20, 14
        P, N, U, F = [], [], [], []
        for j in range(nv + 1):
            phi = (j / nv) * math.pi
            for i in range(nu + 1):
                th = (i / nu) * TAU
                d = (math.cos(th) * math.sin(phi), math.sin(th) * math.sin(phi), math.cos(phi))
                n = vnorm((d[0] * right[0] + d[1] * up2[0] + d[2] * look[0],
                           d[0] * right[1] + d[1] * up2[1] + d[2] * look[1],
                           d[0] * right[2] + d[1] * up2[2] + d[2] * look[2]))
                P.append(vadd(c, vmul(n, r * 0.94)))
                N.append(n)
                U.append((0.02, 0.02))
        for j in range(nv):
            for i in range(nu):
                k0 = j * (nu + 1) + i
                F.append((k0, k0 + 1, k0 + nu + 2))
                F.append((k0, k0 + nu + 2, k0 + nu + 1))
        self.mb.add("eye_white", P, N, U, [(1, 1, 1, 1)] * len(P), F)
        # ---- iris cap: polar cap of the same sphere, a hair proud of it
        ix = eye.get("iris_index", 0)
        cu, cr = ix % 4, ix // 4
        cap = math.radians(eye.get("iris_angle", 54.0))
        nu2, nv2 = 30, 9
        P2, N2, U2, F2 = [], [], [], []
        for j in range(nv2 + 1):
            phi = (j / nv2) * cap
            for i in range(nu2 + 1):
                th = (i / nu2) * TAU
                d = (math.cos(th) * math.sin(phi), math.sin(th) * math.sin(phi), math.cos(phi))
                n = vnorm((d[0] * right[0] + d[1] * up2[0] + d[2] * look[0],
                           d[0] * right[1] + d[1] * up2[1] + d[2] * look[1],
                           d[0] * right[2] + d[1] * up2[2] + d[2] * look[2]))
                P2.append(vadd(c, vmul(n, r * 1.06)))
                N2.append(n)
                # cell is 1/4 wide, 1/2 tall; sample a circle inside it in
                # *pixel* space, not in normalised UV space
                k = math.sin(phi) / math.sin(cap)
                u = (cu / 4.0) + 0.125 + 0.125 * 0.88 * k * math.cos(th)
                vv = (0.75 - 0.5 * cr) + 0.125 * 0.88 * k * math.sin(th)
                U2.append((u, vv))
        for j in range(nv2):
            for i in range(nu2):
                k0 = j * (nu2 + 1) + i
                F2.append((k0, k0 + nu2 + 2, k0 + 1))
                F2.append((k0, k0 + nu2 + 1, k0 + nu2 + 2))
        self.mb.add("eye", P2, N2, U2, [(1, 1, 1, 1)] * len(P2), F2)

    # ------------------------------------------------------------------- tail
    def build_tail(self):
        s = self.s
        t = s["tail"]
        loft = Loft(t["pts"], t["radii"], t.get("segs", 20), t.get("rings", 40),
                    exp=2.2, uv_rect=TAIL)
        P, N, U, F = loft.build()
        self.mb.add("fur", P, N, U, [(0.95, 0.95, 0.95, 1)] * len(P), F)
        return self

    # ------------------------------------------------------------------- fur
    def build_fur(self):
        """Shell fur sampled ON the coat surface: guaranteed to sit on the skin."""
        s = self.s
        regions = s.get("fur_regions", [])
        if not regions:
            return self
        import random
        rnd = random.Random(s.get("seed", 7))
        segs, rings = self.sweep_segs, self.sweep_rings
        for reg in regions:
            cand = []
            for r in range(rings):
                ss = self.sweep_s[r * segs]
                if not (reg["s0"] <= ss <= reg["s1"]):
                    continue
                for u in range(segs):
                    a = self.sweep_angle[r * segs + u]
                    da = abs(((a - reg["a0"]) + math.pi) % TAU - math.pi)
                    if da > reg["aw"]:
                        continue
                    cand.append(r * segs + u)
            if not cand:
                continue
            rnd.shuffle(cand)
            for vi in cand[:reg["count"]]:
                pos = self.sweep_P[vi]
                nrm = self.sweep_N[vi]
                # comb direction: mostly downward/backward along the coat
                tang = vnorm(vcross(nrm, (1.0, 0.0, 0.0)))
                if tang[1] > 0:
                    tang = vmul(tang, -1.0)
                comb = vnorm(vadd(vmul(tang, 1.0), vadd(vmul(nrm, 0.35),
                                                       (rnd.uniform(-0.25, 0.25), 0, rnd.uniform(-0.25, 0.25)))))
                ln = reg.get("length", 0.09) * rnd.uniform(0.65, 1.35)
                wd = reg.get("width", 0.05) * rnd.uniform(0.7, 1.4)
                pos = vadd(pos, vmul(nrm, 0.004))
                tip = vadd(pos, vmul(comb, ln))
                mid = vadd(vadd(pos, vmul(comb, ln * 0.5)),
                           vmul(nrm, reg.get("curl", 0.35) * ln * 0.5))
                P, U, F = _fur_strip([pos, mid, tip], wd, nrm, reg.get("seg", 4))
                N = grid_normals(P, 2, reg.get("seg", 4), wrap_u=False)
                self.mb.add("fur_card", P, N, U, [(0.9, 0.9, 0.9, 1.0)] * len(P), F)
        return self

    # -------------------------------------------------------------------- rig
    def build_rig(self):
        s = self.s
        sk = Skeleton()
        sw = s["spine"]
        sk.add("root", None, (0, 0, 0), (0, 0.15, -0.4))
        sk.add("pelvis", "root", s["hip"], vlerp(s["hip"], s["shoulder"], 0.35))
        sk.add("spine_01", "pelvis", vlerp(s["hip"], s["shoulder"], 0.35),
               vlerp(s["hip"], s["shoulder"], 0.68))
        sk.add("spine_02", "spine_01", vlerp(s["hip"], s["shoulder"], 0.68),
               s["shoulder"])
        sk.add("chest", "spine_02", s["shoulder"], s["chest_front"])
        sk.add("neck_01", "chest", s["neck_base"], s["neck_mid"])
        sk.add("neck_02", "neck_01", s["neck_mid"], s["head_base"])
        sk.add("head", "neck_02", s["head_base"], s["head_tip"])
        sk.add("jaw", "head", s["jaw_hinge"], s["jaw_tip"])
        for side, sx in (("L", 1), ("R", -1)):
            e = s["ears"]
            sk.add(f"ear_01_{side}", "head", self._mx(e["rig"][0], sx), self._mx(e["rig"][1], sx))
            sk.add(f"ear_02_{side}", f"ear_01_{side}", self._mx(e["rig"][1], sx), self._mx(e["rig"][2], sx))
            for kind, key in (("fore", "fore_leg"), ("hind", "hind_leg")):
                L = s[key]
                names = (f"upperarm_{side}", f"forearm_{side}", f"forepaw_{side}") if kind == "fore" \
                    else (f"thigh_{side}", f"shin_{side}", f"hindpaw_{side}")
                par = "chest" if kind == "fore" else "pelvis"
                pts = [self._mx(p, sx) for p in L["bone_pts"]]
                sk.add(names[0], par, pts[0], pts[1])
                sk.add(names[1], names[0], pts[1], pts[2])
                sk.add(names[2], names[1], pts[2], pts[3])
        tl = s["tail"]
        names = ["tail_01", "tail_02", "tail_03", "tail_04"]
        par = "pelvis"
        for i, n in enumerate(names):
            a = vlerp(tl["pts"][0], tl["pts"][-1], i / 4.0)
            b = vlerp(tl["pts"][0], tl["pts"][-1], (i + 1) / 4.0)
            sk.add(n, par, a, b)
            par = n
        self.skel = sk
        self.rig = Rig(sk)
        return self

    # ------------------------------------------------------------------- skin
    def build_skin(self):
        """Parametric weighting for the sweep, capsule weighting for the rest."""
        s = self.s
        sk = self.skel
        anchors = {}
        for bn in ("pelvis", "spine_01", "spine_02", "chest", "neck_01", "neck_02", "head"):
            anchors[bn] = _s_along(self.spine_pts, self.skel.bones[sk.index[bn]].head)
        names = list(anchors.keys())
        order = [sk.index[n] for n in names]
        sv = [anchors[n] for n in names]
        n = len(self.sweep_P)
        joints, weights = [], []
        jaw_i = sk.index["jaw"]
        head_i = sk.index["head"]
        for i in range(n):
            ss = self.sweep_s[i]
            # jaw override: underside of the muzzle
            a = self.sweep_angle[i]
            lower = clamp(math.cos(a - math.pi), 0, 1)  # 1 at belly side
            jw = smoothstep(0.90, 0.95, ss) * smoothstep(0.25, 0.7, lower)
            if jw > 0.02:
                joints.append([jaw_i, head_i, 0, 0])
                weights.append([jw, 1 - jw, 0.0, 0.0])
                continue
            # gaussian blend across the anchor s positions
            ws = []
            for k, sa in enumerate(sv):
                d = (ss - sa) / 0.11
                ws.append(math.exp(-d * d))
            top = sorted(range(len(ws)), key=lambda k: -ws[k])[:4]
            tot = sum(ws[k] for k in top)
            if tot < 1e-9:
                k = min(range(len(sv)), key=lambda kk: abs(ss - sv[kk]))
                ws = [0.0] * len(sv)
                ws[k] = 1.0
                top = [k]
                tot = 1.0
            js = [order[k] for k in top]
            wv = [ws[k] / tot for k in top]
            js += [0] * (4 - len(js))
            wv += [0.0] * (4 - len(wv))
            joints.append(js)
            weights.append(wv)
        self.skin["fur"] = (joints, weights)
        # everything else: capsules
        groups = []
        for sx, side in ((1, "L"), (-1, "R")):
            for kind in ("fore", "hind"):
                L = s["fore_leg"] if kind == "fore" else s["hind_leg"]
                pts = [self._mx(p, sx) for p in L["bone_pts"]]
                if kind == "fore":
                    names = [f"upperarm_{side}", f"forearm_{side}", f"forepaw_{side}"]
                else:
                    names = [f"thigh_{side}", f"shin_{side}", f"hindpaw_{side}"]
                groups.append((f"{kind}_{side}", names, L.get("skin_r", 0.07),
                               pts[0], pts[3], 1.8))
        e = s["ears"]
        for sx, side in ((1, "L"), (-1, "R")):
            pts = [self._mx(p, sx) for p in e["pts"]]
            groups.append((f"ear_{side}", [f"ear_01_{side}", f"ear_02_{side}"],
                           e["width"] * 2.2, pts[0], pts[-1], 1.7))
        tl = s["tail"]
        groups.append(("tail", ["tail_01", "tail_02", "tail_03", "tail_04"],
                       tl["radii"][1][1] * 2.4, tl["pts"][0], tl["pts"][-1], 1.7))
        # head details (eyes, nose, detail blobs) ride the head bone
        hb = s["head_base"]; ht = s["head_tip"]
        groups.append(("headfix", ["head"], 0.06, hb, ht, 4.0))
        for mat in self.mb.order:
            if mat in self.skin:
                continue
            g = self.mb.groups[mat]
            # exclude sweep verts already skinned: they are the first block of 'fur'
            joints, weights = skin_vertices(sk, g["pos"], groups)
            self.skin[mat] = (joints, weights)
        # repair: 'fur' also holds limbs/ears/tail geometry. Re-skin those verts.
        g = self.mb.groups["fur"]
        off = len(self.sweep_P)
        if off < len(g["pos"]):
            j2, w2 = skin_vertices(sk, g["pos"][off:], groups)
            j0, w0 = self.skin["fur"]
            self.skin["fur"] = (j0[:off] + j2, w0[:off] + w2)
        # fur shell cards / whiskers: inherit the weights of the nearest coat vertex
        self._transfer_from_sweep(["fur_card", "whisker"])
        return self

    def _transfer_from_sweep(self, mats, chunk=1500):
        """Nearest-neighbour weight transfer from the body sweep (numpy)."""
        import numpy as np
        ref = np.asarray(self.sweep_P, np.float64)
        joints, weights = self.skin["fur"]
        ref_j = np.asarray(joints[:len(self.sweep_P)], np.int32)
        ref_w = np.asarray(weights[:len(self.sweep_P)], np.float64)
        for mat in mats:
            g = self.mb.groups.get(mat)
            if not g or not g["pos"]:
                continue
            P = np.asarray(g["pos"], np.float64)
            oj, ow = [], []
            for i in range(0, len(P), chunk):
                sub = P[i:i + chunk]
                d2 = ((sub[:, None, :] - ref[None, :, :]) ** 2).sum(-1)
                k = d2.argmin(1)
                oj.extend(ref_j[k].tolist())
                ow.extend(ref_w[k].tolist())
            self.skin[mat] = ([tuple(int(x) for x in r) for r in oj],
                              [tuple(float(x) for x in r) for r in ow])
