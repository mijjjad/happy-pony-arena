"""Vector / quaternion / matrix math. Pure Python (fast enough for our meshes).

Conventions:
  * right-handed, Y up, -Z forward
  * quaternions are (x, y, z, w) like glTF
  * matrices are flat row-major lists of 16 floats for our own math, converted
    to column-major on write
  * profile curves are (arc-length, radius) tuples, arc-length in metres
"""
import math

TAU = math.pi * 2


# --------------------------------------------------------------------- vectors
def vadd(a, b):
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def vsub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def vmul(a, s):
    return (a[0] * s, a[1] * s, a[2] * s)


def vmulv(a, b):
    return (a[0] * b[0], a[1] * b[1], a[2] * b[2])


def vdot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def vcross(a, b):
    return (a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0])


def vlen(a):
    return math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])


def vnorm(a):
    l = vlen(a)
    if l < 1e-12:
        return (0.0, 1.0, 0.0)
    return (a[0] / l, a[1] / l, a[2] / l)


def vlerp(a, b, t):
    return (a[0] + (b[0] - a[0]) * t,
            a[1] + (b[1] - a[1]) * t,
            a[2] + (b[2] - a[2]) * t)


def smoothstep(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0 + 1e-12)))
    return t * t * (3 - 2 * t)


def clamp(x, a=0.0, b=1.0):
    return a if x < a else (b if x > b else x)


def lerp(a, b, t):
    return a + (b - a) * t


def mix3(a, b, t):
    return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)


# ------------------------------------------------------------------ quaternions
def q_axis_angle(axis, angle):
    axis = vnorm(axis)
    s = math.sin(angle * 0.5)
    return (axis[0] * s, axis[1] * s, axis[2] * s, math.cos(angle * 0.5))


def q_mul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz)


def q_rot(q, v):
    x, y, z, w = q
    vx, vy, vz = v
    # t = 2 * cross(q.xyz, v)
    tx = 2 * (y * vz - z * vy)
    ty = 2 * (z * vx - x * vz)
    tz = 2 * (x * vy - y * vx)
    return (vx + w * tx + (y * tz - z * ty),
            vy + w * ty + (z * tx - x * tz),
            vz + w * tz + (x * ty - y * tx))


def q_norm(q):
    l = math.sqrt(sum(c * c for c in q)) or 1.0
    return tuple(c / l for c in q)


def q_from_to(a, b):
    a = vnorm(a)
    b = vnorm(b)
    d = vdot(a, b)
    if d > 0.999999:
        return (0.0, 0.0, 0.0, 1.0)
    if d < -0.999999:
        ax = vcross((1, 0, 0), a)
        if vlen(ax) < 1e-6:
            ax = vcross((0, 0, 1), a)
        return q_axis_angle(ax, math.pi)
    ax = vcross(a, b)
    return q_norm((ax[0], ax[1], ax[2], 1.0 + d))


def q_slerp(a, b, t):
    d = sum(x * y for x, y in zip(a, b))
    if d < 0:
        b = tuple(-x for x in b)
        d = -d
    if d > 0.9995:
        r = tuple(a[i] + (b[i] - a[i]) * t for i in range(4))
        return q_norm(r)
    th = math.acos(clamp(d, -1, 1))
    s = math.sin(th)
    return q_norm(tuple((math.sin((1 - t) * th) * a[i] + math.sin(t * th) * b[i]) / s
                        for i in range(4)))


# ----------------------------------------------------------------------- matrix
def m_identity():
    return [1.0 if i % 5 == 0 else 0.0 for i in range(16)]


def m_mul(a, b):
    out = [0.0] * 16
    for r in range(4):
        for c in range(4):
            out[r * 4 + c] = sum(a[r * 4 + k] * b[k * 4 + c] for k in range(4))
    return out


def m_from_qp(q, p, s=(1, 1, 1)):
    x, y, z, w = q
    xx, yy, zz = x * x, y * y, z * z
    xy, xz, yz = x * y, x * z, y * z
    wx, wy, wz = w * x, w * y, w * z
    return [
        (1 - 2 * (yy + zz)) * s[0], (2 * (xy - wz)) * s[0], (2 * (xz + wy)) * s[0], p[0],
        (2 * (xy + wz)) * s[1], (1 - 2 * (xx + zz)) * s[1], (2 * (yz - wx)) * s[1], p[1],
        (2 * (xz - wy)) * s[2], (2 * (yz + wx)) * s[2], (1 - 2 * (xx + yy)) * s[2], p[2],
        0.0, 0.0, 0.0, 1.0,
    ]


def m_invert_rt(m):
    """Inverse of a rigid transform / TRS with uniform scale."""
    r = [[m[0], m[1], m[2]], [m[4], m[5], m[6]], [m[8], m[9], m[10]]]
    # inverse of 3x3 = transpose / det
    det = (r[0][0] * (r[1][1] * r[2][2] - r[1][2] * r[2][1])
           - r[0][1] * (r[1][0] * r[2][2] - r[1][2] * r[2][0])
           + r[0][2] * (r[1][0] * r[2][1] - r[1][1] * r[2][0]))
    det = det or 1e-9
    inv = [[(r[1][1] * r[2][2] - r[1][2] * r[2][1]) / det,
            (r[0][2] * r[2][1] - r[0][1] * r[2][2]) / det,
            (r[0][1] * r[1][2] - r[0][2] * r[1][1]) / det],
           [(r[1][2] * r[2][0] - r[1][0] * r[2][2]) / det,
            (r[0][0] * r[2][2] - r[0][2] * r[2][0]) / det,
            (r[0][2] * r[1][0] - r[0][0] * r[1][2]) / det],
           [(r[1][0] * r[2][1] - r[1][1] * r[2][0]) / det,
            (r[0][1] * r[2][0] - r[0][0] * r[2][1]) / det,
            (r[0][0] * r[1][1] - r[0][1] * r[1][0]) / det]]
    t = (m[3], m[7], m[11])
    it = (-(inv[0][0] * t[0] + inv[0][1] * t[1] + inv[0][2] * t[2]),
          -(inv[1][0] * t[0] + inv[1][1] * t[1] + inv[1][2] * t[2]),
          -(inv[2][0] * t[0] + inv[2][1] * t[1] + inv[2][2] * t[2]))
    return [inv[0][0], inv[0][1], inv[0][2], it[0],
            inv[1][0], inv[1][1], inv[1][2], it[1],
            inv[2][0], inv[2][1], inv[2][2], it[2],
            0.0, 0.0, 0.0, 1.0]


def m_to_column_major(m):
    """glTF wants column-major 16 float arrays."""
    return [m[0], m[4], m[8], m[12],
            m[1], m[5], m[9], m[13],
            m[2], m[6], m[10], m[14],
            m[3], m[7], m[11], m[15]]


# -------------------------------------------------------------------- profiles
def profile_radius(profile, s, default=None):
    """Linear lookup into [(arc_pos, (ry, rz)), ...] sorted by arc_pos."""
    if not profile:
        return default
    if s <= profile[0][0]:
        return profile[0][1]
    if s >= profile[-1][0]:
        return profile[-1][1]
    lo, hi = 0, len(profile) - 1
    while hi - lo > 1:
        mid = (lo + hi) // 2
        if profile[mid][0] <= s:
            lo = mid
        else:
            hi = mid
    s0, r0 = profile[lo]
    s1, r1 = profile[hi]
    t = (s - s0) / (s1 - s0) if s1 > s0 else 0.0
    t = t * t * (3 - 2 * t) * 0.35 + t * 0.65  # soft easing, avoids kinks
    return (r0[0] + (r1[0] - r0[0]) * t, r0[1] + (r1[1] - r0[1]) * t)
