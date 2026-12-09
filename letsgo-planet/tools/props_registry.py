"""The prop catalogue for LET GO.

Grouped by the game's verb set. Each entry: name, builder, footprint (m radius),
height (m), which world states it belongs to, gameplay tags.

states:  dry      — the dead opening world
         restored — after the player greens the basin
         anomaly  — the four broken frames
"""
from .world import props as P


def registry():
    R = []

    def add(name, build, family, footprint, height, states, tags, mat_overrides=None,
            collider="mesh", snap=True, size=None, variants=None):
        """size: S/M/L build class (L = landmark scale, M = placeable,
        S = hand-scale detail). variants: other prop names that are the same
        object in a different world state (dry <-> restored <-> anomaly), so
        the runtime can cross-fade between them in place."""
        R.append(dict(name=name, build=build, family=family, footprint=footprint,
                      height=height, states=states, tags=tags,
                      mats=mat_overrides or {}, collider=collider, snap=snap,
                      size=size or ("L" if height >= 3.0 else "M" if height >= 0.5 else "S"),
                      variants=variants or []))

    # ------------------------------------------------------------ dry world
    add("tree_dead_a", lambda r: P.dead_tree(r, 6.4, 0.17, 6, 0.5), "trees", 2.4, 6.4,
        ["dry"], ["climbable", "landmark", "perch"], variants=["tree_living_a"])
    add("tree_dead_b", lambda r: P.dead_tree(r, 4.2, 0.12, 4, 0.9), "trees", 1.6, 4.2,
        ["dry"], ["climbable", "perch"], variants=["tree_living_b"])
    add("tree_dead_c", lambda r: P.dead_tree(r, 9.0, 0.26, 7, 0.3), "trees", 3.4, 9.0,
        ["dry", "anomaly"], ["landmark", "warped"], variants=["tree_living_c"])
    add("bush_dead_a", lambda r: P.dead_bush(r, 1.1, 22), "shrubs", 0.7, 1.1, ["dry"], ["cover"],
        variants=["shrub_a"])
    add("bush_dead_b", lambda r: P.dead_bush(r, 0.7, 14), "shrubs", 0.45, 0.7, ["dry"], ["cover"],
        variants=["shrub_b"])
    add("grass_dry", lambda r: P.grass_tuft(r, 9, 0.34, cell="dry_grass"), "grass", 0.25, 0.34,
        ["dry"], ["ground_cover"], snap=True, variants=["grass_lush"])
    add("rock_a", lambda r: P.rock(r, 0.9, 3), "rocks", 1.0, 0.9, ["dry", "restored", "anomaly"], ["collide"],
        variants=["stone_mossy"])
    add("rock_b", lambda r: P.rock(r, 0.35, 2), "rocks", 0.4, 0.35, ["dry", "restored", "anomaly"], ["collide"])
    add("boulders", lambda r: P.boulder_cluster(r, 3, 1.5), "rocks", 1.9, 1.2,
        ["dry", "restored"], ["collide", "landmark"])
    add("log_fallen", lambda r: P.fallen_log(r, 2.6, 0.24), "logs", 1.5, 0.4,
        ["dry", "restored"], ["collide", "cover"])
    add("stump", lambda r: P.stump(r, 0.3, 0.45), "logs", 0.4, 0.45, ["dry", "restored"], ["collide"])

    # -------------------------------------------------------- restored world
    add("tree_living_a", lambda r: P.living_tree(r, 7.2, 0.22, 2600, 1.9), "trees", 2.8, 7.2,
        ["restored"], ["climbable", "landmark", "shade", "perch"])
    add("tree_living_b", lambda r: P.living_tree(r, 5.0, 0.16, 1500, 1.4), "trees", 2.0, 5.0,
        ["restored"], ["climbable", "shade"])
    add("tree_living_c", lambda r: P.living_tree(r, 3.2, 0.10, 750, 0.95), "trees", 1.3, 3.2,
        ["restored"], ["climbable"])
    add("shrub_a", lambda r: P.shrub(r, 1.0, 240), "shrubs", 0.9, 1.0, ["restored"], ["cover", "browse"])
    add("shrub_b", lambda r: P.shrub(r, 0.6, 130), "shrubs", 0.55, 0.6, ["restored"], ["cover", "browse"])
    add("grass_lush", lambda r: P.grass_tuft(r, 9, 0.45, cell="lush_grass"), "grass", 0.3, 0.45,
        ["restored"], ["ground_cover", "graze"])
    add("fern_a", lambda r: P.fern(r, 0.8, 10), "ground", 0.8, 0.5, ["restored"], ["cover"])
    add("mushrooms", lambda r: P.mushroom(r, 9), "ground", 0.35, 0.18, ["restored"], ["detail"])
    add("reed_bed", lambda r: P.reed(r, 12, 1.4), "water", 0.35, 1.4, ["restored"], ["waterside"])
    add("stone_mossy", lambda r: P.rock(r, 0.7, 3), "rocks", 0.8, 0.7, ["restored"], ["collide"])

    # -------------------------------------------------------- player devices
    add("feed_pile", lambda r: P.feed_pile(r, 220, 0.6), "feeding", 0.7, 0.06,
        ["dry", "restored"], ["interactive", "attracts:wolf,deer,fox,boar,hare,bear"])
    add("grain_bag", lambda r: P.grain_bag(r, 0.55), "feeding", 0.45, 0.62,
        ["dry", "restored"], ["interactive", "storage"])
    add("auto_feeder", lambda r: P.auto_feeder(r), "feeding", 0.6, 1.8,
        ["dry", "restored"], ["interactive", "powered", "attracts:wolf,deer,fox,boar,hare"])
    add("water_trough", lambda r: P.water_trough(r), "water", 0.95, 0.82,
        ["dry", "restored"], ["interactive", "water_source"])
    add("well_pump", lambda r: P.well_pump(r), "water", 0.6, 1.15,
        ["dry", "restored"], ["interactive", "water_source", "buildable"])
    add("salt_lick", lambda r: P.salt_lick(r), "feeding", 0.25, 0.45,
        ["dry", "restored"], ["interactive", "attracts:deer,boar,hare"])
    add("hide_shelter", lambda r: P.hide_shelter(r), "shelter", 1.5, 1.2,
        ["dry", "restored"], ["buildable", "shelter", "photograph_spot"])
    add("fence", lambda r: P.fence_segment(r), "fence", 1.4, 1.1,
        ["dry", "restored"], ["buildable", "barrier"], collider="box")
    add("observe_post", lambda r: P.observe_post(r), "shelter", 1.9, 1.9,
        ["dry", "restored"], ["buildable", "player_base", "photograph_spot"])
    add("camera_trap", lambda r: P.camera_trap(r), "camera", 0.22, 0.62,
        ["dry", "restored"], ["interactive", "records", "buildable"])
    add("photo_camera", lambda r: P.photo_camera(r), "camera", 0.09, 0.16,
        ["dry", "restored"], ["handheld", "player_tool"])

    # -------------------------------------------------------------- anomaly
    add("glyph_plank", lambda r: P.glyph_plank(r), "anomaly", 0.6, 2.3,
        ["anomaly"], ["horror", "watched"])
    return R
