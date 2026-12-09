"""Shared atlas layout. Texgen paints by these rectangles; species UV-map into them.

Coordinate convention: (u0, v0, u1, v1) with v up. V=0 is the belly / underside,
V=1 is the spine / top of head. That lets every part use the same "dorsal dark,
ventral pale" gradient.
"""

TORSO = (0.00, 0.00, 0.50, 1.00)
HEAD = (0.50, 0.42, 0.75, 1.00)
TAIL = (0.50, 0.00, 0.75, 0.24)
LEGS = (0.75, 0.00, 1.00, 1.00)


def to_rect(u, v, rect, pad=0.004):
    u0, v0, u1, v1 = rect
    return (u0 + pad + u * (u1 - u0 - 2 * pad), v0 + pad + v * (v1 - v0 - 2 * pad))


def around_v(theta, top=1.0, bottom=0.0):
    """theta: 0 at the top of the cross-section, pi at the belly."""
    import math
    c = math.cos(theta)
    return bottom + (top - bottom) * (0.5 + 0.5 * c)
