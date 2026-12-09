"""Render the playable basin in each world state (dry / restored / anomaly).

    python3 -m tools.render_scene [--state dry] [--size 900]

Outputs thumbs/scene_<state>.png. These are layout checks, not final art:
they use the same soft rasterizer as the animal previews so we can judge
silhouette, density and composition quickly.
"""
import argparse
import math
import os
import random
import sys

import numpy as np

from .scene import BasinMap, basin_mesh, place
from .world import props as P
from .raster2 import render
from .planet.tri_planet import Planet

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def build_state(state, seed=5, tex=None):
    rng = random.Random(seed)
    bmap = BasinMap(Planet(150.0, 7), res=257)
    ground = {"dry": (0.40, 0.34, 0.24), "restored": (0.26, 0.32, 0.18),
              "anomaly": (0.16, 0.15, 0.14)}[state]
    mb = basin_mesh(bmap, color=ground, res=113)

    def drop(prop, x, z, s=1.0):
        y = bmap.height(x, z)
        place(mb, prop, x, y, z, rng.uniform(0, math.tau), s)

    # rocks are everywhere in every state
    for (x, y, z) in bmap.scatter(rng, 16, max_slope=0.5, avoid_center=4):
        drop(P.rock(rng, rng.uniform(0.25, 1.0), 2), x, z)
    for (x, y, z) in bmap.scatter(rng, 2, max_slope=0.45):
        drop(P.boulder_cluster(rng, 3, 1.4), x, z)

    if state == "dry":
        for (x, y, z) in bmap.scatter(rng, 10, avoid_center=4):
            drop(P.dead_tree(rng, rng.uniform(3.5, 7.0), 0.15, 5), x, z)
        for (x, y, z) in bmap.scatter(rng, 44, avoid_center=3):
            drop(P.dead_bush(rng, rng.uniform(0.6, 1.3), 20), x, z)
        # dry grass is the only thing alive in this state: it has to read as
        # stubble across the whole basin, not as a handful of black specks
        for (x, y, z) in bmap.scatter(rng, 700, avoid_center=1.5, max_slope=0.8):
            drop(P.grass_tuft(rng, 12, rng.uniform(0.55, 0.85), cell="dry_grass"), x, z)
        for (x, y, z) in bmap.scatter(rng, 3):
            drop(P.stump(rng, 0.3, 0.4), x, z)
        # player: a feed pile over a hide
        drop(P.hide_shelter(rng), -9, 7)
        drop(P.feed_pile(rng, 200, 0.6), -4.5, 5.5)
        drop(P.observe_post(rng), 12, -4)
    elif state == "restored":
        for (x, y, z) in bmap.scatter(rng, 22, avoid_center=4):
            drop(P.living_tree(rng, rng.uniform(4.5, 8.5), 0.22,
                               rng.randint(2600, 3600), 2.2), x, z)
        for (x, y, z) in bmap.scatter(rng, 26, avoid_center=2):
            drop(P.shrub(rng, rng.uniform(0.5, 1.1), rng.randint(250, 420)), x, z)
        for (x, y, z) in bmap.scatter(rng, 700, avoid_center=1.5, max_slope=0.8):
            drop(P.grass_tuft(rng, 12, rng.uniform(0.45, 0.75), cell="lush_grass"), x, z)
        for (x, y, z) in bmap.scatter(rng, 22, avoid_center=2):
            drop(P.fern(rng, rng.uniform(0.5, 0.9), 11), x, z)
        for (x, y, z) in bmap.scatter(rng, 5):
            drop(P.mushroom(rng, 7), x, z)
        drop(P.water_trough(rng), -6, 4.5)
        drop(P.feed_pile(rng, 240, 0.7), -3.2, 3.5)
        drop(P.observe_post(rng), 13, -5)
        drop(P.hide_shelter(rng), -12, 8)
        for k in range(3):
            drop(P.fence_segment(rng), -2 + k * 2.4, 9.5)
    else:  # anomaly — the four broken frames: a dead ring of trees, glyph
        # planks turned to face the middle, everything grey and ash-dusted
        for (x, y, z) in bmap.scatter(rng, 6, avoid_center=5):
            drop(P.dead_tree(rng, rng.uniform(5, 9), 0.22, 7, 0.8), x, z)
        for (x, y, z) in bmap.scatter(rng, 40, avoid_center=2):
            drop(P.dead_bush(rng, rng.uniform(0.6, 1.4), 26), x, z)
        # planks ring the middle and face it (a circle you walk into)
        for k in range(7):
            a = k / 7 * math.tau + 0.3
            drop(P.glyph_plank(rng), math.cos(a) * 11.0, math.sin(a) * 11.0)
        drop(P.observe_post(rng), 12, -4)
    return mb, bmap


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--state", default="dry")
    ap.add_argument("--size", type=int, default=900)
    ap.add_argument("--out", default=os.path.join(ROOT, "thumbs"))
    ap.add_argument("--yaw", type=float, default=205.0)
    ap.add_argument("--pitch", type=float, default=26.0)
    args = ap.parse_args(argv)
    os.makedirs(args.out, exist_ok=True)
    tex = {}
    tdir = os.path.join(ROOT, "assets", "textures")
    from PIL import Image
    for key, f in (("leaf", "leaf_atlas_basecolor.png"), ("plant", "plant_atlas_basecolor.png"),
                   ("grass_card", "plant_atlas_basecolor.png"), ("reed", "plant_atlas_basecolor.png")):
        p = os.path.join(tdir, f)
        if os.path.exists(p):
            tex[key] = np.asarray(Image.open(p).convert("RGBA"), np.float32) / 255.0
    mb, bmap = build_state(args.state)
    ground = {"dry": (0.40, 0.34, 0.22), "restored": (0.26, 0.34, 0.16),
              "anomaly": (0.20, 0.20, 0.19)}.get(args.state, (0.34, 0.36, 0.20))
    flat = {"terrain": ground,
            "bark": (0.26, 0.20, 0.14), "timber": (0.30, 0.22, 0.13),
            "plank": (0.36, 0.27, 0.16), "rock": (0.30, 0.29, 0.27),
            "moss": (0.16, 0.26, 0.12), "wood": (0.42, 0.33, 0.22),
            "metal": (0.45, 0.47, 0.45), "metal_dark": (0.20, 0.22, 0.22),
            "trough": (0.24, 0.32, 0.28), "water": (0.24, 0.38, 0.42),
            "roof": (0.16, 0.17, 0.15), "dark": (0.03, 0.03, 0.03),
            "concrete": (0.52, 0.52, 0.50), "salt": (0.70, 0.68, 0.60),
            "sack": (0.68, 0.64, 0.52), "sack_label": (0.35, 0.22, 0.10),
            "grain": (0.60, 0.50, 0.28), "soil": (0.26, 0.20, 0.14),
            "panel": (0.06, 0.10, 0.26), "led": (0.2, 0.9, 0.3),
            "cam_body": (0.12, 0.13, 0.12), "lens": (0.05, 0.05, 0.07),
            "strap": (0.20, 0.18, 0.16), "grip": (0.08, 0.08, 0.08),
            "screen": (0.16, 0.24, 0.28), "mush_cap": (0.50, 0.14, 0.10),
            "mush_stem": (0.72, 0.70, 0.62), "reed_head": (0.30, 0.20, 0.12),
            "glyph": (0.16, 0.12, 0.09), "glyph_pupil": (0.04, 0.04, 0.04),
            "stem": (0.22, 0.26, 0.12)}
    path = os.path.join(args.out, f"scene_{args.state}.png")
    render(mb, path, size=(args.size, int(args.size * 0.56)), yaw=args.yaw,
           pitch=args.pitch, ss=2, tex=tex, ptex=True, flat=flat,
           center=(0, 0.4, 0), span=34,
           exposure={"dry": 1.0, "restored": 0.95, "anomaly": 1.25}[args.state],
           bg=(0.06, 0.07, 0.09))
    print(path)
    return path


if __name__ == "__main__":
    main()
