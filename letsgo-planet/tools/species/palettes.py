"""Per-species detail palettes: paws, claws, nose leather, inner ear, eye rims.

Values are linear RGB (glTF baseColorFactor space). Kept apart from the shape
specs so colour can be retuned without touching proportions.
"""

PALETTES = {
    # grey wolf: sooty paws, near-black nose, thin dark eye rims, dull pink ear
    "wolf": dict(paw=(0.075, 0.068, 0.060, 1), claw=(0.020, 0.018, 0.016, 1),
                 nose=(0.014, 0.013, 0.013, 1), inner_ear=(0.135, 0.090, 0.085, 1),
                 eye_rim=(0.020, 0.018, 0.016, 1)),
    # red deer: hard dark hooves, wet black nose, pale ear interior
    "deer": dict(paw=(0.030, 0.025, 0.021, 1), claw=(0.024, 0.020, 0.017, 1),
                 nose=(0.010, 0.009, 0.009, 1), inner_ear=(0.240, 0.170, 0.150, 1),
                 eye_rim=(0.020, 0.017, 0.014, 1)),
    # red fox: black socks and ear backs, cream ear lining
    "fox": dict(paw=(0.016, 0.014, 0.013, 1), claw=(0.012, 0.011, 0.010, 1),
                nose=(0.010, 0.009, 0.009, 1), inner_ear=(0.300, 0.230, 0.200, 1),
                eye_rim=(0.018, 0.015, 0.013, 1)),
    # brown bear: dark pads, pale bone claws
    "bear": dict(paw=(0.048, 0.038, 0.030, 1), claw=(0.420, 0.380, 0.300, 1),
                 nose=(0.012, 0.011, 0.011, 1), inner_ear=(0.110, 0.085, 0.072, 1),
                 eye_rim=(0.020, 0.016, 0.012, 1)),
    # hare: dusky brown soles, pink-grey nose, thin pink ear lining
    "lagomorph": dict(paw=(0.150, 0.125, 0.100, 1), claw=(0.070, 0.060, 0.050, 1),
                      nose=(0.180, 0.120, 0.115, 1), inner_ear=(0.330, 0.220, 0.200, 1),
                      eye_rim=(0.045, 0.035, 0.028, 1)),
    # wild boar: black trotters, gristly pale tusks handled separately
    "boar": dict(paw=(0.030, 0.026, 0.022, 1), claw=(0.040, 0.034, 0.028, 1),
                 nose=(0.150, 0.115, 0.105, 1), inner_ear=(0.090, 0.070, 0.060, 1),
                 eye_rim=(0.022, 0.018, 0.014, 1)),
}
