"""Vectorised 3D value noise + fbm (numpy). Used for the planet and terrain."""
import numpy as np


def _hash(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1013904223) & 0xFFFFFFFF
    h = (h ^ (h >> 13)) * 1274126177 & 0xFFFFFFFF
    h = h ^ (h >> 16)
    return (h & 0xFFFFFF) / float(0xFFFFFF)


def value3(x, y, z, seed=0, freq=1.0):
    """Smooth 3D value noise; x,y,z arrays (any shape)."""
    x = np.asarray(x, np.float64) * freq
    y = np.asarray(y, np.float64) * freq
    z = np.asarray(z, np.float64) * freq
    ix = np.floor(x).astype(np.int64)
    iy = np.floor(y).astype(np.int64)
    iz = np.floor(z).astype(np.int64)
    fx = x - ix
    fy = y - iy
    fz = z - iz
    ux = fx * fx * (3 - 2 * fx)
    uy = fy * fy * (3 - 2 * fy)
    uz = fz * fz * (3 - 2 * fz)
    c = {}
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                c[(dx, dy, dz)] = _hash(ix + dx, iy + dy, iz + dz, seed)
    a = c[(0, 0, 0)] * (1 - ux) + c[(1, 0, 0)] * ux
    b = c[(0, 1, 0)] * (1 - ux) + c[(1, 1, 0)] * ux
    d = c[(0, 0, 1)] * (1 - ux) + c[(1, 0, 1)] * ux
    e = c[(0, 1, 1)] * (1 - ux) + c[(1, 1, 1)] * ux
    ab = a * (1 - uy) + b * uy
    de = d * (1 - uy) + e * uy
    return ab * (1 - uz) + de * uz


def fbm3(x, y, z, octaves=6, freq=1.0, gain=0.5, lac=2.0, seed=0):
    tot = np.zeros_like(np.asarray(x, np.float64))
    amp = 1.0
    norm = 0.0
    f = freq
    for o in range(octaves):
        tot += value3(x, y, z, seed + o * 17, f) * amp
        norm += amp
        amp *= gain
        f *= lac
    return tot / norm


def ridged3(x, y, z, octaves=5, freq=1.0, seed=0):
    tot = np.zeros_like(np.asarray(x, np.float64))
    amp = 1.0
    norm = 0.0
    f = freq
    for o in range(octaves):
        v = value3(x, y, z, seed + o * 31, f)
        tot += (1 - np.abs(v * 2 - 1)) ** 2 * amp
        norm += amp
        amp *= 0.5
        f *= 2.1
    return tot / norm
