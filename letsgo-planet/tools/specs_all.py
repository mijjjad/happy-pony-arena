"""The cast, in one list. Order = build order (and Unity prefab order)."""
from .species import wolf, deer, fox, bear, rabbit, boar

SPECIES = [
    wolf.SPEC,
    deer.SPEC,
    fox.SPEC,
    bear.SPEC,
    rabbit.SPEC,
    boar.SPEC,
]

BY_ID = {s["id"]: s for s in SPECIES}
