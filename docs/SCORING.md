# Scoring

Authoritative source: `server/scoring.js` (constants and math) and `server/ranks.js` (tiers).
Everything below mirrors those files. If they disagree, the files win — and this document should be corrected.

---

## Tiers

| Tier | ELO band | Color |
|---|---|---|
| Bronze | 0 – 999 | `#b07a4a` |
| Silver | 1000 – 1149 | `#b9c4d0` |
| Gold | 1150 – 1299 | `#f2c14a` |
| Platinum | 1300 – 1449 | `#5fe0cd` |
| Diamond | 1450 – 1599 | `#6cb6ff` |
| Master | 1600 – 1799 | `#b07cff` |
| Legend | 1800+ | `#ff5d3a` |

`MIN_RATING = 100`: the ladder never goes below this.

---

## Placement

`PLACEMENT_COUNT = 5`. A new profile plays five Tournament matches before joining the ladder.

Per-match performance index:

```
index = 0.50 × (kills / 30)
      + 0.20 × (score / 1800)
      + 0.30 × (won ? 1 : 0)
```

- Clamped to `[0, 2.0]`
- Averaged across the placement matches
- Rating:

```
rating = 850 + avgIndex × 325
```

| Property | Value |
|---|---|
| Floor | 850 |
| Ceiling | 1500 (Diamond) — `850 + 2.0 × 325` |
| Win weight | 30% — a tie-breaker with real weight, never the driver |

Placement **never** produces Master or Legend. Those bands have to be climbed afterwards.

Worked examples (all five matches identical):

| Line | Rating |
|---|---|
| 0 wins, 40 kills / 1800 score each | ~1132 (Silver) |
| 0 wins, 45 kills / 2700 score each | ~1191 (Gold) |
| 0 wins, 65 kills / 4000 score each | ~1347 (Platinum) |
| 5 wins, 0 kills | 948 |
| 5 wins, 40 kills / 2400 score each | ~1251 (Gold) |
| 5 wins, 65 kills each | ~1444 (Platinum) |
| 5 wins, 65 kills *and* 4000 score | 1500 (capped) |

The design intent is explicit in the code comments: going 0–5 with strong numbers must still place respectably.

Why the win weight is 0.30 and not 0.15: with 0.15 the entire gap between 0–5 and 5–0 at identical numbers was **49 points**, and an 0–5 line could place into Diamond. Placement is the first number a player sees, so it must not read as "you won games you did not win". 0.30 widens that gap to ~98 points while still leaving a hard-carry loss in a respectable band. **This is placement only.** The per-match curve below deliberately keeps the result as an anchor, not the decision.

---

## Per-match delta

```
before  = current rating (min 100)
tier    = tier for `before`
base    = won ? winBase : loseBase
weight  = won ? killWeight : killWeight × lossRelief
killTerm  = weight × (kills − killTarget)
scoreTerm = scoreWeight × (score − scoreTarget) / 100
raw     = base + killTerm + scoreTerm
delta   = round(clamp(raw, floor, ceil))
after   = max(100, before + delta)
```

`scoreWeight` is deliberately small (0.10) because personal score correlates strongly with kills; it is a tie-breaker, not a second driver.

### Per-tier table

| Tier | winBase | loseBase | killTarget | killWeight | lossRelief | scoreTarget | floor | ceil |
|---|---|---|---|---|---|---|---|---|
| Bronze | 32 | −14 | 12 | 0.25 | 1.5 | 720 | −20 | 45 |
| Silver | 30 | −16 | 18 | 0.30 | 1.5 | 1080 | −22 | 42 |
| Gold | 28 | −18 | 24 | 0.35 | 1.5 | 1440 | −25 | 40 |
| Platinum | 25 | −21 | 30 | 0.40 | 1.5 | 1800 | −28 | 38 |
| Diamond | 22 | −24 | 36 | 0.45 | 1.5 | 2160 | −30 | 35 |
| Master | 18 | −26 | 42 | 0.50 | 1.5 | 2520 | −33 | 32 |
| Legend | 14 | −28 | 48 | 0.55 | 1.5 | 2880 | −35 | 30 |

Notice the shape: as tiers rise, the win anchor shrinks, the loss anchor deepens, the expected kill count rises, and the ceiling falls. A high tier is harder to gain in and easier to lose in — by construction.

### Consequences worth stating in the UI

| Situation | Result |
|---|---|
| Legend, win, 0 kills | **Loses points** (`+14 + 0.55×(0−48)` ≈ −12 after score term) |
| Bronze, win, 0 kills | Still gains (`+32 + 0.25×(0−12)`) |
| Legend, loss, 65 kills | ≈ −12 instead of −35 (loss relief 1.5) |
| Same 30-kill win | Pays less at higher tiers |

This is why the UI must never describe the system as "±25". It is not a flat ladder, and stating otherwise is a factual error.

---

## Pony coins

Coins are a **participation currency**, fully separate from ELO. They cannot buy rating, and they are not lost on a loss.

| Event | Coins |
|---|---|
| Every scored Tournament match | +10 |
| Win | +5 |
| ≥ 40 kills in that match | +5 |
| Placement completed | +50 |

Written to `coin_ledger` with `amount`, `balance_after`, `reason`, `ref_type`, `ref_id`. Placement matches also pay the per-match amount; the +50 is paid once, at completion.

Intended spending: **preset animated profile decorations** (lightning, rainbow, similar). Player-uploaded backgrounds are not accepted — everything selectable is platform-made.

---

## Behavior signals

Not a punishment system. A single bad match is not evidence.

- A match with `kills === 0` **and** `score <= 200` writes a `low-output` row into `behavior_flags` (weight 1)
- Signals accumulate per player
- At `BEHAVIOR.reviewThreshold = 10` accumulated weight, the profile is flagged for **human review**
- Nothing automatic happens at the threshold: no ban, no rating change, no shadow restriction

The project owner reviews these manually. Keep it that way: an automated ban on aggregate suspicion would be a different product.

---

## What is deliberately missing

- No placement-match rating swings twice as hard — the earlier design said so; the current implementation does not apply a separate multiplier. Placement is a **rating derivation**, not a delta sequence. Do not reintroduce a "provisional multiplier" without a decision.
- No win-count ladder, no streak bonus, no opponent-average term, no soft reset.
- No season resets on the tournament path. There is exactly one ladder; the legacy `seasons` tables belong to the retired mode.
