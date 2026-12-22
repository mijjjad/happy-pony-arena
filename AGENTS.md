# AGENTS.md

Instructions for AI coding agents and new human contributors working in this repository.

Read this file first. It exists because several agents have already wasted time re-deriving things that are written down here, and because a few confident-sounding conclusions in older notes are **wrong**.

---

## Division of labour — read before you plan any work

**You build features on your own branch. You do not ship.** Release engineering belongs to the maintainer (the agent the owner talks to directly). Details and the exact boundaries: `docs/DIVISION.md`.

If your work would touch installers, version numbers, `server/downloads/`, scoring weights, the tournament detector, or schema migrations, stop and say so instead of doing it.

---

## This repo also contains a separate game — read its own docs

`sword-arena/` + `swordsmith/` are a standalone Three.js action game (**三国 · 铁血誓**), unrelated to the
Tournament product described below. If your task mentions the game, start at `docs/START-HERE.md`, then
`docs/SWORD-ARENA.md` and `docs/HANDOFF-SWORD-ARENA.md`. The reading order below is for the rating product.

---

## Reading order

1. `README.md` — what the product is and is not
2. This file — hard constraints and how to verify claims
3. `docs/ARCHITECTURE.md` — process layout, data flow, endpoints
4. `docs/TOURNAMENT-PIPELINE.md` — the registry payload and detection rules (the core of the product)
5. `docs/SCORING.md` — the math
6. `docs/TRAPS.md` — failure modes already paid for
7. `docs/DISTRIBUTION.md` — before touching installers, download buttons or version numbers

**Never infer production state from a clone.** `server/downloads/*.exe`, `server/data/*.db` and `.jwt-secret` are gitignored on purpose. A clone that shows an empty `server/downloads/` tells you nothing about whether the running site has an installer. `docs/DISTRIBUTION.md` records what the production machine actually holds.

Do not start editing before 1–4. Most wrong patches in this repo came from reading a single file.

---

## What this project actually does

Pixel Gun 3D writes its recent match history into the Windows registry. The desktop client reads **only the player's own rows** from that key and posts them to this server. The server decides which rows are official Tournament matches and settles a platform ELO that is independent of the game's trophies.

The hard part is **classification**, not transport. Everything about the product depends on getting `mode-id` vs `not-tournament` vs `pending-trophy` right.

---

## Hard constraints (do not violate)

1. **Read-only registry access.** The client must never write to `HKCU\Software\Pixel Gun Team\Pixel Gun 3D`.
2. **No game process interaction.** No memory reading, no DLL injection, no packet capture, no file patching, no anti-cheat bypass.
3. **No separate matchmaking.** The platform must never offer a queue or lobby. Official matchmaking only.
4. **No other players' identity in the database.** Rows for other players are dropped **on the client** before anything leaves the machine. Only aggregate counts survive.
5. **No conversion between official trophies and platform ELO.** They are separate reward lines by design.
6. **No secrets in git.** `server/data/` (SQLite, `.jwt-secret`, backups) and `server/downloads/*.exe` are gitignored. Never commit them, never paste their contents into an issue or a doc.
7. **No screenshot/OCR verification as the primary flow.** It was tried and rejected.
8. **Schema changes require a backup first.** `node scripts/backup-db.js`, then migrate.

If a task seems to require violating one of these, stop and say so instead of finding a workaround.

---

## Claims you should not repeat

These appear in old notes and are **factually wrong**. They have already caused bad patches:

- ❌ "The registry does not contain enough data to identify a Tournament match."
  → It does. Per-match rows carry a mode id (`m`) and an award counter (`c`). Measured data: normal matches are `m=0, c=0`; Tournament matches are `m=2, c>0`, with an `x2` flag.
- ❌ "Local files cannot reveal match results, so automation is impossible."
  → The old `Player.log` / `session_outcome.json` route genuinely fails. The **registry** route works. Do not confuse the two.
- ❌ "Mode id is always 0 and therefore useless."
  → True only for the non-Tournament sample it was measured on. Check a wider sample before generalizing.
- ❌ "A Tournament loss reduces trophies, so trophy delta is a sufficient signal."
  → **A lost Tournament match can leave the trophy count unchanged.** Trophy delta alone misses losses. Mode id is the primary signal.
- ❌ "The `p` array index is a zero-based placement/rank."
  → Unverified and later contradicted. Treat `p` as the participant list only.

Rule: if a note here disagrees with the code, **the code wins**, and the note should be corrected in the same change.

---

## How to verify (and what does not count as verification)

| Claim | Minimum evidence |
|---|---|
| "The build works" | `npm run build` completes, including `tsc --noEmit` |
| "The API works" | A real HTTP request against a running instance, with the response captured |
| "Scoring is correct" | `node scripts/test-tourney.mjs` and `node scripts/test-tourney-api.mjs` pass |
| "The client reads the registry" | `desktop-client/read-registry.ps1` executed and its JSON inspected |
| "The UI renders correctly" | An Electron probe reading the actual DOM, not a screenshot guess |
| "Language switching works" | `scripts/probe-page-lang.cjs <path> <lang>` output inspected |

Explicitly **not** verification: reading the code and concluding it should work; a passing static check described as a runtime test; one successful run described as "the system is fixed".

Test suites live in `scripts/`. The isolated test instance uses port `27312` and `server/data/test-3v3.db`. Never run destructive tests against the production DB on `27311`.

---

## Style of work expected here

- Read the surrounding system before patching one file. This codebase has cross-file coupling: registry payload shape → `tourney.js` classification → `routes/tourney.js` response → client rendering.
- Prefer small, independently verifiable changes over refactors.
- State what you actually changed, what you actually ran, what passed, and what remains unverified. Do not present a plan as completed work.
- When you find a contradiction between a doc and the code, say which one you believe and why.

---

## Where the real knowledge lives

- Detection rules and their justification: `server/tourney.js` (`DETECT`, `classifyMatches`)
- Scoring constants: `server/scoring.js` and `server/ranks.js`
- Registry field semantics: `docs/TOURNAMENT-PIPELINE.md`
- Known failure modes: `docs/TRAPS.md`
- Runtime truth: the live database and `GET /api/tourney/config` — not any document, including this one
