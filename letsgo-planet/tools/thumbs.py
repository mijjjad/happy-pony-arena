"""Contact sheets for review: every animal, prop family and the planet.

    python3 -m tools.thumbs [--only wolf]
Writes into thumbs/ (gitignored upstream, force-added for this branch so the
review sheets travel with the assets).
"""
import argparse
import os
import random

import numpy as np
from PIL import Image

from .build_animal import AnimalBuilder
from .specs_all import SPECIES
from .world import props as P
from .raster2 import render, sheet
from . import glb as G

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
TEX = os.path.join(ROOT, "assets", "textures")
OUT = os.path.join(ROOT, "thumbs")


def load(path):
    p = path
    if not os.path.exists(p) and p.endswith(".png"):
        p = p[:-4] + ".jpg"
    if not os.path.exists(p):
        return None
    im = Image.open(p)
    if im.mode == "RGBA":
        return np.asarray(im, np.float32) / 255.0
    return np.asarray(im.convert("RGB"), np.float32) / 255.0


def animal_textures(coat):
    t = {}
    t["fur"] = load(os.path.join(TEX, f"{coat}_basecolor.png"))
    t["fur_card"] = load(os.path.join(TEX, f"{coat}_fur_shell.png"))
    t["paw"] = t["fur"]
    t["claw"] = None
    t["eye"] = load(os.path.join(TEX, "eye_atlas.png"))
    return {k: v for k, v in t.items() if v is not None}


def do_animals(only=None):
    os.makedirs(OUT, exist_ok=True)
    for spec in SPECIES:
        if only and spec["id"] not in only:
            continue
        b = AnimalBuilder(spec)
        b.build_sweep().build_limbs().build_head_details().build_tail()
        b.build_fur().build_rig().build_skin()
        tex = animal_textures(spec["coat"])
        tex.setdefault("ear", tex.get("fur"))
        flat = {"fur": (0.5, 0.48, 0.45), "paw": (0.10, 0.09, 0.08),
                "claw": (0.16, 0.14, 0.12), "nose": (0.05, 0.04, 0.04),
                "inner_ear": (0.32, 0.22, 0.20), "eye": (0.4, 0.35, 0.2),
                "eye_white": (0.10, 0.08, 0.06), "eye_rim": (0.05, 0.04, 0.03),
                "whisker": (0.9, 0.88, 0.84), "antler": (0.6, 0.55, 0.44),
                "horn": (0.35, 0.32, 0.28), "tusk": (0.72, 0.70, 0.58),
                "hoof": (0.07, 0.06, 0.05), "ear": (0.5, 0.42, 0.36)}
        views = [("side", 90, 4), ("three-quarter", 145, 10), ("front", 176, 8),
                 ("head", 150, 22)]
        ps = []
        for (nm, yaw, pitch) in views:
            p = os.path.join(OUT, f"_tmp_{spec['id']}_{nm}.png")
            if nm == "head":
                hb = spec["head_base"]
                ht = spec["head_tip"]
                hc = ((hb[0] + ht[0]) / 2, (hb[1] + ht[1]) / 2 + 0.01,
                      (hb[2] + ht[2]) / 2)
                span = max(0.16, abs(hb[2] - ht[2]) * 3.4)
                render(b.mb, p, size=(420, 420), yaw=yaw, pitch=pitch, tex=tex,
                       ptex=True, flat=flat, center=hc, span=span, exposure=1.05)
            else:
                render(b.mb, p, size=(420, 420), yaw=yaw, pitch=pitch, tex=tex,
                       ptex=True, flat=flat, exposure=1.05)
            ps.append(p)
        out = os.path.join(OUT, f"animal_{spec['id']}.png")
        sheet(ps, out, cols=4, cell=420, labels=[v[0] for v in views])
        for p in ps:
            os.remove(p)
        print(out)


PROPS = [
    ("tree_dead_a", lambda r: P.dead_tree(r, 6.4, 0.17, 6, 0.5)),
    ("tree_living_a", lambda r: P.living_tree(r, 7.2, 0.22, 2600, 1.9)),
    ("shrub_a", lambda r: P.shrub(r, 1.0, 320)),
    ("grass_lush", lambda r: P.grass_tuft(r, 9, 0.45, cell="lush_grass")),
    ("fern_a", lambda r: P.fern(r, 0.8, 11)),
    ("rock_a", lambda r: P.rock(r, 0.9, 3)),
    ("boulders", lambda r: P.boulder_cluster(r, 3, 1.5)),
    ("log_fallen", lambda r: P.fallen_log(r, 2.6, 0.24)),
    ("stump", lambda r: P.stump(r, 0.3, 0.45)),
    ("mushrooms", lambda r: P.mushroom(r, 9)),
    ("reed_bed", lambda r: P.reed(r, 12, 1.4)),
    ("feed_pile", lambda r: P.feed_pile(r, 220, 0.6)),
    ("grain_bag", lambda r: P.grain_bag(r, 0.55)),
    ("auto_feeder", lambda r: P.auto_feeder(r)),
    ("water_trough", lambda r: P.water_trough(r)),
    ("well_pump", lambda r: P.well_pump(r)),
    ("salt_lick", lambda r: P.salt_lick(r)),
    ("hide_shelter", lambda r: P.hide_shelter(r)),
    ("fence", lambda r: P.fence_segment(r)),
    ("observe_post", lambda r: P.observe_post(r)),
    ("camera_trap", lambda r: P.camera_trap(r)),
    ("photo_camera", lambda r: P.photo_camera(r)),
    ("glyph_plank", lambda r: P.glyph_plank(r)),
]


def prop_textures():
    """Same material -> texture mapping the exporter uses (prop_export.MAT_TEX).

    Reviewing props with a different mapping than the GLB ships with hides real
    bugs, so the mapping is shared instead of duplicated.
    """
    from .prop_export import MAT_TEX, NO_TEX
    t = {}
    names = ("bark", "plant", "leaf", "wood", "rock", "moss", "metal", "metal_dark",
             "plank", "timber", "sack", "grain", "soil", "water", "concrete", "roof",
             "reed", "grass_card", "lens", "led", "trough", "cam_body", "grip",
             "panel", "screen", "strap", "glyph", "salt", "dark")
    for k in names:
        if k in NO_TEX:
            continue
        f = MAT_TEX.get(k, k)
        v = load(os.path.join(TEX, f"{f}_basecolor.png"))
        if v is not None:
            t[k] = v
    return t


def do_props():
    os.makedirs(OUT, exist_ok=True)
    tex = prop_textures()
    flat = {"mush_cap": (0.5, 0.14, 0.10), "mush_stem": (0.72, 0.70, 0.62),
            "reed_head": (0.30, 0.20, 0.12), "stem": (0.22, 0.26, 0.12),
            "glyph": (0.16, 0.12, 0.09), "glyph_pupil": (0.02, 0.02, 0.02),
            "salt": (0.72, 0.70, 0.62), "dark": (0.03, 0.03, 0.03),
            "panel": (0.06, 0.10, 0.26), "led": (0.2, 0.9, 0.3),
            "screen": (0.16, 0.24, 0.28), "grip": (0.08, 0.08, 0.08),
            "cam_body": (0.12, 0.13, 0.12), "strap": (0.28, 0.27, 0.24),
            "timber": (0.30, 0.22, 0.13),
            "trough": (0.30, 0.40, 0.36), "water": (0.24, 0.38, 0.42),
            "metal": (0.45, 0.47, 0.45), "metal_dark": (0.20, 0.22, 0.22),
            "concrete": (0.55, 0.55, 0.53), "plank": (0.40, 0.30, 0.18),
            "roof": (0.17, 0.18, 0.16), "wood": (0.45, 0.35, 0.22),
            "grain": (0.62, 0.52, 0.30), "soil": (0.26, 0.20, 0.14),
            "sack": (0.70, 0.66, 0.54), "sack_label": (0.36, 0.23, 0.11)}
    rng = random.Random(12)
    ps, labels = [], []
    for nm, fn in PROPS:
        mb = fn(random.Random(abs(hash(nm)) % 9999))
        p = os.path.join(OUT, f"_tmp_prop_{nm}.png")
        render(mb, p, size=(360, 360), yaw=140, pitch=14, tex=tex, ptex=True,
               flat=flat, exposure=1.1)
        ps.append(p)
        labels.append(nm)
    out = os.path.join(OUT, "props_sheet.png")
    sheet(ps, out, cols=6, cell=360, labels=labels)
    for p in ps:
        os.remove(p)
    print(out)


def do_planet():
    os.makedirs(OUT, exist_ok=True)
    from .planet.tri_planet import Planet
    p = Planet(150.0, 7)
    V, N, col, idx, H, D, biome = p.build_mesh(96)
    from .geom import MeshBuilder
    mb = MeshBuilder()
    faces = [(int(a), int(b), int(c)) for a, b, c in idx]
    cols = [tuple(float(x) for x in c) + (1.0,) for c in col]
    mb.add("terrain", [tuple(v) for v in V], [tuple(nn) for nn in N],
           [(0.0, 0.0)] * len(V), cols, faces)
    ps = []
    for yaw, nm in [(90, "a"), (215, "b"), (325, "c")]:
        pth = os.path.join(OUT, f"_tmp_planet_{nm}.png")
        render(mb, pth, size=(460, 460), yaw=yaw, pitch=14, exposure=1.05,
               raw_vcol=True)
        ps.append(pth)
    out = os.path.join(OUT, "planet_views.png")
    sheet(ps, out, cols=3, cell=460, labels=["orbit a", "orbit b", "orbit c"])
    for q in ps:
        os.remove(q)
    print(out)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default=None)
    ap.add_argument("--skip", default="")
    a = ap.parse_args(argv)
    skip = set(s for s in a.skip.split(",") if s)
    if "animals" not in skip:
        do_animals(a.only)
    if "props" not in skip and not a.only:
        do_props()
    if "planet" not in skip and not a.only:
        do_planet()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
