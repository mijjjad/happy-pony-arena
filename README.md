# Happy Pony Arena

A fan-run competitive layer for **Pixel Gun 3D's official Tournaments**.

Players keep queuing through official matchmaking and keep earning official trophies. In parallel, this platform runs a **second, independent rating** that measures how well they actually played. The two reward lines never convert into each other.

> Independent community project. Not affiliated with, endorsed by, or sponsored by the game publisher or rights holders.

---

## What this is

- A **rating + ranking layer** on top of official Tournament results
- A **desktop client** (Windows / Electron) that reads the player's own recent results from the local Windows registry and reports them to the server
- Server-side **detection** that decides which rows are real official Tournament matches
- Seven tiers, a global ladder, per-match history, and a non-purchasable participation currency ("Pony coins")

## What this is not

- **Not a matchmaking service.** There is no queue, no lobby, no room allocation. All matchmaking stays inside the game.
- **Not a game modification.** No memory reading, no DLL injection, no file patching, no packet capture, no writing to the registry.
- **Not a trophy bridge.** Official trophies and platform ELO are separate numbers on purpose; neither converts into the other.
- **Not a screenshot-verification tool.** That was the original design and it was dropped. Results now come from the registry the game writes itself.

---

## How it works

1. The player queues an official Tournament inside Pixel Gun 3D, as usual.
2. Back on the desktop client, they press **Start scoring**.
3. The client reads `HKCU\Software\Pixel Gun Team\Pixel Gun 3D`, extracts only the player's own rows, and posts them.
4. The server classifies each row (`mode-id` / `trophy-delta` / `not-tournament` / `pending-trophy`), settles the ELO delta and the coins, and stores an audit trail.

The player does **not** have to press it after every match. Several matches can be settled in a single sync.

### Two reward lines, one match

| | Official side | This platform |
|---|---|---|
| What it gives | Trophies, league placement, event rewards | ELO, tier, ladder rank, Pony coins |
| Who computes it | The game | This server |
| Conversion | — | Never converts to or from the official side |

---

## Stack

- **Client**: React 19 + Vite 7 + TypeScript + React Router 7
- **Server**: Node 22 + Express 4
- **Database**: SQLite via `better-sqlite3` (WAL)
- **Auth**: JWT in an httpOnly cookie (`hpa_token`) + `bcryptjs`
- **Desktop shell**: Electron 45 (loads the remote site, so server-side changes do not require a re-download)
- **UI language**: English by default, Chinese switchable at runtime (`Ctrl+Shift+L` or the `EN / 中文` button in the header)

---

## Repository layout

```
client/                 React app (Vite). Builds to client/dist, served by the API process.
server/
  index.js              Express entry: API routes, static client, /downloads
  scoring.js            Placement + per-match delta math (all tuning lives here)
  ranks.js              The seven tiers and their ELO bands
  tourney.js            Official-Tournament pipeline: classify, settle, state, coins
  elo.js                Legacy team-ELO path (old mode, kept but unused by the tournament flow)
  routes/
    tourney.js          /api/tourney/* endpoints
    auth.js             register / login / me / change-password
    public.js           legacy public endpoints (old match archive)
    matches.js          legacy match submission endpoints
    admin.js            admin console endpoints
  data/                 Runtime only. NOT in git: SQLite files, .jwt-secret, backups
desktop-client/         Electron wrapper + read-registry.ps1 (the registry reader)
scripts/                Test harnesses, probes, migrations, DB backup
docs/                   Engineering notes for humans and AI collaborators
```

Runtime directories that must never be committed: `server/data/`, `server/downloads/*.exe`, `desktop-client/release/`, `node_modules/`, `client/dist/`.

---

## Quick start (Windows, local machine)

```powershell
npm install
npm run build                 # builds client/dist and type-checks
npm start                     # serves API + built client on http://127.0.0.1:27311
```

Useful overrides:

```powershell
$env:PORT     = 27312         # alternate port (used by the isolated test instance)
$env:DB_PATH  = 'server\data\test-3v3.db'
$env:ALLOW_DEMO_LOGIN = '1'   # test instance only — never on production
```

Notes:

- `npm run seed` **resets the database**. It creates demo accounts with the password `admin1234`. Never run it against production, and never sign in with that account anywhere real.
- Changing **frontend** code only needs `npm run build`; the API serves `client/dist` directly and does not need a restart.
- Changing **server** code requires restarting the process.
- `npm run build` runs `tsc --noEmit` first, so type errors block the build.

---

## Scoring, in one paragraph

Placement is judged on **performance, not win count**: a weighted index of kills, personal score and result, averaged over the placement matches, mapped onto a rating band. After placement, every match moves rating through a per-tier curve where the result flag is an anchor, not the decision — a zero-kill win at a high tier **loses** points, and a high-frag loss loses noticeably less. Full formulas, the tier table and the worked examples live in [`docs/SCORING.md`](docs/SCORING.md); the authoritative numbers are always `server/scoring.js` and `GET /api/tourney/config`.

---

## Documentation

| File | Read it when you need |
|---|---|
| [`AGENTS.md`](AGENTS.md) | You are an AI or a new contributor and need the reading order plus hard constraints |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | Process layout, data flow, endpoints, environment variables |
| [`docs/TOURNAMENT-PIPELINE.md`](docs/TOURNAMENT-PIPELINE.md) | The registry payload, field semantics, detection rules, watermark logic |
| [`docs/SCORING.md`](docs/SCORING.md) | Placement index, per-tier deltas, coins, behavior flags |
| [`docs/TRAPS.md`](docs/TRAPS.md) | Failure modes already paid for — read before "fixing" anything |
| [`docs/DISTRIBUTION.md`](docs/DISTRIBUTION.md) | Installers, the download button, version alignment, when a rebuild is required |
| [`docs/ART.md`](docs/ART.md) | Where pixel art lives, the palette, how images fail gracefully, how to add one |

---

## Boundaries

These are product decisions, not temporary limitations. Do not "improve" past them without an explicit decision from the project owner:

- No separate matchmaking pool
- No reading of game memory, no injection, no client modification
- No storing or displaying other players' in-game names or IDs
- No player-uploaded images (profile backgrounds are platform-made presets only)
- No LLM acting as a referee over results

See [`docs/TRAPS.md`](docs/TRAPS.md) and the boundaries section of [`AGENTS.md`](AGENTS.md) before proposing changes in these areas.
---

## Sub-projects

- `sword-arena/` — **Three Kingdoms: Iron Vow (三国 · 铁血誓)**, a first-person melee arena built on Three.js: physics-based parrying, formation tactics, 62 melee weapons, and 6 Three Kingdoms battlefields.
- `swordsmith/` — a standalone GLB weapon library: 53 melee weapons with models and effects, usable in any project.

## License

[MIT](LICENSE) © 2026 mijjjad
