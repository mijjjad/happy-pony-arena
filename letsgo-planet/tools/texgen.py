"""Procedural PBR texture forge (numpy + Pillow).

Everything is tileable. We generate:

  * fur atlas      — base colour, height (-> normal), AO/rough/metal packed
  * eye atlas      — sclera + iris + pupil
  * detail maps    — bark, leaf, rock, gravel, soil, moss, grass, snow, ash
  * fur shell      — alpha-tested downy strands for the shell-fur shader

Color conventions: sRGB images for base colour, linear for the rest.
"""
import os

import numpy as np
from PIL import Image


# ------------------------------------------------------------------ utilities
def rng(seed):
    return np.random.default_rng(seed)


def _value_noise(n, freq, r, fy=None):
    """Tileable value noise: random lattice of fy x freq, smooth-interpolated."""
    fy = freq if fy is None else fy
    g = r.random((fy, freq)).astype(np.float32)
    ys = np.arange(n, dtype=np.float32) * fy / n
    xs = np.arange(n, dtype=np.float32) * freq / n
    y0 = np.floor(ys).astype(np.int64) % fy
    x0 = np.floor(xs).astype(np.int64) % freq
    y1 = (y0 + 1) % fy
    x1 = (x0 + 1) % freq
    fy = (ys - np.floor(ys))[:, None]
    fx = (xs - np.floor(xs))[None, :]
    fy = fy * fy * (3 - 2 * fy)
    fx = fx * fx * (3 - 2 * fx)
    a = g[np.ix_(y0, x0)]
    b = g[np.ix_(y0, x1)]
    c = g[np.ix_(y1, x0)]
    d = g[np.ix_(y1, x1)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy


def fbm(n, base_freq=4, octaves=5, gain=0.5, lacunarity=2.0, seed=1, aniso=(1.0, 1.0)):
    r = rng(seed)
    out = np.zeros((n, n), np.float32)
    amp = 1.0
    tot = 0.0
    f = base_freq
    for o in range(octaves):
        fx = max(1, int(f * aniso[0]))
        fy = max(1, int(f * aniso[1]))
        layer = _value_noise(n, fx, rng(seed * 131 + o * 17), fy)
        out += layer * amp
        tot += amp
        amp *= gain
        f *= lacunarity
    out /= tot
    return np.clip(out, 0, 1)


def normal_from_height(h, strength=2.0, wrap=True):
    if wrap:
        dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * 0.5
        dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * 0.5
    else:
        dx = np.gradient(h, axis=1) * 0.5
        dy = np.gradient(h, axis=0) * 0.5
    nx = -dx * strength
    ny = -dy * strength
    nz = np.ones_like(h)
    l = np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack([nx / l * 0.5 + 0.5, ny / l * 0.5 + 0.5, nz / l * 0.5 + 0.5], -1)


def save_png(path, arr, srgb=True):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    a = np.clip(arr, 0, 1)
    if a.ndim == 2:
        a = np.stack([a] * 3, -1)
    if a.shape[-1] == 4:
        img = Image.fromarray((a * 255 + 0.5).astype(np.uint8), "RGBA")
    else:
        img = Image.fromarray((a * 255 + 0.5).astype(np.uint8), "RGB")
    img.save(path, optimize=True)
    return path


def save_jpg(path, arr, q=92):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    a = np.clip(arr, 0, 1)
    if a.ndim == 3 and a.shape[-1] == 4:
        a = a[..., :3]
    Image.fromarray((a * 255 + 0.5).astype(np.uint8), "RGB").save(path, quality=q)
    return path


# textures that must stay PNG because they carry an alpha channel
ALPHA_TEX = {"leaf_atlas_basecolor", "plant_atlas_basecolor", "leaf_atlas_alpha"}


def optimize_textures(out_dir, quality=90, verbose=True):
    """Convert opaque textures to JPEG and drop the source PNGs.

    glTF embeds whatever bytes we hand it, and a 1k normal map compresses ~10x
    as JPEG with no visible loss at this detail level. Alpha textures (plant
    cards, fur shells) stay PNG.
    """
    total = 0
    for f in sorted(os.listdir(out_dir)):
        stem = f[:-4] if f.endswith(".png") else None
        if not stem or stem.endswith(("_normal", "_orm", "_height")) is False and False:
            pass
        if not f.endswith(".png"):
            continue
        stem = f[:-4]
        if stem in ALPHA_TEX or stem.endswith("_fur_shell") or stem.endswith("_shell"):
            total += os.path.getsize(os.path.join(out_dir, f))
            continue
        src = os.path.join(out_dir, f)
        im = Image.open(src)
        if im.mode == "RGBA":
            a = np.asarray(im)[..., 3]
            if a.min() < 250:
                total += os.path.getsize(src)
                continue
        im = im.convert("RGB")
        dst = os.path.join(out_dir, stem + ".jpg")
        im.save(dst, quality=quality, optimize=True, progressive=False)
        os.remove(src)
        total += os.path.getsize(dst)
    if verbose:
        print(f"[texgen] textures compressed to {total / 1e6:.1f} MB in {out_dir}")
    return total


def hex2rgb(h):
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)], np.float32)


def srgb_to_lin(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.asarray(c, np.float32)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.clip(c, 0, None), 1 / 2.4) - 0.055)


def smoothstep(a, b, x):
    t = np.clip((np.asarray(x, np.float32) - a) / (b - a + 1e-9), 0, 1)
    return t * t * (3 - 2 * t)


def box_blur(a, r):
    """Cheap box blur through PIL (fast C loop)."""
    if r <= 0:
        return a
    img = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    return np.array(img.filter(_GaussianBlur(r)), np.float32) / 255.0


from PIL import ImageFilter as _IF


def _GaussianBlur(r):
    return _IF.GaussianBlur(r)


# --------------------------------------------------------------- fur / hides
FUR_LIB = {
    # The brief calls for a cold, blue-cast wolf: slate grey-brown guard hairs,
    # a blue-black saddle and a pale blue-grey underside.
    "wolf": dict(
        base="#59616d", base2="#7c786f", belly="#c2c4c2", back="#272e3a",
        legs="#6a6e75", legs_tip="#161b23", mask="#cbd0d4", muzzle="#dfe2e4",
        tail_tip="#12161c", stripe="#242c39", stripes="saddle",
        rough=0.74, sheen=0.32, agouti=0.95, seed=11,
    ),
    "deer": dict(
        base="#7d5530", base2="#96643a", belly="#ddd0b8", back="#6a4726",
        legs="#a87f52", legs_tip="#241e19", mask="#cfc0a6", muzzle="#e8dfcc",
        tail_tip="#f2ece0", stripe="#b08d63", stripes="none",
        rough=0.68, sheen=0.18, agouti=0.40, seed=23,
    ),
    "fox": dict(
        base="#b8512a", base2="#c96b31", belly="#f2e8da", back="#9c3f1e",
        legs="#2a231d", legs_tip="#16110d", mask="#f5ede0", muzzle="#fbf6ee",
        tail_tip="#f7f2e8", stripe="#d98a4f", stripes="none",
        rough=0.7, sheen=0.28, agouti=0.25, seed=37,
    ),
    # brown bear: warm grizzled body, legs only a couple of stops darker
    # (real bears are NOT black-stockinged like foxes — that read wrong)
    "bear": dict(
        base="#6b5138", base2="#836446", belly="#7d6246", back="#4a3826",
        legs="#5b442e", legs_tip="#33261a", mask="#8a6a49", muzzle="#b08d63",
        tail_tip="#5a452e", stripe="#4a3826", stripes="none",
        rough=0.8, sheen=0.14, agouti=0.5, seed=51,
    ),
    "lagomorph": dict(
        base="#8a7a5e", base2="#a08d6c", belly="#cfc6b2", back="#6f6249",
        legs="#9c8c6c", legs_tip="#7d6f56", mask="#b6a98e", muzzle="#ded5c2",
        tail_tip="#f4efe4", stripe="#7c6e53", stripes="ticked",
        rough=0.78, sheen=0.16, agouti=0.9, seed=67,
    ),
    "bird": dict(
        base="#5b5348", base2="#7a6d5c", belly="#b9ad96", back="#3a332b",
        legs="#c9a44a", legs_tip="#8a6a2b", mask="#8a7b66", muzzle="#d8c8a8",
        tail_tip="#2c2620", stripe="#4a4136", stripes="spots",
        rough=0.62, sheen=0.3, agouti=1.0, seed=79,
    ),
    "boar": dict(
        base="#4a4038", base2="#5b4d40", belly="#6b5c4c", back="#332b24",
        legs="#3b322a", legs_tip="#1d1813", mask="#5a4c3d", muzzle="#7a6a58",
        tail_tip="#2a231c", stripe="#3a322a", stripes="none",
        rough=0.85, sheen=0.1, agouti=0.6, seed=83,
    ),
}


def fur_textures(out_dir, kind, size=2048, seed=None, name=None, layout=True):
    """Coat atlas matching tools/layout.py:

        TORSO  v:0 belly -> v:1 spine      HEAD  (u,v) spherical, v:1 skull top
        LEGS   v:0 hoof/paw -> v:1 hip     TAIL  v:0 base -> v:1 tip

    Every gradient is smooth and mottled, so no hard rectangles are visible on
    the animal; region boundaries sit inside the atlas rectangles.
    """
    from .layout import TORSO, HEAD, TAIL, LEGS
    spec = FUR_LIB[kind]
    sd = spec["seed"] if seed is None else seed
    name = name or kind
    r = rng(sd)
    n = size
    Y, X = np.mgrid[0:n, 0:n].astype(np.float32) / (n - 1)
    V = 1.0 - Y          # texture row 0 is the top of the image = v 1

    mott = fbm(n, base_freq=6, octaves=5, seed=sd, aniso=(1.0, 2.2))
    fine = fbm(n, base_freq=40, octaves=3, seed=sd + 1, aniso=(1.0, 5.0))
    strands = fbm(n, base_freq=110, octaves=3, seed=sd + 2, aniso=(1.0, 16.0))
    grain = r.random((n, n)).astype(np.float32)

    base = hex2rgb(spec["base"]); base2 = hex2rgb(spec["base2"])
    back = hex2rgb(spec["back"]); belly = hex2rgb(spec["belly"])
    legs = hex2rgb(spec["legs"]); legs_tip = hex2rgb(spec["legs_tip"])
    mask = hex2rgb(spec["mask"]); muzzle = hex2rgb(spec["muzzle"])
    tail_tip = hex2rgb(spec["tail_tip"]); stripe = hex2rgb(spec["stripe"])

    def rect_sel(rect):
        u0, v0, u1, v1 = rect
        return (X >= u0 - 0.002) & (X <= u1 + 0.002) & (V >= v0 - 0.002) & (V <= v1 + 0.002)

    def local_v(rect):
        u0, v0, u1, v1 = rect
        return np.clip((V - v0) / max(1e-6, (v1 - v0)), 0, 1)

    # ---- torso: belly -> flank -> dark dorsal saddle
    tv = local_v(TORSO)
    m = rect_sel(TORSO)
    fl = np.clip(tv * 1.15 - 0.08, 0, 1)[..., None]
    col = base[None, None, :] * (1 - fl) + base2[None, None, :] * fl
    bel = (1 - np.clip(tv / 0.24, 0, 1))[..., None] * (0.6 + 0.4 * mott[..., None])
    col = col * (1 - bel * 0.85) + belly[None, None, :] * bel * 0.85
    sad = np.clip((tv - 0.58) / 0.42, 0, 1)[..., None] ** 1.3
    sad = sad * (0.55 + 0.45 * mott[..., None])
    col = col * (1 - sad * 0.65) + back[None, None, :] * sad * 0.65
    if spec["stripes"] == "saddle":
        # guard-hair band along the spine, broken up
        band = np.clip((tv - 0.74) / 0.26, 0, 1) * (0.4 + 0.6 * fbm(n, 14, 3, seed=sd + 9))
        col = col * (1 - band[..., None] * 0.35) + stripe[None, None, :] * band[..., None] * 0.35
    elif spec["stripes"] == "spots":
        sp = (fbm(n, 26, 2, seed=sd + 4) > 0.68).astype(np.float32) * 0.5
        col = col * (1 - sp[..., None]) + stripe[None, None, :] * sp[..., None]

    # ---- head: skull top darker (mask), muzzle pale
    hv = local_v(HEAD)
    mh = rect_sel(HEAD)
    hcol = mask[None, None, :] * (1 - (hv[..., None] * 0.6)) + back[None, None, :] * (hv[..., None] * 0.6)
    muz = np.clip((0.42 - hv) / 0.42, 0, 1)[..., None] ** 1.2
    hcol = hcol * (1 - muz * 0.8) + muzzle[None, None, :] * muz * 0.8
    col = np.where(mh[..., None], hcol, col)

    # ---- legs: coat colour fading to dark paw, with a pale inner-leg band
    lv = local_v(LEGS)
    ml = rect_sel(LEGS)
    lcol = legs[None, None, :] * (0.85 + 0.3 * mott[..., None])
    # hips blend into the coat, the lower leg darkens to the "sock"
    hipw = (1 - np.clip(lv / 0.45, 0, 1))[..., None]
    lcol = lcol * (1 - hipw * 0.55) + base[None, None, :] * hipw * 0.55
    dark = np.clip((lv - 0.55) / 0.45, 0, 1)[..., None] ** 1.3
    lcol = lcol * (1 - dark * 0.92) + legs_tip[None, None, :] * dark * 0.92
    inner = (np.clip((0.28 - X) / 0.28, 0, 1))[..., None] * (np.clip((lv - 0.3) / 0.3, 0, 1) *
             (1 - np.clip((lv - 0.75) / 0.25, 0, 1)))[..., None] * 0.3
    lcol = lcol * (1 - inner) + belly[None, None, :] * inner
    col = np.where(ml[..., None], lcol, col)

    # ---- tail: base coat, dark tip
    tvv = local_v(TAIL)
    mt = rect_sel(TAIL)
    tcol = base[None, None, :] * (0.9 + 0.2 * mott[..., None])
    tip = np.clip((tvv - 0.62) / 0.38, 0, 1)[..., None] ** 1.4
    tcol = tcol * (1 - tip * 0.95) + tail_tip[None, None, :] * tip * 0.95
    col = np.where(mt[..., None], tcol, col)

    # ---- global hair detail: agouti banding + strand relief
    ag = np.clip((spec["agouti"] * (strands * 0.8 + fine * 0.35 - 0.25)), 0, 1)[..., None]
    col = col * (1 - ag * 0.30) + np.clip(col * 1.45 + 0.015, 0, 1) * ag * 0.30
    col = np.clip(col + (strands[..., None] - 0.5) * 0.06 + (grain[..., None] - 0.5) * 0.012, 0, 1)

    height = np.clip(strands * 0.72 + fine * 0.28, 0, 1)
    normal = normal_from_height(height, strength=2.4)
    ao = np.clip(box_blur(0.74 + 0.26 * height, 2) * 1.06, 0, 1)
    rough = np.clip(spec["rough"] + 0.09 * (grain - 0.5) + 0.05 * (mott - 0.5), 0.2, 1.0)
    mr = np.stack([ao, rough, np.zeros_like(ao)], -1)

    os.makedirs(out_dir, exist_ok=True)
    save_png(os.path.join(out_dir, f"{name}_basecolor.png"), col)
    save_png(os.path.join(out_dir, f"{name}_normal.png"), normal)
    save_png(os.path.join(out_dir, f"{name}_orm.png"), mr)
    save_png(os.path.join(out_dir, f"{name}_height.png"), height)
    return dict(basecolor=f"{name}_basecolor.png", normal=f"{name}_normal.png",
                orm=f"{name}_orm.png", height=f"{name}_height.png")


def fur_shell_texture(out_dir, name, size=1024, seed=5, density=0.55, basecolor=None):
    """Alpha card for shell fur: strand mask in A, the coat colour in RGB.

    The RGB half matters: the fur cards are rendered with this texture, so if it
    were plain white every animal would look bleached. We resample the coat
    atlas into the shell map so cards carry the same colour as the skin.
    """
    n = size
    r = rng(seed)
    cols = r.random((n // 4, n // 4)).astype(np.float32)
    img = np.array(Image.fromarray((cols * 255).astype(np.uint8)).resize((n, n), Image.BICUBIC),
                   np.float32) / 255.0
    strand = fbm(n, 130, 3, seed=seed + 3, aniso=(1.0, 34.0))
    a = smoothstep(density, 1.0, img * 0.55 + strand * 0.65)
    # soft tips: strands fade out toward the end of the card
    rgb = None
    if basecolor is None:
        for cand in (f"{name}_basecolor.png", f"{name}_basecolor.jpg"):
            p = os.path.join(out_dir, cand)
            if os.path.exists(p):
                basecolor = p
                break
    if basecolor and os.path.exists(basecolor):
        im = Image.open(basecolor).convert("RGB").resize((n, n), Image.BILINEAR)
        rgb = np.asarray(im, np.float32) / 255.0
    if rgb is None:
        rgb = np.ones((n, n, 3), np.float32) * np.array([0.42, 0.37, 0.30], np.float32)
    # slightly brighten the tips: guard hairs catch the light
    rgb = np.clip(rgb * (0.92 + 0.20 * strand[..., None]), 0, 1)
    tex = np.concatenate([rgb, a[..., None]], -1)
    save_png(os.path.join(out_dir, f"{name}_fur_shell.png"), tex)
    return f"{name}_fur_shell.png"


# ------------------------------------------------------------------------- eye
def eye_texture(out_dir, irises, size=512):
    """Iris atlas: a fixed 4x2 grid of eyes (8 slots).

    The layout is fixed so UV maths in build_animal stays trivial:
    slot i occupies u [col/4, (col+1)/4] and, for row 0 (top of the image),
    v [0.5, 1.0]; row 1 occupies v [0, 0.5].
    """
    n = size
    cols, rows = 4, 2
    cw, ch = n / cols, n / rows
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    img = np.zeros((n, n, 3), np.float32)
    base = np.array([0.90, 0.88, 0.84], np.float32)
    img[:] = base
    for i, iris in enumerate(irises[:cols * rows]):
        cu = i % cols
        cr = i // cols
        cx = cu * cw + cw / 2
        cy = cr * ch + ch / 2
        rad = min(cw, ch) * 0.44
        d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / rad
        c = np.array(iris, np.float32)
        ring = (0.62 + 0.38 * np.cos(d * 13 + c[0] * 9)).astype(np.float32)
        iris_col = c[None, None, :] * (0.70 + 0.40 * ring)[..., None]
        # radial striations, darker toward the limbus
        stri = (0.90 + 0.10 * np.cos(np.arctan2(yy - cy, xx - cx) * 24)).astype(np.float32)
        iris_col = iris_col * stri[..., None]
        m = smoothstep(1.0, 0.90, d)[..., None]
        img = img * (1 - m) + iris_col * m
        pupil = smoothstep(0.46, 0.34, d)[..., None]
        img = img * (1 - pupil) + np.array([0.015, 0.012, 0.010]) * pupil
        limbal = (smoothstep(1.04, 0.95, d) * (1 - smoothstep(0.92, 0.84, d)))[..., None]
        img = img * (1 - limbal * 0.88) + np.array([0.04, 0.03, 0.025]) * limbal * 0.88
    save_png(os.path.join(out_dir, "eye_atlas.png"), np.clip(img, 0, 1))
    return "eye_atlas.png"


# ------------------------------------------------------------------ surfaces
def surface_textures(out_dir, size=1024):
    """World props: bark, leaf, rock, gravel, soil, moss, grass, snow, ash."""
    out = {}
    specs = {
        "bark": dict(freq=6, oct=(6, 2), tint="#4a3b2c", tint2="#6b5540", rough=0.92),
        "rock": dict(freq=8, oct=(7, 2), tint="#6a675f", tint2="#8b877c", rough=0.86),
        "gravel": dict(freq=60, oct=(2, 2), tint="#7a746a", tint2="#9a9386", rough=0.9),
        "soil": dict(freq=10, oct=(6, 2), tint="#5a4433", tint2="#7a5c42", rough=0.94),
        "moss": dict(freq=40, oct=(4, 2), tint="#3c4f2a", tint2="#5f7a3a", rough=0.84),
        "grass": dict(freq=90, oct=(3, 2), tint="#58663a", tint2="#8a9a54", rough=0.8),
        "snow": dict(freq=12, oct=(5, 2), tint="#dfe7ef", tint2="#f4f8fb", rough=0.55),
        "ash": dict(freq=10, oct=(4, 2), tint="#3a3632", tint2="#57534d", rough=0.9),
        "ice": dict(freq=5, oct=(4, 2), tint="#a9c6d8", tint2="#dfeef7", rough=0.22),
        "scorch": dict(freq=7, oct=(5, 2), tint="#241d18", tint2="#4a3a2c", rough=0.88),
    }
    for name, sp in specs.items():
        n = size
        sd = abs(hash(name)) % 10000
        if name == "bark":
            h = fbm(n, 9, 5, seed=sd, aniso=(1.0, 14.0)) * 0.8 + \
                fbm(n, 40, 3, seed=sd + 1, aniso=(1.0, 10.0)) * 0.2
        elif name in ("rock", "snow", "ice"):
            h = fbm(n, sp["freq"], 5, seed=sd)
            h = h * 0.75 + fbm(n, 24, 4, seed=sd + 2) * 0.25
        elif name == "gravel":
            h = fbm(n, 64, 2, seed=sd)
            h = np.clip((h - 0.42) * 2.6, 0, 1) ** 0.6
        else:
            h = fbm(n, sp["freq"], 5, seed=sd)
            h = h * 0.7 + fbm(n, sp["freq"] * 6, 3, seed=sd + 3) * 0.3
        t = hex2rgb(sp["tint"])
        t2 = hex2rgb(sp["tint2"])
        f = np.clip(h, 0, 1)[..., None]
        col = t[None, None, :] * (1 - f) + t2[None, None, :] * f
        col = np.clip(col * (0.8 + 0.4 * f), 0, 1)
        nrm = normal_from_height(h, strength=3.0 if name in ("rock", "gravel", "bark") else 1.6)
        ao = np.clip(box_blur(0.7 + 0.3 * h, 2), 0, 1)
        rough = np.clip(sp["rough"] + 0.1 * (fbm(n, 40, 2, seed=sd + 5) - 0.5), 0.05, 1)
        mr = np.stack([ao, rough, np.zeros_like(ao)], -1)
        save_png(os.path.join(out_dir, f"{name}_basecolor.png"), col)
        save_png(os.path.join(out_dir, f"{name}_normal.png"), nrm)
        save_png(os.path.join(out_dir, f"{name}_orm.png"), mr)
        out[name] = dict(basecolor=f"{name}_basecolor.png", normal=f"{name}_normal.png",
                         orm=f"{name}_orm.png")
    return out


def leaf_textures(out_dir, palettes, size=512):
    """Leaf atlas: one row per palette, 8 lanceolate leaves per row.

    Each cell is a leaf filling its whole UV tile, so a quad with the cell's UV
    rect reads as a single leaf. Alpha is written into the basecolour image
    (RGBA png) so Unity imports it with alpha-is-transparency.
    """
    n = size
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    alpha = np.zeros((n, n), np.float32)
    color = np.zeros((n, n, 3), np.float32)
    rows = len(palettes)
    per_row = 8
    for ri, pal in enumerate(palettes):
        y0 = ri / rows
        y1 = (ri + 1) / rows
        pad_y = 0.06 * (y1 - y0)
        pad_x = 0.06 * (1.0 / per_row)
        for k in range(per_row):
            cx0 = k / per_row + pad_x
            cx1 = (k + 1) / per_row - pad_x
            cy0 = y0 + pad_y
            cy1 = y1 - pad_y
            cx = (cx0 + cx1) / 2
            cy = (cy0 + cy1) / 2
            hw = (cx1 - cx0) / 2
            hh = (cy1 - cy0) / 2
            u = (xx - cx) / hw                       # -1..1 across
            v = (yy - cy0) / (cy1 - cy0)              # 0..1 base -> tip
            vv = np.clip(v, 0, 1)
            # lanceolate outline: narrow at base, widest at 40%, pointed tip
            width = np.clip(np.sin(np.pi * np.clip(vv, 0, 1) ** 0.85), 0, 1) ** 0.75
            # leaves are slimmer than they are long, like the real thing
            inside = (np.abs(u) < width * 0.72) & (v >= 0) & (v <= 1)
            # midrib + veins
            mid = np.exp(-(u / 0.10) ** 2)
            vein = 1.0 - 0.34 * mid
            side = np.abs(np.sin((vv * 5.0 - np.abs(u) * 2.2) * 3.14159))
            vein = vein * (0.88 + 0.14 * (1 - side) * np.exp(-np.abs(u) * 3))
            t = np.clip(vv * 1.05, 0, 1)[..., None]
            c = (np.array(pal[0], np.float32)[None, None, :] * (1 - t)
                 + np.array(pal[1], np.float32)[None, None, :] * t)
            # a little blotching so the cards do not read as flat paint
            blot = fbm(n, 26, 3, seed=3 + ri * 7 + k)[..., None]
            c = c * (0.85 + 0.30 * blot) * vein[..., None]
            color = np.where(inside[..., None], c, color)
            alpha = np.maximum(alpha, inside.astype(np.float32))
    # soften the alpha edge by half a pixel to avoid jaggies in-game
    a_soft = np.clip(box_blur(alpha, 1) * 1.25, 0, 1)
    save_png(os.path.join(out_dir, "leaf_atlas_basecolor.png"),
             np.concatenate([np.clip(color, 0, 1), a_soft[..., None]], -1))
    save_png(os.path.join(out_dir, "leaf_atlas_alpha.png"), a_soft)
    return "leaf_atlas_basecolor.png"


def fur_shell_rgba(out_dir, kind, size=1024, seed=None):
    """RGBA card texture: coat colour with alpha-cut strands (for shell fur)."""
    spec = FUR_LIB[kind]
    sd = (spec["seed"] if seed is None else seed) + 77
    n = size
    r = rng(sd)
    strand = fbm(n, 140, 4, seed=sd, aniso=(1.0, 26.0))
    clump = fbm(n, 24, 3, seed=sd + 1, aniso=(1.0, 8.0))
    fine = fbm(n, 64, 3, seed=sd + 2, aniso=(1.0, 12.0))
    base = hex2rgb(spec["base"])
    back = hex2rgb(spec["back"])
    tip = hex2rgb(spec["legs_tip"])
    vv = np.linspace(0, 1, n, dtype=np.float32)[:, None]
    t = np.clip(clump * 1.3 - 0.15, 0, 1)
    col = base[None, None, :] * (1 - t[..., None]) + back[None, None, :] * (t[..., None] * 0.85)
    # strand shading: darker at the root, lighter toward the tip of each strand
    shade = (0.62 + 0.5 * strand)[..., None]
    col = np.clip(col * shade, 0, 1)
    # colour the very tips lighter (guard hair) and some strands darker
    tipw = np.clip((vv - 0.55) / 0.45, 0, 1) * (strand > 0.55)
    col = np.clip(col * (1 - tipw[..., None] * 0.5) + tip[None, None, :] * tipw[..., None] * 0.5, 0, 1)
    alpha = smoothstep(0.34, 0.72, clump * 0.55 + strand * 0.75 + fine * 0.15)
    rgba = np.concatenate([col, alpha[..., None]], -1)
    save_png(os.path.join(out_dir, f"{kind}_shell.png"), rgba)
    return f"{kind}_shell.png"


# ------------------------------------------------------------ planet surfaces
def planet_surfaces(out_dir, size=2048):
    """Tileable terrain materials for the planet's dry + restored states.

    dry_*   — opening state: cracked clay, dust, sparse dead grass
    lush_*  — after the player greens the world: grass, moss, leaf litter
    These are meant to be blended by height/slope in the Unity terrain shader.
    """
    out = {}
    n = size
    Y, X = np.mgrid[0:n, 0:n].astype(np.float32) / n

    def save(name, col, h, rough, normal_strength=2.0, wrap=True):
        nrm = normal_from_height(h, normal_strength, wrap=wrap)
        ao = np.clip(box_blur(0.72 + 0.28 * h, 2) * 1.06, 0, 1)
        mr = np.stack([ao, np.clip(rough + (fbm(n, 30, 2, seed=7) - 0.5) * 0.08, 0.05, 1),
                       np.zeros_like(ao)], -1)
        save_png(os.path.join(out_dir, f"{name}_basecolor.png"), np.clip(col, 0, 1))
        save_png(os.path.join(out_dir, f"{name}_normal.png"), nrm)
        save_png(os.path.join(out_dir, f"{name}_orm.png"), mr)
        out[name] = dict(basecolor=f"{name}_basecolor.png",
                         normal=f"{name}_normal.png", orm=f"{name}_orm.png")

    # --- dry cracked ground (polygonal cracks: distance to Voronoi edges)
    pts = rng(3).random((90, 2))
    xs = (X * 14) % 1.0
    ys = (Y * 14) % 1.0
    d1 = np.ones_like(X) * 9
    d2 = np.ones_like(X) * 9
    for (px, py) in pts:
        d = np.sqrt((xs - px) ** 2 + (ys - py) ** 2)
        closer = d < d1
        d2 = np.where(closer, d1, np.minimum(d2, d))
        d1 = np.where(closer, d, d1)
    crack = np.clip((d2 - d1) * 26.0, 0, 1)
    grit = fbm(n, 60, 3, seed=9)
    h = crack * (0.7 + 0.3 * grit)
    col = np.stack([0.42 + 0.06 * grit, 0.36 + 0.05 * grit, 0.26 + 0.04 * grit], -1)
    col *= (0.55 + 0.45 * crack)[..., None]
    save("dry_cracked_ground", col, h, 0.93)

    # --- dry dust / gravel flat
    h = fbm(n, 22, 4, seed=11) * 0.5 + fbm(n, 80, 2, seed=12) * 0.5
    col = np.stack([0.46 + 0.1 * h, 0.40 + 0.09 * h, 0.30 + 0.07 * h], -1)
    save("dry_dust", col, h, 0.95)

    # --- dead grass stubble (dry yellow blades over soil)
    blades = fbm(n, 180, 2, seed=13, aniso=(1.0, 12.0))
    h = np.clip(blades * 1.4 - 0.25, 0, 1)
    col = np.stack([0.30 + 0.30 * h, 0.26 + 0.24 * h, 0.16 + 0.12 * h], -1)
    save("dry_grass", col, h, 0.9)

    # --- lush grass
    g = fbm(n, 160, 3, seed=14, aniso=(1.0, 9.0))
    g2 = fbm(n, 30, 3, seed=15)
    h = np.clip(g * 1.3 - 0.2, 0, 1) * 0.7 + g2 * 0.3
    col = np.stack([0.16 + 0.10 * g + 0.05 * g2, 0.30 + 0.22 * g, 0.10 + 0.08 * g], -1)
    save("lush_grass", col, h, 0.86)

    # --- leaf litter
    lit = (fbm(n, 40, 2, seed=16) > 0.55).astype(np.float32)
    lit = box_blur(lit, 2)
    h = lit * 0.8 + fbm(n, 60, 2, seed=17) * 0.2
    col = np.stack([0.28 + 0.22 * lit, 0.18 + 0.16 * lit, 0.08 + 0.07 * lit], -1)
    save("lush_litter", col, h, 0.9)

    # --- wet mud / feeding-ground churn
    mud = fbm(n, 18, 4, seed=18)
    h = mud * 0.6 + fbm(n, 70, 2, seed=19) * 0.4
    col = np.stack([0.20 + 0.08 * mud, 0.15 + 0.06 * mud, 0.10 + 0.04 * mud], -1)
    save("churn_mud", col, h, 0.72)

    # --- ash / burned area (late game anomaly)
    a = fbm(n, 14, 5, seed=20)
    h = a * 0.7 + fbm(n, 60, 3, seed=21) * 0.3
    col = np.stack([0.10 + 0.06 * a, 0.09 + 0.05 * a, 0.085 + 0.045 * a], -1)
    save("anomaly_ash", col, h, 0.95)

    # --- snow
    s = fbm(n, 10, 4, seed=22)
    h = s * 0.6 + fbm(n, 50, 2, seed=23) * 0.4
    col = np.stack([0.80 + 0.12 * s, 0.84 + 0.11 * s, 0.88 + 0.10 * s], -1)
    save("snow", col, h, 0.5)

    return out


def splat_controls(out_dir, size=1024):
    """Packed splat map (RGBA = dry grass / lush grass / mud / litter weights)."""
    n = size
    X, Y = np.mgrid[0:n, 0:n].astype(np.float32) / n
    dry = fbm(n, 8, 4, seed=31)
    lush = fbm(n, 8, 4, seed=32)
    mud = fbm(n, 12, 3, seed=33)
    lit = fbm(n, 16, 3, seed=34)
    v = np.stack([dry, lush, mud, lit], -1)
    v = v / (v.sum(-1, keepdims=True) + 1e-6)
    save_png(os.path.join(out_dir, "terrain_splat.png"), v)
    return "terrain_splat.png"


# ------------------------------------------------------------ man-made props
def prop_textures(out_dir, size=1024):
    """Weathered materials for the player's interventions: planks, painted
    metal, feed grain, canvas sacks, water, glass, LED, glyph paint."""
    out = {}
    n = size
    Y, X = np.mgrid[0:n, 0:n].astype(np.float32) / n

    def save(name, col, h, rough, metallic=0.0, alpha=None):
        h = np.asarray(h, np.float32).reshape(n, n)
        col = np.asarray(col, np.float32)
        if col.ndim == 1:
            col = np.tile(col, (n, n, 1))
        rough = np.asarray(rough, np.float32)
        if rough.ndim == 0:
            rough = np.full((n, n), float(rough), np.float32)
        elif rough.ndim == 3:
            rough = rough[..., 0] * 0 + rough.mean(-1)
        nrm = normal_from_height(h, 1.8)
        ao = np.clip(box_blur(0.72 + 0.28 * h, 2), 0, 1)
        mr = np.stack([ao, np.clip(rough, 0.03, 1), np.full_like(ao, metallic)], -1)
        if alpha is not None:
            rgba = np.concatenate([col, alpha[..., None]], -1)
            save_png(os.path.join(out_dir, f"{name}_basecolor.png"), rgba)
        else:
            save_png(os.path.join(out_dir, f"{name}_basecolor.png"), col)
        save_png(os.path.join(out_dir, f"{name}_normal.png"), nrm)
        save_png(os.path.join(out_dir, f"{name}_orm.png"), mr)
        out[name] = dict(basecolor=f"{name}_basecolor.png", normal=f"{name}_normal.png",
                         orm=f"{name}_orm.png")

    def grain_col(base, var, freq=14, seed=1, aniso=18.0):
        """Wood: long fibres along v, growth rings pushed sideways by noise."""
        # fine, straight-ish fibres stretched along v, modulated by a few wide
        # growth bands; this is a plank, not a contour map
        fibre = fbm(n, freq * 6, 3, seed=seed, aniso=(1.0, aniso * 4))
        bands = fbm(n, freq, 3, seed=seed + 61, aniso=(1.0, aniso * 1.6))
        v = np.clip(0.55 * fibre + 0.45 * bands, 0, 1)
        v = np.clip((v - 0.5) * (1.0 + var * 0.6) + 0.5, 0, 1)
        b = hex2rgb(base)
        seam = np.clip((0.42 - fibre) * 4.0, 0, 1) * 0.30
        c = b[None, None, :] * (0.80 + 0.42 * v[..., None])
        c = c * (1 - seam[..., None] * 0.5)
        return np.clip(c, 0, 1), v

    # --- weathered pine plank
    col, h = grain_col("#8a6a44", 0.4, 18, 3)
    knot = fbm(n, 9, 3, seed=7)
    h = h * 0.7 + knot * 0.3
    save("plank", col * (0.85 + 0.3 * knot[..., None]), h, 0.9)
    # --- older, darker timber
    col, h = grain_col("#5a4530", 0.5, 10, 11)
    save("timber", col * 0.9, h, 0.94)
    # --- bark (repeat of the prop set, tighter grain) and split wood end grain
    col, h = grain_col("#3f3226", 0.6, 26, 17)
    save("bark", col, h, 0.95)
    col, h = grain_col("#b08a56", 0.3, 4, 19)
    save("wood", col, h, 0.8)
    # --- galvanised steel: neutral zinc grey with a light drawn finish and a
    #     few rust freckles. (An earlier version chipped 40% of the surface to
    #     rust, which read as leopard print on every trough and pump.)
    brushed = fbm(n, 90, 3, seed=23, aniso=(24.0, 1.0))
    mottle = fbm(n, 12, 3, seed=24)
    base = hex2rgb("#9aa0a0")
    rc = hex2rgb("#7a5236")
    steel = base[None, None, :] * (0.93 + 0.12 * brushed[..., None]) * (0.94 + 0.12 * mottle[..., None])
    spot = np.clip((fbm(n, 46, 3, seed=25) - 0.72) * 9, 0, 1)
    steel = steel * (1 - spot[..., None] * 0.75) + rc[None, None, :] * spot[..., None] * 0.75
    save("metal", np.clip(steel, 0, 1), brushed * 0.25 + spot * 0.3, 0.42 + 0.3 * spot, metallic=0.8)
    # --- dark steel (frames, hinges, camera bodies)
    save("metal_dark", np.tile(hex2rgb("#2c3134"), (n, n, 1)) * (0.85 + 0.3 * fbm(n, 30, 3, seed=27)[..., None]),
         fbm(n, 30, 3, seed=27) * 0.3, 0.45, metallic=0.7)
    # --- canvas sack with a printed band
    weave = 0.5 + 0.5 * np.sin(X * n * 0.8) * np.sin(Y * n * 0.8)
    weave = box_blur(weave, 2)
    cw = hex2rgb("#cfc7ae")[None, None, :] * (0.82 + 0.22 * weave[..., None])
    save("sack", np.clip(cw, 0, 1), fbm(n, 40, 3, seed=29) * 0.5 + weave * 0.5, 0.9)
    # --- feed grain pellets
    pel = fbm(n, 120, 2, seed=31)
    gcol = hex2rgb("#b79a55")[None, None, :] * (0.7 + 0.6 * pel[..., None])
    save("grain", np.clip(gcol, 0, 1), pel, 0.8)
    # --- soil / dust
    save("soil", np.tile(hex2rgb("#5b4634"), (n, n, 1)) * (0.7 + 0.6 * fbm(n, 26, 4, seed=33)[..., None]),
         fbm(n, 26, 4, seed=33), 0.95)
    # --- water (normal only really matters, flags: clear coat in Unity)
    wn = fbm(n, 14, 4, seed=35) * 0.5 + fbm(n, 45, 3, seed=36) * 0.5
    save("water", np.tile((0.20, 0.28, 0.30), (n, n, 1)), wn, 0.06)
    # --- glass / lens
    save("lens", np.tile((0.03, 0.04, 0.06), (n, n, 1)), np.zeros((n, n), np.float32), 0.05)
    # --- LED panel
    led = np.zeros((n, n, 3), np.float32)
    led[:] = (0.15, 0.85, 0.35)
    save("led", led, np.zeros((n, n), np.float32), 0.3)
    # --- concrete
    con = np.clip(fbm(n, 18, 5, seed=37) * 0.7 + fbm(n, 70, 3, seed=38) * 0.3, 0, 1)
    save("concrete", np.tile(hex2rgb("#9a978f"), (n, n, 1)) * (0.8 + 0.35 * con[..., None]), con, 0.9)
    # --- rock and moss for the props
    rk = fbm(n, 12, 5, seed=41) * 0.7 + fbm(n, 50, 3, seed=42) * 0.3
    save("rock", np.tile(hex2rgb("#6d6a62"), (n, n, 1)) * (0.7 + 0.6 * rk[..., None]), rk, 0.88)
    ms = fbm(n, 36, 4, seed=43)
    save("moss", np.tile(hex2rgb("#4a6330"), (n, n, 1)) * (0.7 + 0.6 * ms[..., None]), ms, 0.85)
    # --- tarpaulin / canvas roof
    tp = fbm(n, 6, 4, seed=45)
    save("roof", np.tile(hex2rgb("#3d4038"), (n, n, 1)) * (0.85 + 0.3 * tp[..., None]), tp * 0.4, 0.85)
    return out


def plant_atlas(out_dir, size=1024):
    """Alpha-cut plant cards: grass tufts, fern fronds, leafy sprigs.

    Laid out as 4 columns x 2 rows:
      row 0 (v .5-1): 2 grass tufts, 2 fern fronds
      row 1 (v 0-.5): 2 leafy sprigs, 2 dead twig sprays
    Each card is a full silhouette so a single quad reads as a plant.
    """
    n = size
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32) / n
    col = np.zeros((n, n, 3), np.float32)
    alpha = np.zeros((n, n), np.float32)
    rnd = np.random.default_rng(11)

    def paint(u0, u1, v0, v1, drawer):
        # cell-local coordinates 0..1 with ly pointing up (atlas rows run downward)
        lx = (xx - u0) / (u1 - u0)
        ly = 1.0 - (yy - v0) / (v1 - v0)
        c, a = drawer(lx, ly)
        nonlocal col, alpha
        m = (lx >= 0) & (lx <= 1) & (ly >= 0) & (ly <= 1)
        a = np.where(m, a, 0)
        col = np.where((a > 0.01)[..., None], c, col)
        alpha = np.maximum(alpha, a)

    def tuft_cell(seed, pal_top, pal_bot, dead=False):
        r = np.random.default_rng(seed)
        blades = [(float(r.uniform(-0.035, 0.035)), float(r.uniform(-0.95, 0.95)),
                   float(r.uniform(0.5, 1.0)), float(r.uniform(0.010, 0.026)))
                  for _ in range(18)]

        def fn(lx, ly):
            c = np.zeros((n, n, 3), np.float32)
            a = np.zeros((n, n), np.float32)
            t_global = np.zeros((n, n), np.float32)
            for (x0, lean, h, w) in blades:
                t = np.clip(ly / max(h, 1e-3), 0, 1)
                spine = 0.5 + x0 + lean * (t ** 1.5) * 0.42
                half = w * (1.0 - t) ** 1.15 + 0.0009
                d = np.abs(lx - spine)
                inside = (d < half) & (ly <= h)
                shade = 0.75 + 0.45 * (t / 0.0001 + 0) * 0 + 0.35 * (1 - t)
                g = np.array(pal_bot)[None, None, :] * (1 - t[..., None]) + \
                    np.array(pal_top)[None, None, :] * t[..., None]
                g = g * shade[..., None]
                c = np.where(inside[..., None], g, c)
                a = np.maximum(a, inside.astype(np.float32))
                t_global = np.maximum(t_global, np.where(inside, t, 0))
            return c, a
        return fn

    def frond_cell(seed, pal_a, pal_b):
        r = np.random.default_rng(seed)
        pairs = [(float(r.uniform(0.85, 1.15)), float(r.uniform(0.9, 1.1)))
                 for _ in range(22)]

        def fn(lx, ly):
            c_ = np.zeros((n, n, 3), np.float32)
            a_ = np.zeros((n, n), np.float32)
            # rachis: a slight S curve
            rach = 0.5 + 0.10 * np.sin(ly * 3.0)
            t = np.clip(ly, 0, 1)
            # leaflets: rows along the frond, pointing outward and up
            for i, (lw, lh) in enumerate(pairs):
                tt = 0.04 + 0.92 * i / (len(pairs) - 1)
                size_l = 0.22 * (1.0 - tt) ** 0.85 + 0.035
                for sgn in (-1.0, 1.0):
                    # leaflet centre offsets up from its row
                    cx = rach + sgn * size_l * 0.55
                    cy = tt + 0.03
                    # rotated ellipse along the leaflet direction
                    ang = sgn * 0.55
                    dx = lx - cx
                    dy = ly - cy
                    u = (dx * np.cos(ang) + dy * np.sin(ang)) / (size_l * 1.05)
                    v = (-dx * np.sin(ang) + dy * np.cos(ang)) / (size_l * 0.20)
                    rr = u * u + v * v
                    inside = rr < 1.0
                    shade = 0.75 + 0.30 * (1 - np.clip(rr, 0, 1)) + 0.10 * (1 - tt)
                    g = np.array(pal_a)[None, None, :] * (1 - tt) + \
                        np.array(pal_b)[None, None, :] * tt
                    g = g * shade[..., None]
                    c_ = np.where(inside[..., None], g, c_)
                    a_ = np.maximum(a_, inside.astype(np.float32))
            # rachis line
            d = np.abs(lx - rach)
            inside = d < 0.006
            c_ = np.where(inside[..., None], np.array([0.28, 0.30, 0.15])[None, None, :], c_)
            a_ = np.maximum(a_, inside.astype(np.float32))
            return c_, a_
        return fn

    def sprig_cell(seed, pal_a, pal_b):
        r = np.random.default_rng(seed)
        leaves = [(float(r.uniform(0.18, 0.92)), float(r.choice((-1, 1))),
                   float(r.uniform(0.055, 0.105))) for _ in range(11)]

        def fn(lx, ly):
            c_ = np.zeros((n, n, 3), np.float32)
            a_ = np.zeros((n, n), np.float32)
            stem = 0.5 + 0.08 * np.sin(ly * 4.0)
            d = np.abs(lx - stem)
            inside = (d < 0.006) & (ly < 0.95)
            c_ = np.where(inside[..., None], np.array([0.24, 0.20, 0.12])[None, None, :], c_)
            a_ = np.maximum(a_, inside.astype(np.float32))
            for (tt, sgn, sz) in leaves:
                ang = sgn * 0.85
                # leaf base sits on the stem, blade points out and slightly up
                bx = stem
                by = tt
                cx = bx + sgn * np.cos(0.35) * sz * 1.05
                cy = by + sz * 0.45
                dx = lx - cx
                dy = ly - cy
                u = (dx * np.cos(ang) + dy * np.sin(ang)) / (sz * 1.05)
                v = (-dx * np.sin(ang) + dy * np.cos(ang)) / (sz * 0.34)
                # taper the blade towards the tip
                inside = (u * u + v * v / np.maximum(1e-4, (1.0 - 0.45 * (u + 1) * 0.5) ** 2)) < 1.0
                g = np.array(pal_a)[None, None, :] * (1 - tt) + \
                    np.array(pal_b)[None, None, :] * tt
                c_ = np.where(inside[..., None], g, c_)
                a_ = np.maximum(a_, inside.astype(np.float32))
            return c_, a_
        return fn

    # 4 columns x 3 rows. Row 0 = top of the image.
    cells = [
        # dry grass has to read as straw in the dead world, not as olive turf
        (0, 0, tuft_cell(3, (0.72, 0.62, 0.34), (0.34, 0.27, 0.15))),      # dry grass
        (1, 0, tuft_cell(5, (0.72, 0.66, 0.34), (0.30, 0.28, 0.14))),      # straw
        (2, 0, frond_cell(7, (0.16, 0.30, 0.12), (0.30, 0.46, 0.18))),     # fern
        (3, 0, frond_cell(9, (0.20, 0.26, 0.10), (0.36, 0.40, 0.16))),     # dry fern
        (0, 1, sprig_cell(13, (0.14, 0.30, 0.12), (0.28, 0.44, 0.16))),    # shrub sprig
        (1, 1, sprig_cell(15, (0.18, 0.34, 0.14), (0.34, 0.48, 0.18))),    # young sprig
        (2, 1, tuft_cell(17, (0.34, 0.42, 0.22), (0.14, 0.22, 0.10))),     # reed
        (3, 1, tuft_cell(19, (0.40, 0.34, 0.22), (0.16, 0.13, 0.09))),     # dead straw
        # restored-world row: saturated greens, softer blades
        (0, 2, tuft_cell(23, (0.36, 0.56, 0.20), (0.09, 0.22, 0.07))),     # lush grass
        (1, 2, tuft_cell(29, (0.46, 0.62, 0.22), (0.12, 0.26, 0.09))),     # tall meadow
        (2, 2, frond_cell(31, (0.10, 0.32, 0.10), (0.26, 0.50, 0.16))),    # lush fern
        (3, 2, sprig_cell(37, (0.12, 0.34, 0.11), (0.30, 0.52, 0.16))),    # broadleaf
    ]
    cw, ch = 1.0 / 4, 1.0 / 3
    # rows are filled bottom-up in the image, so row index counts from the top
    def row_v(cv):
        return 1.0 - (cv + 1) / 3
    for (cu, cv, drawer) in cells:
        u0 = cu * cw
        v0 = cv * ch
        paint(u0, u0 + cw, v0, v0 + ch, drawer)
    a_s = np.clip(box_blur(alpha, 1) * 1.3, 0, 1)
    # fade the bottom edge of every cell so a card stuck in the ground does not
    # show a hard cut line
    fade = np.clip((yy % (1.0 / 3)) / (1.0 / 3) / 0.10, 0, 1) ** 0.8
    a_s = a_s * fade
    save_png(os.path.join(out_dir, "plant_atlas_basecolor.png"),
             np.concatenate([np.clip(col, 0, 1), a_s[..., None]], -1))
    return "plant_atlas_basecolor.png"
