"""Per-species animation clip definitions.

Clips are functions of normalised time t in [0,1] returning
(world_rotations, feet_targets, body_offset, extra_translations).

Rotation helpers: rx/r y/rz in degrees. Poses are authored additively on top of
the rest pose, so "head down 25 degrees" means exactly that.

Behaviour behind the clips (the game reads these as states):
  idle        resting, slow breathing, occasional ear flick, tail low sway
  alert       head high, ears forward, weight on forehand — sees the player
  stare       unnatural stillness used by the camera anomalies
  graze       head down cropping grass, small steps
  sniff       nose to ground, investigating scent
  feed        head down at an artificial feeder — the "fed" behaviour
  wait_feed   standing at the feeder, head up, waiting (dependency)
  stalk       crouched approach, tail low, paws placed carefully
  circle      pack circling — lateral movement, head tracking the centre
  lunge       final burst, jaws open
  bite        kill bite: head shake
  howl        head raised, throat extended, long call
  threat      ears back, lips curled, body lowered
  flee        full gallop
  trot        travelling
  walk        slow travel
  rest        lying down (all four legs folded) — deer and wolf rest pose
  death       collapse
  pant        heat / exhaustion, tongue out, fast breathing
"""
import math

from .anim import Animator, GAITS, rot, compose

D = math.radians


class Clips:
    def __init__(self, rig, spec):
        self.a = Animator(rig, spec)
        self.spec = spec
        self.rest_pose = self.a.rest_feet()

    # ------------------------------------------------------------------ utils
    def breathe(self, t, rate=0.45, amp=1.0):
        ph = t * math.tau * rate
        s = math.sin(ph)
        return {
            "spine_02": compose(((1, 0, 0), 0.5 * amp * s)),
            "chest": compose(((1, 0, 0), -0.8 * amp * s)),
            "neck_01": compose(((1, 0, 0), 0.7 * amp * s)),
        }

    def merge(self, *poses):
        out = {}
        for p in poses:
            out.update(p)
        return out

    def feet_shift(self, dz=0.0, lift=None, front=True, back=True):
        f = dict(self.rest_pose)
        for k in f:
            x, y, z = f[k]
            if (k in ("FL", "FR") and front) or (k in ("HL", "HR") and back):
                f[k] = (x, (lift or {}).get(k, y), z + dz)
        return f

    # ---------------------------------------------------------------- clips
    def idle(self, t):
        ph = t * math.tau
        wq = self.breathe(t, rate=1.0, amp=0.8)
        wq["head"] = compose(((0, 1, 0), 1.2 * math.sin(ph * 0.5)),
                            ((1, 0, 0), 1.0 * math.sin(ph * 0.7 + 1)))
        wq["neck_02"] = compose(((1, 0, 0), -1.5 + 0.8 * math.sin(ph * 0.7)))
        wq["tail_01"] = compose(((1, 0, 0), -12 + 2 * math.sin(ph * 0.8)))
        for i, b in enumerate(("tail_02", "tail_03", "tail_04")):
            wq[b] = compose(((0, 0, 1), (2.5 + i) * math.sin(ph * 0.9 - i * 0.6)))
        # ear flick every cycle
        flick = max(0.0, math.sin(ph * 2.0) ** 12)
        wq["ear_01_L"] = compose(((1, 0, 0), -18 * flick))
        wq["ear_02_L"] = compose(((1, 0, 0), -10 * flick))
        feet = dict(self.rest_pose)
        return wq, feet, (0.0, 0.0, 0.0), {}

    def alert(self, t):
        wq = self.breathe(t, rate=1.4, amp=0.5)
        wq["neck_01"] = compose(((1, 0, 0), -6), ((0, 1, 0), 3 * math.sin(t * math.tau)))
        wq["neck_02"] = compose(((1, 0, 0), -8))
        wq["head"] = compose(((1, 0, 0), 4 + 1.2 * math.sin(t * math.tau * 2)))
        wq["ear_01_L"] = compose(((1, 0, 0), 6), ((0, 0, 1), -6))
        wq["ear_01_R"] = compose(((1, 0, 0), 6), ((0, 0, 1), 6))
        wq["tail_01"] = compose(((1, 0, 0), -18))
        wq["pelvis"] = compose(((1, 0, 0), 1.5))
        return wq, dict(self.rest_pose), (0, 0.005, 0), {}

    def stare(self, t):
        # used by the "four-frame anomaly" scenes: alive things go still
        wq = self.breathe(t, rate=0.2, amp=0.15)
        wq["neck_01"] = compose(((1, 0, 0), -2))
        wq["head"] = compose(((1, 0, 0), 8))
        wq["ear_01_L"] = compose(((1, 0, 0), 4))
        wq["ear_01_R"] = compose(((1, 0, 0), 4))
        return wq, dict(self.rest_pose), (0, 0, 0), {}

    def graze(self, t):
        ph = t * math.tau
        wq = self.breathe(t, rate=0.8, amp=0.6)
        wq["neck_01"] = compose(((1, 0, 0), 22 + 3 * math.sin(ph)))
        wq["neck_02"] = compose(((1, 0, 0), 16 + 2 * math.sin(ph + 1)))
        wq["head"] = compose(((1, 0, 0), 14 + 3 * math.sin(ph * 1.5)))
        wq["jaw"] = compose(((1, 0, 0), 4 + 3 * math.sin(ph * 3)))
        wq["tail_01"] = compose(((1, 0, 0), -8))
        for i, b in enumerate(("tail_02", "tail_03", "tail_04")):
            wq[b] = compose(((0, 0, 1), 3 * math.sin(ph * 1.3 - i * 0.5)))
        feet = dict(self.rest_pose)
        # shift one fore foot occasionally
        sw = math.sin(ph * 0.5)
        if sw > 0.6:
            f = feet["FR"]
            feet["FR"] = (f[0], 0.02 * (sw - 0.6) / 0.4, f[2] - 0.04 * (sw - 0.6) / 0.4)
        return wq, feet, (0, -0.01, 0), {}

    def sniff(self, t):
        ph = t * math.tau
        wq = self.breathe(t, rate=1.2, amp=0.5)
        wq["neck_01"] = compose(((1, 0, 0), 20))
        wq["neck_02"] = compose(((1, 0, 0), 12), ((0, 1, 0), 6 * math.sin(ph * 2)))
        wq["head"] = compose(((1, 0, 0), 10), ((0, 1, 0), 8 * math.sin(ph * 2 + 0.5)))
        wq["tail_01"] = compose(((1, 0, 0), -22))
        return wq, dict(self.rest_pose), (0, -0.01, 0), {}

    def feed(self, t):
        # the behaviour the game is about: heads down at an artificial feeder
        ph = t * math.tau
        wq = dict(self.graze(t)[0])
        wq["neck_01"] = compose(((1, 0, 0), 26 + 2 * math.sin(ph)))
        wq["neck_02"] = compose(((1, 0, 0), 18))
        wq["jaw"] = compose(((1, 0, 0), 6 + 4 * math.sin(ph * 4)))
        return wq, dict(self.rest_pose), (0, -0.02, 0), {}

    def wait_feed(self, t):
        # standing at the feeder, head up, waiting — dependent behaviour
        ph = t * math.tau
        wq = self.breathe(t, rate=0.7, amp=0.6)
        wq["neck_01"] = compose(((1, 0, 0), -4), ((0, 1, 0), 4 * math.sin(ph * 0.5)))
        wq["head"] = compose(((1, 0, 0), -2))
        wq["ear_01_L"] = compose(((0, 0, 1), -4))
        wq["ear_01_R"] = compose(((0, 0, 1), 4))
        wq["tail_01"] = compose(((1, 0, 0), -10))
        return wq, dict(self.rest_pose), (0, 0.002 * math.sin(ph), 0), {}

    def walk(self, t):
        wq, feet, bob, _ = self.a.gait_pose(t, "walk")
        wq["neck_01"] = compose(((1, 0, 0), -3))
        return wq, feet, bob, {}

    def trot(self, t):
        wq, feet, bob, _ = self.a.gait_pose(t, "trot")
        return wq, feet, bob, {}

    def gallop(self, t):
        wq, feet, bob, _ = self.a.gait_pose(t, "gallop")
        return wq, feet, bob, {}

    def canter(self, t):
        wq, feet, bob, _ = self.a.gait_pose(t, "canter")
        return wq, feet, bob, {}

    def stalk(self, t):
        wq, feet, bob, _ = self.a.gait_pose(t, "stalk")
        # crouch: lower the whole body, head level with the shoulders
        wq["neck_01"] = compose(((1, 0, 0), 10))
        wq["neck_02"] = compose(((1, 0, 0), -12))
        wq["head"] = compose(((1, 0, 0), -4))
        wq["tail_01"] = compose(((1, 0, 0), -30))
        for b in ("tail_02", "tail_03", "tail_04"):
            wq[b] = compose(((1, 0, 0), -4))
        # body drops: feet targets stay, pelvis translation pushes down
        return wq, feet, (-0.0, -0.045 + bob[1], 0.0), {}

    def circle(self, t):
        # pack circling: lateral steps, head locked on a target inside the circle
        ph = t * math.tau
        wq = self.breathe(t, rate=1.0, amp=0.5)
        wq["root"] = compose(((0, 1, 0), 6 * math.sin(ph)))
        wq["pelvis"] = compose(((0, 0, 1), 3 * math.sin(ph)))
        wq["chest"] = compose(((0, 0, 1), -3 * math.sin(ph)), ((0, 1, 0), -8 * math.sin(ph)))
        wq["neck_01"] = compose(((0, 1, 0), 10 * math.sin(ph)), ((1, 0, 0), 2))
        wq["neck_02"] = compose(((0, 1, 0), 8 * math.sin(ph)))
        wq["head"] = compose(((1, 0, 0), 6), ((0, 1, 0), 4 * math.sin(ph * 2)))
        wq["jaw"] = compose(((1, 0, 0), 3 + 2 * math.sin(ph * 2)))
        wq["tail_01"] = compose(((1, 0, 0), -26))
        feet = dict(self.rest_pose)
        for k, phs in (("FL", 0.0), ("FR", 0.5), ("HL", 0.25), ("HR", 0.75)):
            x, y, z = feet[k]
            st = math.sin((t + phs) * math.tau)
            feet[k] = (x, max(0.0, st) * 0.06, z + 0.05 * st)
        return wq, feet, (0, 0.006 * math.sin(ph * 2), 0), {}

    def lunge(self, t):
        # a burst of acceleration: forehand drives forward, jaws open, tail out
        k = math.sin(t * math.pi) ** 0.7
        wq = {}
        wq["pelvis"] = compose(((1, 0, 0), -6 * k))
        wq["spine_01"] = compose(((1, 0, 0), -4 * k))
        wq["chest"] = compose(((1, 0, 0), 5 * k))
        wq["neck_01"] = compose(((1, 0, 0), 12 * k))
        wq["neck_02"] = compose(((1, 0, 0), 8 * k))
        wq["head"] = compose(((1, 0, 0), -6 * k))
        wq["jaw"] = compose(((1, 0, 0), 26 * k))
        wq["tail_01"] = compose(((1, 0, 0), 6 * k))
        feet = dict(self.rest_pose)
        for kk in ("FL", "FR"):
            x, y, z = feet[kk]
            feet[kk] = (x, 0.10 * k, z - 0.16 * k)
        for kk in ("HL", "HR"):
            x, y, z = feet[kk]
            feet[kk] = (x, 0.02 * k, z + 0.10 * k)
        return wq, feet, (0, 0.03 * k, -0.06 * k), {}

    def bite(self, t):
        ph = t * math.tau
        sh = math.sin(ph * 4)
        wq = {}
        wq["neck_01"] = compose(((1, 0, 0), 6), ((0, 1, 0), 10 * sh), ((0, 0, 1), 5 * sh))
        wq["neck_02"] = compose(((1, 0, 0), 4), ((0, 1, 0), 8 * sh))
        wq["head"] = compose(((1, 0, 0), 8), ((0, 1, 0), 12 * sh))
        wq["jaw"] = compose(((1, 0, 0), 14 + 12 * math.sin(ph * 6)))
        wq["pelvis"] = compose(((1, 0, 0), 4))
        wq["tail_01"] = compose(((1, 0, 0), -6))
        feet = dict(self.rest_pose)
        feet["FL"] = (feet["FL"][0], 0.0, feet["FL"][2] - 0.05)
        feet["FR"] = (feet["FR"][0], 0.0, feet["FR"][2] + 0.05)
        return wq, feet, (0, 0.01, 0), {}

    def howl(self, t):
        k = math.sin(t * math.pi) ** 0.5
        wq = self.breathe(t, rate=1.6, amp=0.4)
        wq["pelvis"] = compose(((1, 0, 0), -3 * k))
        wq["chest"] = compose(((1, 0, 0), -4 * k))
        wq["neck_01"] = compose(((1, 0, 0), -34 * k))
        wq["neck_02"] = compose(((1, 0, 0), -22 * k))
        wq["head"] = compose(((1, 0, 0), -14 * k))
        wq["jaw"] = compose(((1, 0, 0), 22 * k))
        wq["tail_01"] = compose(((1, 0, 0), -6 - 8 * k))
        foot = dict(self.rest_pose)
        return wq, foot, (0, -0.01 * k, 0), {}

    def threat(self, t):
        ph = t * math.tau
        wq = {}
        wq["neck_01"] = compose(((1, 0, 0), 14))
        wq["neck_02"] = compose(((1, 0, 0), 4), ((0, 0, 1), 2 * math.sin(ph * 2)))
        wq["head"] = compose(((1, 0, 0), 10), ((0, 0, 1), 2 * math.sin(ph * 2)))
        wq["ear_01_L"] = compose(((0, 0, 1), 26), ((1, 0, 0), -14))
        wq["ear_01_R"] = compose(((0, 0, 1), -26), ((1, 0, 0), -14))
        wq["jaw"] = compose(((1, 0, 0), 18 + 4 * math.sin(ph * 3)))
        wq["tail_01"] = compose(((1, 0, 0), 10))
        wq["pelvis"] = compose(((1, 0, 0), 5))
        wq["chest"] = compose(((1, 0, 0), 3))
        feet = dict(self.rest_pose)
        for k in ("FL", "FR"):
            x, y, z = feet[k]
            feet[k] = (x, 0, z - 0.06)
        return wq, feet, (0, -0.03, 0), {}

    def flee(self, t):
        return self.gallop(t)

    def rest(self, t):
        """Lying down: body on the ground, legs folded under, head up or down."""
        ph = t * math.tau
        wq = self.breathe(t, rate=0.7, amp=0.7)
        wq["pelvis"] = compose(((1, 0, 0), -2))
        wq["chest"] = compose(((1, 0, 0), -1))
        wq["neck_01"] = compose(((1, 0, 0), 6 + 3 * math.sin(ph * 0.4)))
        wq["neck_02"] = compose(((1, 0, 0), 4))
        wq["head"] = compose(((1, 0, 0), 6 + 4 * math.sin(ph * 0.3)))
        wq["tail_01"] = compose(((1, 0, 0), -8))
        feet = dict(self.rest_pose)
        # fold legs: bring targets up and in under the body
        for k in feet:
            x, y, z = feet[k]
            feet[k] = (x * 0.45, y + 0.10, z + (0.10 if k[0] == "F" else -0.12))
        return wq, feet, (0, -0.34, 0.06), {}

    def death(self, t):
        k = min(1.0, t * 1.15) ** 0.8
        wq = {}
        wq["pelvis"] = compose(((1, 0, 0), 22 * k), ((0, 0, 1), 26 * k))
        wq["spine_01"] = compose(((0, 0, 1), 10 * k))
        wq["chest"] = compose(((1, 0, 0), 10 * k), ((0, 0, 1), 12 * k))
        wq["neck_01"] = compose(((1, 0, 0), 30 * k), ((0, 1, 0), 20 * k))
        wq["neck_02"] = compose(((1, 0, 0), 20 * k))
        wq["head"] = compose(((1, 0, 0), 14 * k))
        wq["jaw"] = compose(((1, 0, 0), 6 * k))
        for b in ("ear_01_L", "ear_01_R"):
            wq[b] = compose(((1, 0, 0), -40 * k))
        for b in ("tail_01", "tail_02", "tail_03", "tail_04"):
            wq[b] = compose(((1, 0, 0), 4 * k))
        feet = dict(self.rest_pose)
        for kk in feet:
            x, y, z = feet[kk]
            feet[kk] = (x * (1 + 0.3 * k), y, z + 0.18 * k)
        return wq, feet, (0, -0.52 * k, 0.10 * k), {}

    def pant(self, t):
        ph = t * math.tau
        wq = {}
        wq["chest"] = compose(((1, 0, 0), -1 + 1.5 * math.sin(ph * 4)))
        wq["neck_01"] = compose(((1, 0, 0), 16))
        wq["neck_02"] = compose(((1, 0, 0), 6))
        wq["head"] = compose(((1, 0, 0), 4))
        wq["jaw"] = compose(((1, 0, 0), 16 + 3 * math.sin(ph * 6)))
        wq["tail_01"] = compose(((1, 0, 0), 8))
        for i, b in enumerate(("tail_02", "tail_03", "tail_04")):
            wq[b] = compose(((0, 0, 1), 4 * math.sin(ph * 2 - i * 0.4)))
        return wq, dict(self.rest_pose), (0, -0.015, 0), {}

    def drag(self, t):
        """Carcass drag: head low, body skewed, front legs pushing."""
        wq, feet, bob, _ = self.a.gait_pose(t, "walk")
        wq["neck_01"] = compose(((1, 0, 0), 22))
        wq["neck_02"] = compose(((1, 0, 0), 10))
        wq["head"] = compose(((1, 0, 0), 6))
        wq["pelvis"] = compose(((1, 0, 0), 4), ((0, 0, 1), 3))
        return wq, feet, (0, bob[1] - 0.02, 0), {}


CLIP_TABLE = [
    # name, duration (s), loop, fps
    ("Idle", 6.0, True, 24),
    ("Alert", 3.0, True, 24),
    ("Stare", 4.0, True, 20),
    ("Graze", 5.0, True, 24),
    ("Sniff", 4.0, True, 24),
    ("Feed", 5.0, True, 24),
    ("WaitFeed", 6.0, True, 20),
    ("Walk", 1.6, True, 30),
    ("Trot", 1.0, True, 30),
    ("Canter", 0.85, True, 30),
    ("Gallop", 0.62, True, 30),
    ("Stalk", 3.2, True, 24),
    ("Circle", 4.0, True, 24),
    ("Lunge", 0.7, False, 30),
    ("Bite", 1.2, True, 30),
    ("Howl", 4.5, False, 24),
    ("Threat", 2.4, True, 24),
    ("Pant", 2.6, True, 24),
    ("Rest", 8.0, True, 20),
    ("Death", 2.6, False, 30),
    ("Drag", 2.0, True, 24),
]

DEER_CLIPS = {"Idle", "Alert", "Stare", "Graze", "Sniff", "Feed", "WaitFeed", "Walk",
              "Trot", "Canter", "Gallop", "Lunge", "Threat", "Rest", "Death", "Pant"}


def build_all(clips: Clips, names=None, scale_speed=1.0):
    out = []
    for (name, dur, loop, fps) in CLIP_TABLE:
        if names is not None and name not in names:
            continue
        fn = getattr(clips, name.lower(), None)
        if fn is None:
            continue
        d = dur * scale_speed
        frames = clips.a.bake(name, d, fps, fn, loop=loop)
        out.append(dict(name=name, fps=fps, loop=loop, duration=d, frames=frames))
    return out
