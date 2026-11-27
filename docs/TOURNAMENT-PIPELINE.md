# The Tournament pipeline

This is the core of the product. Everything else is presentation.

The whole job: take a player's own recent match rows from the Windows registry, decide which of them are **official Tournament** matches, and settle a platform rating for those only.

---

## 1. Where the data comes from

Registry key: `HKCU\Software\Pixel Gun Team\Pixel Gun 3D`

- The key holds **hundreds of values** (measured: 586 on one machine), and the ones that matter are named with a hash suffix, e.g. `slot_match_history_key_h<number>`.
- Therefore values must be located **by prefix**, never by an assumed exact name.
- The match-history value is `REG_BINARY` containing **UTF-8 JSON**.
- Its `.h` array holds the **most recent 10 matches** only. Anything older is gone from the client's reach.

Reading rules (both are load-bearing; see `docs/TRAPS.md`):

- Use the .NET registry API (`RegistryKey.GetValue`) for binary/large integer values.
- Do not shell out to `Get-ItemProperty` and hope: it fails or mangles large integer and binary values.

---

## 2. Per-match fields

Inside each element of `.h`:

| Field | Meaning | Notes |
|---|---|---|
| `t` | Match end time, Unix seconds | Client rejects values outside 1.5e9 … 4e9 |
| `m` | **Mode id** | `0` = ordinary match, `2` = Tournament (measured) |
| `r` | Result | `1` = win, `2` = loss |
| `c` | Official award counter for this match | Non-zero on Tournament matches |
| `x2` | Tournament marker | `true` on the measured Tournament rows |
| `p` | Participant array | One element per player; see below |

Inside a `p` element:

| Field | Meaning |
|---|---|
| `i` | Player UID |
| `k` | Kills |
| `s` | Personal score |
| `n` | Player name |

The client keeps **only the row where `i` equals the local player's own UID** and discards every other participant before sending anything.

**There is no death count in this data.** Any UI or calculation that needs deaths is inventing a number. This is why the profile page shows total kills and average kills instead of K/D.

---

## 3. Classification (the part that matters)

Measured sample, 10 matches on one account:

| Kind | `m` | `c` | `x2` | Count |
|---|---|---|---|---|
| Ordinary match | 0 | 0 | absent | 7 |
| Tournament | 2 | 20 / 20 / 10 | true | 3 |

From that, the active rule:

```js
DETECT = {
  modeAllowlist: [2],   // m === 2
  requireAward: true,   // and c > 0
  trophyKeyPattern: /^GmhTournament/i
}
```

Two routes, in priority order:

- **Route A — `mode-id`.** `modeId` in the allowlist, and (when `requireAward`) an award counter above zero. This is the primary and preferred route.
- **Route B — `trophy-delta`.** Compare the official Tournament trophy snapshot before and after. Any positive change marks a Tournament match. This exists as a fallback and for reconciliation.
- **Undecided → `pending-trophy`.** The row is **held**, written with a flag, and **does not advance the watermark**. It can be promoted later if a later snapshot proves it was a Tournament match.

### Why trophy delta alone is not enough

**A lost Tournament match does not reduce the trophy count.** A measured case: `m=2, r=2`, trophy delta `0`.

Consequence: a trophy-delta-only classifier silently drops every lost Tournament match. That is not a tuning issue; it is a wrong answer for roughly half of all matches. `m` was the missing signal all along — it was simply not present in the first five sample rows that were examined.

### Sample-size warning

`m=2` as the Tournament id rests on **three** Tournament samples. It is consistent and it works, but it is not a law of nature. If a future game build changes mode ids, Route A must be re-measured before being changed. Do not "generalize" the allowlist without fresh registry evidence.

---

## 4. The watermark (`last_seen_ts`)

`tourney_sync_state.last_seen_ts` is the highest match timestamp already **decided**. Rows above it are new.

The invariant that matters:

> **Advance the watermark only past matches that reached a conclusion.**

Implementation detail: iterate new rows in ascending `ts`; stop at the first held row. A held row blocks the watermark from jumping over it, so nothing can be silently swallowed. Without this, a single misclassification permanently discards a match — which is exactly what happened before the fix, and matches had to be recovered by manually rolling the watermark back.

`PENDING_TTL_SECONDS = 6h`: a held row older than six hours with no confirming trophy change is released as `not-tournament`. After that it is out of the recent-10 window anyway.

### Promotion of held rows

A held row can later be promoted to a settled row. The implementation deletes the held row and writes the settled row, so **one match never appears twice**. `SETTLED_METHODS = {trophy-delta, mode-id}` marks which rows count as settled.

---

## 5. The trophy snapshot

Tournament leaderboard keys all begin with `GmhTournament`, in several variants (`Global`, `Local`, `Last`, plus a data node keyed by UID). They carry a season number and a `po` value.

- Match them by the `^GmhTournament` prefix.
- Explicitly exclude other activity boards that also live under the same tree (`ArmsRace`, `Brawls2025`, `Debug2026`, `NewYear2025`, …). A loose match here invents Tournament results out of unrelated event progress.

---

## 6. Client payload contract

What the desktop client posts to `POST /api/tourney/ingest`:

```json
{
  "uid": "123456789",              // 4–20 digits, required
  "playerName": "PolokLOL",
  "capturedAt": 1795762184,        // optional, Unix seconds
  "matches": [
    { "ts": 1795762184, "modeId": 2, "c": 20, "result": 1,
      "rawP": 4, "kills": 16, "score": 1209, "team": 0, "rows": 6 }
  ],
  "tournaments": [
    { "key": "...GmhTournamentGlobal...", "type": "Global", "season": 34, "po": 20 }
  ]
}
```

Server-side normalization (`normalizePayload`):

- `uid` must match `/^\d{4,20}$/`
- rows with `ts` outside `1.5e9 … 4e9` are dropped (clock garbage)
- rows are sorted ascending by `ts`
- `result === 1` means a win; anything else is a loss

Server response (`ingest`):

- `settled[]` — rows that were scored, each with `eloBefore`, `eloAfter`, `eloDelta`, `coins`, `breakdown`, and placement info when applicable
- `skipped[]` — rows recognized but not attributable, each carrying a `flag` such as `pending-trophy`
- `note` — why nothing settled, e.g. `no-tournament-mode`

The client renders these as result codes. Treat the server's response as the only truth about what happened.

---

## 7. Idempotency

Every settled row is keyed by `(user_id, game_uid, played_ts)` and carries a `raw_hash` over `uid|ts|kills|score|result`. Re-syncing the same match does not create a second row and does not pay coins twice. If you change the payload shape, keep the hash inputs stable or you will silently re-rate history.

---

## 8. What to check when a match "does not count"

In this order, because this is the actual order of likelihood:

1. Was `modeId` present and equal to an allowed value? (Most common cause.)
2. Was it below the watermark (already decided, perhaps wrongly)? Check `tourney_sync_state.last_seen_ts`.
3. Is it held as `pending-trophy` and younger than six hours? It will settle on a later sync.
4. Was it a duplicate by `raw_hash`?
5. Only then suspect the scoring math — which is covered by `scripts/test-tourney.mjs`.

Do not start by "fixing" detection. Start by dumping the raw row and the state row.
