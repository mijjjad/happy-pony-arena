"""One-stop build: textures -> animals -> props -> planet -> manifests.

    python3 -m tools.build_all [--out assets] [--tex 1024] [--quick]

Stages are independent and cache into assets/textures, so re-running after
tuning a single species only rebuilds what changed (pass --only).
"""
import argparse
import json
import os
import sys
import time

from . import texgen
from .specs_all import SPECIES
from .species.palettes import PALETTES
from .build_animal import AnimalBuilder
from .clips import Clips, build_all as build_clips
from .export import export_animal
from .props_registry import registry as prop_registry
from .prop_export import export_props
from .planet.tri_planet import Planet

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def log(msg):
    print(f"[build] {msg}", flush=True)


# --------------------------------------------------------------------- textures
def do_textures(out, size):
    os.makedirs(out, exist_ok=True)
    t0 = time.time()
    made = {}
    for spec in SPECIES:
        coat = spec["coat"]
        if os.path.exists(os.path.join(out, f"{coat}_basecolor.png")) and size == 1024:
            continue
        log(f"fur atlas {coat} ({size}px)")
        made[coat] = texgen.fur_textures(out, coat, size)
        # shell-fur alpha card used by the fur_card material
        texgen.fur_shell_texture(out, coat, size=size, seed=abs(hash(coat)) % 97 + 5)
    log(f"eye atlas")
    texgen.eye_texture(out, [(0.55, 0.42, 0.18), (0.62, 0.48, 0.20), (0.35, 0.30, 0.12)]
                            + [(0.30, 0.44, 0.34)] * 5, size=size // 2)
    log(f"prop materials")
    texgen.prop_textures(out, max(512, size // 2))
    log(f"planet surfaces")
    texgen.planet_surfaces(out, size)
    texgen.splat_controls(out, size // 2)
    log(f"plant atlas")
    texgen.plant_atlas(out, max(768, size))
    log(f"leaf cards")
    texgen.leaf_textures(out, [
        ((0.13, 0.24, 0.10), (0.30, 0.42, 0.16)),
        ((0.10, 0.20, 0.12), (0.22, 0.36, 0.14)),
        ((0.20, 0.26, 0.10), (0.42, 0.44, 0.18)),
        ((0.26, 0.18, 0.08), (0.50, 0.36, 0.14)),
    ], size=size // 2)
    texgen.optimize_textures(out, quality=90)
    log(f"textures done in {time.time() - t0:.1f}s")
    return made


# ---------------------------------------------------------------------- animals
def do_animals(out, tex_dir, only=None):
    os.makedirs(out, exist_ok=True)
    manifest = {}
    for spec in SPECIES:
        if only and spec["id"] not in only:
            continue
        t0 = time.time()
        b = AnimalBuilder(spec)
        b.build_sweep().build_limbs().build_head_details().build_tail()
        b.build_fur().build_rig().build_skin()
        clips = Clips(b.rig, spec)
        anims = build_clips(clips)
        path = os.path.join(out, f"{spec['id']}.glb")
        st = export_animal(path, b, spec, clips, tex_dir, PALETTES[spec["coat"]],
                           anims=anims, notes=spec.get("notes", ""))
        st["clips"] = [a["name"] for a in anims]
        st["cn"] = spec.get("cn")
        st["latin"] = spec.get("latin")
        st["seconds"] = round(time.time() - t0, 1)
        manifest[spec["id"]] = st
        log(f"animal {spec['id']:8s} {st['bytes']/1e6:5.2f} MB  {st['tris']:6d} tris  "
            f"{len(anims):2d} clips  {st['seconds']}s")
    return manifest


# ------------------------------------------------------------------------ props
def do_props(out, tex_dir):
    t0 = time.time()
    idx, stats = export_props(out, tex_dir, prop_registry())
    log(f"props: {len(stats)} props in {len(idx) - 1} families, "
        f"{time.time() - t0:.1f}s")
    return idx


# ----------------------------------------------------------------------- planet
def do_planet(out, res=112):
    t0 = time.time()
    p = Planet(150.0, 7)
    meta = p.write_maps(out, res=1024)
    info = p.write_glb(os.path.join(out, "planet.glb"), n=res, tex_dir=out, maps=True)
    basin = p.write_basin(os.path.join(out, "basin_playable.glb"), res=193)
    meta["planet_mesh"] = info
    meta["basin"] = basin
    json.dump(meta, open(os.path.join(out, "planet_meta.json"), "w"), indent=2)
    log(f"planet: {info['verts']} verts, {info['tris']} tris, "
        f"basin {basin['size_m']:.0f} m across, {time.time() - t0:.1f}s")
    return meta


# ------------------------------------------------------------------------ main
def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=os.path.join(ROOT, "assets"))
    ap.add_argument("--tex", type=int, default=1024)
    ap.add_argument("--only", default="")
    ap.add_argument("--skip-tex", action="store_true")
    ap.add_argument("--skip-animals", action="store_true")
    ap.add_argument("--skip-props", action="store_true")
    ap.add_argument("--skip-planet", action="store_true")
    ap.add_argument("--planet-res", type=int, default=112)
    args = ap.parse_args(argv)
    only = [s for s in args.only.split(",") if s] or None

    tex_dir = os.path.join(args.out, "textures")
    t_all = time.time()
    if not args.skip_tex:
        do_textures(tex_dir, args.tex)
    manifest_path = os.path.join(args.out, "animals", "manifest.json")
    manifest = {}
    if os.path.exists(manifest_path):
        manifest = json.load(open(manifest_path))
    if not args.skip_animals:
        manifest.update(do_animals(os.path.join(args.out, "animals"), tex_dir, only))
        json.dump(manifest, open(manifest_path, "w"), indent=2)
    if not args.skip_props:
        do_props(os.path.join(args.out, "props"), tex_dir)
    if not args.skip_tex and not args.only:
        texgen.optimize_textures(tex_dir, quality=90)
    if not args.skip_planet:
        do_planet(os.path.join(args.out, "planet"), args.planet_res)
    log(f"all done in {time.time() - t_all:.1f}s -> {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
