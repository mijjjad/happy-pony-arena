"""The planet itself: LET GO's whole world in one mesh.

Design: a low-gravity world nobody tends. One central basin (the playable
region), ringed by cliffs; a dry steppe plateau, a mountain chain with the
spire the wolves den under, a canyon cut by the dry river, a marsh that holds
the last standing water, and cold highland behind. All of it baked into one
quad-sphere with per-vertex colour, and the geography exported as a heightmap
+ biome splat so Unity can build a matching Terrain or just use the mesh.

Exports (assets/planet):
  planet.glb            full-detail mesh + proxies, per-vertex vertex colour
  planet_lo.glb         LOD1 (half resolution) for distant orbit view
  heightmap_raw.png     16-bit height, 1024², physically scaled (m)
  biomes_raw.png        R=rock G=dry grass B=lush C=mud  (0..1 masks)
  planet_meta.json      radius, height range, landmarks, orbit params
"""
import json
import math
import os

import numpy as np

from .. import glb as G
from ..glb import GLB, Mesh, Material, Node
from ..noise3 import fbm3, ridged3
from ..mathx import vnorm, vlen, smoothstep as ss1


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a + 1e-12), 0, 1)
    return t * t * (3 - 2 * t)


class Planet:
    """A dead steppe world: dry lakebed, canyon country, two mountain belts,
    crater field, and one sheltered basin where the player begins."""

    R = 150.0
    LANDMARKS = {
        # unit directions -> placed by hand so the reveal from the basin reads well
        "basin": np.array([0.18, 0.30, 0.94]),
        "lakebed": np.array([0.70, -0.10, 0.70]),
        "spire": np.array([-0.55, 0.35, 0.76]),
        "canyon_mouth": np.array([0.30, -0.20, -0.93]),
        "crater_a": np.array([-0.80, 0.55, -0.22]),
        "crater_b": np.array([0.05, 0.86, 0.50]),
        "crater_c": np.array([0.88, 0.42, -0.20]),
    }

    def __init__(self, radius=150.0, seed=7, subdiv=6):
        self.R = radius
        self.seed = seed
        self.subdiv = subdiv
        self.craters = self._make_craters()
        self.ridge_axes = self._make_ridges()

    # ------------------------------------------------------------------ setup
    def _make_craters(self):
        out = []
        spec = [("crater_a", 12.0, 0.26, 0.30), ("crater_b", 17.0, 0.17, 0.34),
                ("crater_c", 9.0, 0.34, 0.22)]
        for name, ang, depth, rim in spec:
            c = self.LANDMARKS[name]
            out.append((c / np.linalg.norm(c), ang, depth, rim))
        # a couple of small satellite craters around each
        rng = np.random.default_rng(self.seed)
        for _ in range(7):
            v = rng.normal(size=3)
            v /= np.linalg.norm(v)
            out.append((v, float(rng.uniform(0.030, 0.070)),
                        float(rng.uniform(1.5, 4.5)), float(rng.uniform(0.08, 0.18))))
        return out

    def _make_ridges(self):
        """Two long mountain belts plus a spur, as great-circle band axes."""
        axes = []
        for i, (a, tilt, amp, width) in enumerate([
                ((-0.90, 0.05, 0.42), 0.0, 1.00, 0.11),
                ((0.35, 0.55, -0.76), 0.0, 0.66, 0.085),
                ((0.72, -0.45, 0.53), 0.0, 0.50, 0.07)]):
            v = np.array(a)
            axes.append((v / np.linalg.norm(v), amp, width))
        return axes

    # ----------------------------------------------------------------- height
    def height(self, d):
        x, y, z = d[..., 0], d[..., 1], d[..., 2]
        seed = self.seed

        # ---- 1. plateau base: broad, slightly tilted steppe
        cont = fbm3(x * 1.4, y * 1.4, z * 1.4, octaves=4, seed=seed) - 0.5
        h = cont * 13.0
        h = h + (fbm3(x * 3.4, y * 3.4, z * 3.4, octaves=3, seed=seed + 9) - 0.5) * 4.5

        # ---- 2. mountain belts: broad smooth swells, lightly serrated on the crest
        mtn = np.zeros_like(h)
        for (axis, amp, width) in self.ridge_axes:
            band = np.abs(x * axis[0] + y * axis[1] + z * axis[2])
            mask = 1.0 - smoothstep(width * 0.20, width * 3.2, band)
            mask = mask * mask
            # long swells along the belt (low frequency -> rounded massifs)
            swell = fbm3(x * 2.2, y * 2.2, z * 2.2, octaves=3, seed=seed + 21)
            swell = smoothstep(0.22, 0.80, swell)
            swell = swell * swell * (3 - 2 * swell)
            pinch = smoothstep(0.15, 0.60, fbm3(x * 1.1, y * 1.1, z * 1.1, octaves=2, seed=seed + 22))
            massif = mask * pinch * swell
            mtn = np.maximum(mtn, massif)
            h = h + amp * massif * 42.0
            # gentle crest serration; small amplitude only, so no needles
            crest = mask * pinch * smoothstep(0.45, 0.95, swell)
            serr = fbm3(x * 13.0, y * 13.0, z * 13.0, octaves=3, seed=seed + 23) - 0.5
            h = h + amp * crest * serr * 3.5
            # talus skirts spread the massifs out at the base
            skirt = 1.0 - smoothstep(width * 1.4, width * 5.0, band)
            h = h + amp * skirt * (fbm3(x * 4.0, y * 4.0, z * 4.0, octaves=3, seed=seed + 24) - 0.35) * 6.0

        # ---- 3. craters
        for (c, rang, depth, rim) in self.craters:
            dot = x * c[0] + y * c[1] + z * c[2]
            t = np.arccos(np.clip(dot, -1, 1)) / rang
            tt = np.clip(t, 0, 1.0)
            bowl = np.where(t < 1.0, -depth * (1.0 - tt * tt) ** 0.8, 0.0)
            rimring = np.exp(-((t - 0.80) ** 2) / 0.030) * rim * 5.0
            ejecta = np.where((t > 1.0) & (t < 1.6), rim * 1.2 * (1.6 - t) / 0.6, 0.0)
            h = h + bowl + rimring + ejecta

        # ---- 4. dry lakebed pan
        lake = self.LANDMARKS["lakebed"]
        lake = lake / np.linalg.norm(lake)
        la = np.arccos(np.clip(x * lake[0] + y * lake[1] + z * lake[2], -1, 1))
        pan = 1.0 - smoothstep(0.085, 0.135, la)
        pan_edge = smoothstep(0.115, 0.150, la) * (1.0 - smoothstep(0.150, 0.190, la))
        h = h * (1.0 - pan * 0.9) + (-15.0) * pan + 5.0 * pan_edge
        h = h + pan * (fbm3(x * 34, y * 34, z * 34, octaves=2, seed=seed + 31) - 0.5) * 1.1

        # ---- 5. canyon
        cax = np.array([0.10, -0.82, 0.56])
        cax = cax / np.linalg.norm(cax)
        warp = (fbm3(x * 3.0, y * 3.0, z * 3.0, octaves=3, seed=seed + 41) - 0.5) * 0.10
        cd = np.abs(x * cax[0] + y * cax[1] + z * cax[2] + warp)
        width = 0.020 + 0.012 * fbm3(x * 8, y * 8, z * 8, octaves=2, seed=seed + 43)
        cut = 1.0 - smoothstep(width * 0.55, width * 2.0, cd)
        h = h - cut * 22.0

        # ---- 6. player basin: a wide, gently dished floor ringed by a low brim
        #         radius 0.19 rad ~= 29 m of open ground for the play loop
        b = self.LANDMARKS["basin"]
        b = b / np.linalg.norm(b)
        ba = np.arccos(np.clip(x * b[0] + y * b[1] + z * b[2], -1, 1))
        basin = 1.0 - smoothstep(0.230, 0.330, ba)
        flat = 1.0 - smoothstep(0.170, 0.285, ba)
        # a shallow dish: relief is damped but the ground keeps gentle rolls,
        # so the player has open sightlines without a bowl under their feet
        h = h * (1.0 - basin * 0.62)
        h = h * (1.0 - flat * 0.55) - 1.4 * flat
        brim = smoothstep(0.300, 0.360, ba) * (1.0 - smoothstep(0.360, 0.450, ba))
        h = h + brim * 7.0

        # ---- 7. fine surface relief, damped on flats so the pans stay pans
        lowmask = 1.0 - pan
        rough = fbm3(x * 22.0, y * 22.0, z * 22.0, octaves=3, seed=seed + 11) - 0.5
        fine = fbm3(x * 60.0, y * 60.0, z * 60.0, octaves=2, seed=seed + 13) - 0.5
        relief = (1.0 - mtn * 0.85) * (0.35 + 0.65 * (1.0 - lowmask))
        h = h + rough * relief * 1.5 + fine * relief * 0.42
        return h

    # ------------------------------------------------------------ geometry
    def cube_sphere(self, n):
        """six n x n direction grids, one per cube face"""
        dirs = []
        for axis in range(3):
            for sign in (-1, 1):
                a = np.linspace(-1, 1, n, endpoint=True)
                u, v = np.meshgrid(a, a, indexing="xy")
                p = np.zeros((n, n, 3))
                p[..., axis] = sign
                p[..., (axis + 1) % 3] = u
                p[..., (axis + 2) % 3] = v
                l = np.linalg.norm(p, axis=-1, keepdims=True)
                dirs.append(p / l)
        return dirs

    def build_mesh(self, n, include_lake=True):
        """Per-face quad-sphere grids.

        Elevation and normals are pure functions of the direction vector, so the
        six patches meet seamlessly without welding: same direction -> same
        position -> same normal. Normals come from finite differences of the
        height field, which keeps the shading smooth on a coarse grid.
        """
        faces = self.cube_sphere(n)
        eps = 1e-3
        Vs, Ns, Cs, Hs, Ds, Bs, Is = [], [], [], [], [], [], []
        base = 0
        for D in faces:
            D = D / np.linalg.norm(D, axis=-1, keepdims=True)
            Df = D.reshape(-1, 3)
            H = self.height(D)
            V = D * (self.R + H)[..., None]
            # tangent frame from a fixed up-ish vector (pole-safe)
            up = np.array([0.0, 1.0, 0.0])
            t1 = np.cross(Df, up)
            bad = np.linalg.norm(t1, axis=1) < 0.05
            t1[bad] = np.cross(Df[bad], np.array([1.0, 0.0, 0.0]))
            t1 /= np.linalg.norm(t1, axis=1, keepdims=True)
            t2 = np.cross(Df, t1)
            D1 = vnorm_rows(Df + t1 * eps)
            D2 = vnorm_rows(Df + t2 * eps)
            V1 = D1 * (self.R + self.height(D1))[:, None]
            V2 = D2 * (self.R + self.height(D2))[:, None]
            V0 = V.reshape(-1, 3)
            N = np.cross(V1 - V0, V2 - V0)
            N /= (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)
            flip = np.sum(N * Df, 1) < 0
            N[flip] *= -1
            # mostly geometric (reads the terrain) with a touch of radial
            N = N * 0.82 + Df * 0.18
            N /= np.linalg.norm(N, axis=1, keepdims=True)
            col, biome = self.paint(Df, H.ravel(), N)
            g = np.arange(n * n).reshape(n, n)
            i0 = g[:-1, :-1].ravel()
            i1 = g[:-1, 1:].ravel()
            i2 = g[1:, 1:].ravel()
            i3 = g[1:, :-1].ravel()
            tri = np.concatenate([np.stack([i0, i1, i2], 1), np.stack([i0, i2, i3], 1)], 0)
            # outward winding must be enforced per face: the cube-sphere axes
            # flip handedness between faces
            t = tri[0]
            fn = np.cross(V0[t[1]] - V0[t[0]], V0[t[2]] - V0[t[0]])
            if np.dot(fn, Df[t[0]]) < 0:
                tri = tri[:, ::-1]
            Vs.append(V0)
            Ns.append(N)
            Cs.append(col)
            Hs.append(H.ravel())
            Ds.append(Df)
            Bs.append(biome)
            Is.append(tri + base)
            base += n * n
        return (np.concatenate(Vs, 0), np.concatenate(Ns, 0), np.concatenate(Cs, 0),
                np.concatenate(Is, 0), np.concatenate(Hs, 0), np.concatenate(Ds, 0),
                np.concatenate(Bs, 0))

    # --------------------------------------------------------------- painting
    def paint(self, D, H, N):
        x, y, z = D[:, 0], D[:, 1], D[:, 2]
        inc = 1 - np.clip(np.sum(N * D, axis=1), 0, 1)
        lowland = smoothstep(-40, -6, H)
        highland = smoothstep(20, 90, H)
        alpine = smoothstep(90, 210, H)
        dry = fbm3(x * 6, y * 6, z * 6, octaves=4, seed=self.seed + 41)
        patches = fbm3(x * 18, y * 18, z * 18, octaves=3, seed=self.seed + 43)
        if dry.ndim == 2:
            dry = dry[:, 0]
        if patches.ndim == 2:
            patches = patches[:, 0]
        # base palette
        soil = np.array([0.36, 0.28, 0.20])
        dryg = np.array([0.47, 0.42, 0.24])
        grays = np.array([0.36, 0.34, 0.31])
        rock = np.array([0.40, 0.38, 0.35])
        dark = np.array([0.24, 0.22, 0.20])
        snow = np.array([0.86, 0.89, 0.93])
        moss = np.array([0.22, 0.29, 0.16])
        mud = np.array([0.26, 0.21, 0.15])
        col = np.tile(soil, (len(H), 1))
        # dry steppe with patchy dead grass
        g = np.clip(dry * 1.3 - 0.2, 0, 1)[:, None]
        col = col * (1 - g * 0.8) + dryg * (g * 0.8)
        # lowland flats get sparse dry stubble
        col = col * (1 - lowland[:, None] * 0.25) + dryg * (lowland[:, None] * 0.25)
        # moss / surviving green in the marsh + shaded slopes
        mg = np.clip(patches * 1.5 - 0.65, 0, 1)[:, None] * (1 - highland[:, None] * 0.7)
        col = col * (1 - mg * 0.6) + moss * (mg * 0.6)
        # rock on steep faces
        st = np.clip(np.ravel(inc) * 2.6, 0, 1)[:, None]
        col = col * (1 - st * 0.85) + rock * (st * 0.85)
        # alpine scree then snow
        col = col * (1 - alpine[:, None] * 0.5) + grays * (alpine[:, None] * 0.5)
        snowm = np.clip((H - 150) / 90.0, 0, 1)[:, None] * (1 - st * 0.7)
        col = col * (1 - snowm) + snow * snowm
        # wet mud where the marsh is
        mm = np.clip(patches * 1.2 - 0.5, 0, 1)[:, None] * (H < -2)[:, None]
        col = col * (1 - mm * 0.7) + mud * (mm * 0.7)
        col = np.clip(col * (0.9 + 0.2 * (np.ravel(patches)[:, None] - 0.5)), 0, 1)
        # biome masks for Unity terrain painting
        alpine_c = np.ravel(alpine)[:, None]
        low_c = np.ravel(lowland)[:, None]
        biome = np.stack([
            np.clip(st[:, 0] * 0.9 + alpine_c[:, 0] * 0.6, 0, 1),
            np.clip(g[:, 0] * 0.8 + low_c[:, 0] * 0.3, 0, 1),
            np.clip(mg[:, 0] * 1.2, 0, 1),
            np.clip(mm[:, 0] * 1.4, 0, 1),
        ], 1)
        return col, biome

    # ---------------------------------------------------------------- export
    def write_glb(self, path, n=112, tex_dir=None, maps=None):
        """Planet mesh, LOD1 and the playable basin shell, into one GLB.

        If tex_dir holds the generated surface maps they are embedded so the
        planet reads correctly in any glTF viewer, not just with our shader.
        """
        V, N, col, idx, H, D, biome = self.build_mesh(n)
        glb = GLB(generator="LETSGO planet forge")

        def tex_idx(fname):
            if not tex_dir:
                return -1
            for cand in (fname, fname[:-4] + ".jpg"):
                p = os.path.join(tex_dir, cand)
                if os.path.exists(p):
                    return glb.add_texture(glb.add_image(p))
            return -1

        bc = tex_idx("planet_albedo.png") if maps else -1
        if bc < 0 and tex_dir:
            bc = tex_idx("dry_dust_basecolor.png")
        nrm = tex_idx("dry_dust_normal.png")
        orm = tex_idx("dry_dust_orm.png")
        mat = Material("planet_terrain", base_color=(1, 1, 1, 1), metallic=0.0,
                       roughness=0.93, base_color_tex=bc, normal_tex=None if nrm < 0 else nrm,
                       mr_tex=None if orm < 0 else orm,
                       extras={"lgp_surface": "planet_terrain",
                               "lgp_vertex_color_dominant": True})
        mi = glb.add_mesh(Mesh("planet_surface",
                              positions=V.tolist(), normals=N.tolist(),
                              uvs=self.equirect_uv(D).tolist(),
                              color=[tuple(float(x) for x in c) + (1.0,) for c in col],
                              indices=idx.ravel().tolist(), material=mat))
        glb.add_node(Node("planet", mesh=mi, extras={
            "lgp_radius": self.R, "lgp_units": "metres",
            "lgp_height_min": float(H.min()), "lgp_height_max": float(H.max()),
            "lgp_biomes": ["rock", "dry_grass", "lush", "mud"],
            "lgp_notes": "vertex-coloured proxy of the heightmap; use Unity Terrain "
                         "for the playable basin, this mesh for orbit / skybox"}))

        # LOD1: half res, same silhouette
        V2, N2, col2, idx2, *_ = self.build_mesh(max(24, n // 2))
        mi2 = glb.add_mesh(Mesh("planet_surface_lod1",
                               positions=V2.tolist(), normals=N2.tolist(),
                               uvs=self.equirect_uv(V2 / np.linalg.norm(V2, axis=1, keepdims=True)).tolist(),
                               color=[tuple(float(x) for x in c) + (1.0,) for c in col2],
                               indices=idx2.ravel().tolist(), material=mat))
        glb.add_node(Node("planet_lod1", mesh=mi2, translation=(0, 0, 0),
                          extras={"lgp_lod": 1}))
        glb.write(path)
        return dict(path=path, verts=int(len(V)), tris=int(len(idx)),
                    hmin=float(H.min()), hmax=float(H.max()))

    def write_basin(self, path, center_dir=None, radius_deg=12.0, res=257):
        """Unity-ready playable tile: a square patch of the basin, centred on it,
        with a vertex-coloured mesh and a matching heightmap."""
        if center_dir is None:
            center_dir = self.LANDMARKS["basin"]
        c = np.asarray(center_dir, float)
        c /= np.linalg.norm(c)
        # local east/north frame
        up = c
        east = np.cross(np.array([0.0, 1.0, 0.0]), up)
        east /= np.linalg.norm(east)
        north = np.cross(up, east)
        half = np.tan(np.radians(radius_deg)) * self.R      # metres from centre
        xs = np.linspace(-half, half, res)
        ys = np.linspace(-half, half, res)
        X, Y = np.meshgrid(xs, ys)
        # gnomonic-ish projection back onto the sphere
        D = (c[None, None, :] * self.R
             + east[None, None, :] * X[..., None]
             + north[None, None, :] * Y[..., None])
        D = D / np.linalg.norm(D, axis=-1, keepdims=True)
        H = self.height(D)
        V = (c[None, None, :] * self.R + east[None, None, :] * X[..., None]
             + north[None, None, :] * Y[..., None])
        V = V - c[None, None, :] * self.R + c[None, None, :] * 0.0  # local frame, y up
        # express in a Y-up local frame: x=east, y=up, z=-north
        Vloc = np.stack([X, H - H.mean(), -Y], -1)
        Nn = np.zeros_like(Vloc)
        gx = np.gradient(Vloc, axis=1)
        gy = np.gradient(Vloc, axis=0)
        Nn = np.cross(gy, gx)
        Nn /= (np.linalg.norm(Nn, axis=-1, keepdims=True) + 1e-9)
        Nn[..., 0] *= -1
        Nn[..., 2] *= -1
        # ensure +Y up
        flip = Nn[..., 1] < 0
        Nn[flip] *= -1
        Df = D.reshape(-1, 3)
        col, biome = self.paint(Df, H.ravel(), Nn.reshape(-1, 3))
        g = np.arange(res * res).reshape(res, res)
        i0 = g[:-1, :-1].ravel(); i1 = g[:-1, 1:].ravel()
        i2 = g[1:, 1:].ravel(); i3 = g[1:, :-1].ravel()
        tri = np.concatenate([np.stack([i0, i3, i2], 1), np.stack([i0, i2, i1], 1)], 0)
        glb = GLB(generator="LETSGO planet forge")
        # vertex coloured only: base_color_tex=-1, otherwise the material points
        # at texture 0 in a file that has no textures at all (invalid glTF, and
        # glTFast/three both refuse to load the mesh)
        mat = Material("basin_terrain", roughness=0.93, base_color_tex=-1,
                       extras={"lgp_surface": "planet_terrain"})
        uvs = np.stack([(X.ravel() / (2 * half) + 0.5), (Y.ravel() / (2 * half) + 0.5)], 1)
        mi = glb.add_mesh(Mesh("basin_terrain", positions=Vloc.reshape(-1, 3).tolist(),
                              normals=Nn.reshape(-1, 3).tolist(), uvs=uvs.tolist(),
                              color=[tuple(float(x) for x in cc) + (1.0,) for cc in col],
                              indices=tri.ravel().tolist(), material=mat))
        glb.add_node(Node("basin_terrain", mesh=mi, extras={
            "lgp_size_m": float(2 * half), "lgp_res": res,
            "lgp_height_min": float(H.min()), "lgp_height_max": float(H.max()),
            "lgp_height_mean": float(H.mean()),
            "lgp_center_dir": [float(v) for v in c]}))
        glb.write(path)
        # Matching 16-bit heightmap in the *same local frame*. Unity's Terrain
        # builder needs this: resampling the equirectangular planet map into a
        # 64 m tile would squash the whole world into the play area.
        splat_path = os.path.join(os.path.dirname(path), "basin_splat.png")
        from PIL import Image as _Img
        bio = (np.clip(biome.reshape(res, res, 4), 0, 1) * 255).astype(np.uint8)
        _Img.fromarray(bio, "RGBA").save(splat_path)
        hm_path = os.path.join(os.path.dirname(path), "basin_heightmap_r16.png")
        hl = Vloc[..., 1]
        hn = (hl - hl.min()) / max(1e-6, (hl.max() - hl.min()))
        from PIL import Image as _Img
        # uint16 arrays go to disk as genuine 16-bit PNGs (PIL keeps the dtype)
        _Img.fromarray((hn * 65535.0).astype(np.uint16)).save(hm_path)
        return dict(path=path, size_m=float(2 * half), res=res,
                    hmin=float(hl.min()), hmax=float(hl.max()),
                    heightmap=os.path.basename(hm_path),
                    splat=os.path.basename(splat_path))

    def equirect_uv(self, D):
        u = (np.arctan2(D[:, 2], D[:, 0]) / (2 * math.pi)) % 1.0
        v = 0.5 - np.arcsin(np.clip(D[:, 1], -1, 1)) / math.pi
        return np.stack([u, v], 1)

    def write_maps(self, out_dir, res=1024):
        os.makedirs(out_dir, exist_ok=True)
        u = (np.arange(res) + 0.5) / res * 2 * math.pi - math.pi
        v = (np.arange(res) + 0.5) / res * math.pi - math.pi / 2
        UU, VV = np.meshgrid(u, v)
        D = np.stack([np.cos(VV) * np.cos(UU), np.sin(VV), np.cos(VV) * np.sin(UU)], -1)
        Df = D.reshape(-1, 3)
        H = self.height(Df).reshape(res, res)
        Vn = Df * (self.R + H.ravel())[:, None]
        # normals
        eps = 1e-4
        tx = np.stack([-np.sin(VV) * np.cos(UU), np.zeros_like(UU), np.cos(VV) * np.cos(UU)], -1).reshape(-1, 3)
        tx /= np.linalg.norm(tx, axis=1, keepdims=True) + 1e-9
        ty = np.cross(Df, tx)
        D1 = vnorm_rows(Df + tx * eps)
        D2 = vnorm_rows(Df + ty * eps)
        V1 = D1 * (self.R + self.height(D1))[:, None]
        V2 = D2 * (self.R + self.height(D2))[:, None]
        N = np.cross(V1 - Vn, V2 - Vn)
        N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
        flip = np.sum(N * Df, 1) < 0
        N[flip] *= -1
        col, biome = self.paint(Df, H.ravel(), N)
        from PIL import Image
        hn = (H - H.min()) / (H.max() - H.min() + 1e-9)
        img16 = (np.clip(hn, 0, 1) * 65535).astype(np.uint16)
        Image.fromarray(img16).save(os.path.join(out_dir, "heightmap_r16.png"))
        bio = (np.clip(biome.reshape(res, res, 4), 0, 1) * 255).astype(np.uint8)
        Image.fromarray(bio, "RGBA").save(os.path.join(out_dir, "biomes_raw.png"))
        Image.fromarray((np.clip(col.reshape(res, res, 3), 0, 1) * 255).astype(np.uint8)).save(
            os.path.join(out_dir, "planet_albedo.png"))
        meta = dict(radius_m=self.R, height_min_m=float(H.min()), height_max_m=float(H.max()),
                    heightmap="heightmap_r16.png", heightmap_res=res,
                    biomes="biomes_raw.png", albedo="planet_albedo.png",
                    biome_channels=["rock", "dry_grass", "lush", "mud"],
                    note="heightmap covers the full sphere in equirectangular "
                         "projection; multiply by (max-min) and add min to get metres")
        json.dump(meta, open(os.path.join(out_dir, "planet_meta.json"), "w"), indent=2)
        return meta


def _blur2(H):
    """5-tap smooth blur on a 2D grid (wraps nowhere: clamps edges)."""
    H = (H + np.roll(H, 1, 0) + np.roll(H, -1, 0) + np.roll(H, 1, 1) + np.roll(H, -1, 1)) / 5.0
    return H


def vnorm_rows(a):
    n = np.linalg.norm(a, axis=-1, keepdims=True)
    return a / (n + 1e-12)
