"""Rasterizer v2: samples the generated base-colour atlas per vertex.

Same software-render approach, plus optional texture lookup so the modeller can
judge coat patterns and shape together.
"""
import math

import numpy as np
from PIL import Image, ImageDraw

from .mathx import vnorm, vsub, vcross


def _load(path):
    im = Image.open(path).convert("RGB")
    return np.asarray(im, np.float32) / 255.0


def render(mb, path, tex=None, size=(560, 560), yaw=40.0, pitch=10.0, ss=2,
           bg=(0.10, 0.11, 0.13), flat=None, span=None, center=None,
           exposure=1.0, ortho=True, rimc=(0.45, 0.6, 0.9), ground=False,
           dolly=1.0, ptex=False, alpha_cut=0.5, linear_tex=True,
           raw_vcol=False):
    W, H = size[0] * ss, size[1] * ss
    tex = tex or {}
    tris = []
    vcol = []
    for mat in mb.order:
        g = mb.groups[mat]
        if not g["idx"]:
            continue
        P = np.asarray(g["pos"], np.float64)
        idx = np.asarray(g["idx"], np.int64).reshape(-1, 3)
        uvs_out = None
        if mat in tex:
            im = tex[mat]
            uv = np.asarray(g["uv"], np.float64)
            hh, ww = im.shape[:2]
            if ptex:
                uvs_out = uv
            x = np.clip((uv[:, 0] % 1.0) * (ww - 1), 0, ww - 1).astype(np.int32)
            y = np.clip((1.0 - (uv[:, 1] % 1.0)) * (hh - 1), 0, hh - 1).astype(np.int32)
            c = im[y, x]
            if im.ndim == 2:
                c = np.repeat(c[:, None], 3, 1)
        else:
            base = np.array((flat or {}).get(mat, (0.68, 0.68, 0.7)))
            c = np.tile(base, (len(P), 1))
        if g["col"]:
            ca = np.asarray(g["col"], np.float64)[:, :3]
            # flat colours are a *tint* (so lit faces stay readable); vertex
            # colours carrying real painted data are used as-is.
            c = ca if raw_vcol else c[..., :3] * (0.45 + 0.55 * ca)
        Nn = np.asarray(g["nrm"], np.float64)
        tris.append((P, idx, Nn, uvs_out, tex.get(mat) if ptex else None))
        vcol.append(np.clip(c, 0, 1))
    Pa = np.concatenate([t[0] for t in tris], 0)
    if center is None:
        center = (Pa.max(0) + Pa.min(0)) / 2
    if span is None:
        span = float(np.max(Pa.max(0) - Pa.min(0))) * 1.12 / dolly
    center = np.asarray(center)
    cy, sy = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    cp, sp = math.cos(math.radians(pitch)), math.sin(math.radians(pitch))
    f = np.array([-sy * cp, -sp, -cy * cp])
    f /= np.linalg.norm(f)
    r = np.cross(f, [0, 1, 0])
    r /= np.linalg.norm(r)
    u = np.cross(r, f)
    scale = (H / 2) / (span / 2) * ss * 0

    scale = (H / 2) / (span / 2)
    img = np.zeros((H, W, 3), np.float32)
    img[:] = bg
    depth = np.full((H, W), 1e9, np.float32)
    L1 = vnorm(tuple(-f + u * 0.8 - r * 0.55))
    L2 = vnorm(tuple(-f * 0.3 + r * 0.9 - u * 0.35))
    L3 = vnorm(tuple(f * 0.6 - u * 0.7 + r * 0.1))
    rimc = np.array(rimc, np.float64)

    for (P, idx, VN, UVS, IM), C in zip(tris, vcol):
        q = P - center
        x = q @ r
        y = q @ u
        z = q @ f
        sx = W / 2 + x * scale
        sy_ = H / 2 - y * scale
        v0, v1, v2 = P[idx[:, 0]], P[idx[:, 1]], P[idx[:, 2]]
        n = np.cross(v1 - v0, v2 - v0)
        n /= (np.linalg.norm(n, axis=1)[:, None] + 1e-12)
        flip = n @ (-f) < 0
        vn = np.stack([VN[idx[:, 0]], VN[idx[:, 1]], VN[idx[:, 2]]], 1)   # (T,3,3)
        if flip.any():
            vn[flip] *= -1
        sA = (np.clip(vn @ L1, 0, 1) * 0.95 + np.clip(vn @ L2, 0, 1) * 0.38
              + np.clip(vn @ L3, 0, 1) * 0.24 + 0.06)
        rA = np.clip(1.0 - np.abs(vn @ (-f)), 0, 1) ** 3
        for k in range(0, len(idx), 1):
            x0, y0 = sx[idx[k, 0]], sy_[idx[k, 0]]
            x1, y1 = sx[idx[k, 1]], sy_[idx[k, 1]]
            x2, y2 = sx[idx[k, 2]], sy_[idx[k, 2]]
            x0, y0, x1, y1, x2, y2 = float(x0), float(y0), float(x1), float(y1), float(x2), float(y2)
            minx = int(max(0, min(x0, x1, x2))); maxx = int(min(W - 1, max(x0, x1, x2)))
            miny = int(max(0, min(y0, y1, y2))); maxy = int(min(H - 1, max(y0, y1, y2)))
            if minx > maxx or miny > maxy:
                continue
            area = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
            if abs(area) < 1e-9:
                continue
            X, Y = np.meshgrid(np.arange(minx, maxx + 1) + 0.5, np.arange(miny, maxy + 1) + 0.5)
            w0 = ((x1 - X) * (y2 - Y) - (x2 - X) * (y1 - Y)) / area
            w1 = ((x2 - X) * (y0 - Y) - (x0 - X) * (y2 - Y)) / area
            w2 = 1 - w0 - w1
            inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
            zz = w0 * z[idx[k, 0]] + w1 * z[idx[k, 1]] + w2 * z[idx[k, 2]]
            sub = depth[miny:maxy + 1, minx:maxx + 1]
            m = inside & (zz < sub)
            if not m.any():
                continue
            if IM is not None:
                hh, ww = IM.shape[:2]
                uu = (w0 * UVS[idx[k, 0], 0] + w1 * UVS[idx[k, 1], 0] + w2 * UVS[idx[k, 2], 0])
                vv = (w0 * UVS[idx[k, 0], 1] + w1 * UVS[idx[k, 1], 1] + w2 * UVS[idx[k, 2], 1])
                xi = np.clip((uu % 1.0) * (ww - 1), 0, ww - 1).astype(np.int32)
                yi = np.clip((1.0 - (vv % 1.0)) * (hh - 1), 0, hh - 1).astype(np.int32)
                samp = IM[yi, xi]
                # textures are stored sRGB; shade in linear, re-encode at the end
                col = samp[..., :3] ** 2.2 if linear_tex else samp[..., :3]
                if IM.shape[-1] == 4:
                    a = samp[..., 3]
                    m = m & (a >= alpha_cut)
                    col = col * (0.45 + 0.55 * 1.0)
            else:
                col = (w0[..., None] * C[idx[k, 0]] + w1[..., None] * C[idx[k, 1]]
                       + w2[..., None] * C[idx[k, 2]])
            shv = w0 * sA[k, 0] + w1 * sA[k, 1] + w2 * sA[k, 2]
            rimv = w0 * rA[k, 0] + w1 * rA[k, 1] + w2 * rA[k, 2]
            rgb = col * shv[..., None] + rimv[..., None] * rimc * 0.10
            cb = img[miny:maxy + 1, minx:maxx + 1]
            cb[m] = rgb[m]
            sub[m] = zz[m]
            img[miny:maxy + 1, minx:maxx + 1] = cb
            depth[miny:maxy + 1, minx:maxx + 1] = sub
    img = np.clip(img * exposure, 0, None)
    img = img / (1.0 + img * 0.35)
    img = np.power(np.clip(img, 0, 1), 1 / 2.2)
    if ss > 1:
        img = img.reshape(H // ss, ss, W // ss, ss, 3).mean((1, 3))
    out = Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8))
    out.save(path)
    return path


def sheet(paths, out, cols=4, cell=360, label_h=20, labels=None, bg=(20, 22, 26)):
    imgs = [Image.open(p).convert("RGB").resize((cell, cell), Image.LANCZOS) for p in paths]
    rows = (len(imgs) + cols - 1) // cols
    s = Image.new("RGB", (cols * cell, rows * (cell + label_h)), bg)
    d = ImageDraw.Draw(s)
    for i, im in enumerate(imgs):
        xx = (i % cols) * cell
        yy = (i // cols) * (cell + label_h)
        s.paste(im, (xx, yy))
        if labels:
            d.text((xx + 6, yy + cell + 3), labels[i], fill=(205, 210, 218))
    s.save(out)
    return out
