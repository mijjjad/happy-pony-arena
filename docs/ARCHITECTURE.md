# Architecture

## Two processes, one machine (or one host)

```
Desktop client (Electron)  ──POST /api/tourney/ingest──▶  Express API (Node 22)
        │                                                        │
        │ reads HKCU\Software\Pixel Gun Team\Pixel Gun 3D        │
        │ (own rows only)                                        ▼
        │                                                  SQLite (WAL)
        ▼                                                        │
   renders the remote site  ◀──GET/static────────────────────────┘
```

The API process serves the built React app (`client/dist`) and the downloadable installer (`/downloads`). There is no separate static server and no CDN.

The Electron shell loads the **remote** site. Consequence: frontend and server changes take effect on restart, without re-downloading the installer. Only changes to the shell itself or the registry reader require a new build.

---

## Ports and environment variables

| Thing | Default | Notes |
|---|---|---|
| HTTP port | `27311` | `--dev` flag switches to `4000` |
| Test instance | `27312` | Same code, `server/data/test-3v3.db` |
| `PORT` | — | Overrides the port |
| `DB_PATH` | `server/data/pg3d.db` | Point tests at a separate file |
| `ALLOW_DEMO_LOGIN` | off | Test instance only; lets demo accounts sign in without a password |

The database path is resolved from `DB_PATH`, and the production file is **`server/data/pg3d.db`**. A wrong `DB_PATH` produces `SQLITE_CANTOPEN` at startup — that is a path problem, not a permissions problem.

---

## Server layout

`server/index.js` is the only entry point. Middleware order matters:

1. `express.json({ limit: '10mb' })` — the registry payload can be large
2. `cookieParser()` — auth rides in an httpOnly cookie
3. `/api/health`
4. `/api/auth`, `/api/tourney`, `/api/shop`, `/api/forum`, `/api/matches`, `/api/admin`, and public `/api` routes
5. API 404 fallback (`{"error": "Unknown API route."}`)
6. `/downloads` static (`.exe` gets an attachment header)
7. `client/dist` static + SPA fallback; if `dist` is missing, a plain-text hint is returned

Auth is a JWT in the `hpa_token` httpOnly cookie. Passwords are `bcryptjs` hashes. There is no server-side session store.

**Device binding.** A `dev` account may carry a `device_id`. When it does, `currentUser()` rejects any session whose JWT `did` claim does not match — so a stolen cookie on another machine stops working immediately, not just at the next login. Players and admins are never device-bound. The fingerprint is computed client-side (`client/src/device.ts`).

**Revised 2026-11-28:** the fingerprint deliberately excludes `navigator.userAgent` and Canvas noise. Both describe *which program* is running rather than *which machine*, so including them made the browser and the desktop client look like two different devices on one PC — the owner could bind in a browser and then be locked out of the client he had just installed. Inputs are now language, CPU cores, deviceMemory, screen size × colour depth, timezone offset and timezone name only. The `localStorage` key moved to `hpa_device_id_v2` so stale v1 values are ignored.

Accepted cost: two machines with identical model, locale, timezone and resolution collide. That trades a probabilistic risk (someone else matches you) for the deterministic failure it replaced (you cannot sign in). The real defences are the password, the audit trail and admin review.

See `docs/DEVELOPER.md` for what it does and does not defend against.

### Endpoint map

**Tournament (current product path)**

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/tourney/config` | none | Tiers, scoring table, coins, detection mode |
| GET | `/api/tourney/overview` | none | Homepage aggregates: players, rated players, scored matches, coins, top 3, recent feed |
| GET | `/api/tourney/leaderboard` | none | Paged ladder with search |
| GET | `/api/tourney/player/:username` | optional | Public profile + match list + ELO history; game UID only for the owner |
| GET | `/api/tourney/me` | required | Own profile, linked account, matches, history, behavior summary |
| POST | `/api/tourney/ingest` | required | The "Start scoring" payload |
| GET | `/api/tourney/seasons` | none | Season list: the running season (live board) plus every settled archive |
| GET | `/api/tourney/seasons/:id` | none | One season: frozen table after settlement, live table while running, plus awards |
| GET | `/api/tourney/hall-of-fame` | none | Champions, all-time records, career peaks |

**Auth**

`POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `PATCH /api/auth/me`, `POST /api/auth/change-password` (requires the current password, minimum 8 characters, and re-issues the session cookie).

**Legacy (old 3v3 mode, not the current product path)**

`/api/overview`, `/api/leaderboard`, `/api/players*`, `/api/seasons*`, `/api/matches*`, `/api/tiers` — these read `matches`, `ratings`, `seasons`, `achievements`, which contain data from the retired mode. `POST /api/matches` and `/api/matches/:id/confirm` still exist and still work.

**Forum（stage 7）**

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/forum/meta` | optional | Categories, per-category counts, limits, the viewer's own quota |
| GET | `/api/forum/threads` | optional | Paged list, `category` / `q` filters, block-aware |
| GET | `/api/forum/threads/:id` | optional | Thread + replies; 404 for hidden/deleted content unless you can see it |
| POST | `/api/forum/threads` | required | New thread (category rules + quota + new-account gate) |
| PATCH | `/api/forum/threads/:id` | required | Edit (author or admin) |
| DELETE | `/api/forum/threads/:id` | required | Soft delete (author or admin) |
| POST | `/api/forum/threads/:id/replies` | required | Reply (quota, lock check) |
| PATCH / DELETE | `/api/forum/posts/:id` | required | Edit / soft delete a reply |
| POST | `/api/forum/threads/:id/pin`, `/lock` | admin | Moderation |
| POST | `/api/forum/reports` | required | Report a thread or reply (deduplicated per reporter/target) |
| GET | `/api/forum/reports` | admin | Review queue with content excerpt |
| POST | `/api/forum/reports/:id/resolve` | admin | `none` / `hide` / `delete`, closes sibling reports |
| GET/POST/DELETE | `/api/forum/blocks[/:userId]` | required | Private one-way block list |
| GET | `/api/forum/moderation` | admin | Open count, removed threads, most-blocked players |

Rules live in `server/forum.js`, not in the routes: visibility (`visibleTo`), permissions (`canEdit` / `canModerate`), quotas, and report resolution. Routing is parameter parsing and status codes only. `hidden_at` and `deleted_at` are separate columns on purpose — see `docs/ROADMAP.md` stage 7.

**Developer（stage 7.5）**

`/api/dev/*` — all behind `requireDev`. Accounts, roles, suspension, password reset, coin grants, device release. Note that `admin` gets **403** here: the two roles are deliberately separate, and `dev` is a superset of `admin`, not a sibling. See `docs/DEVELOPER.md`.

**Admin**

`/api/admin/*`: overview, held content (`/holds`, approve/discard), anomaly scan (`/anomalies`), users, user patch (role/ban), one-time password reset (`POST /users/:id/reset-password`, returns a temporary password once — there is no email service), match review, season close/start, fixture simulation, audit log.

> Treat the legacy block as frozen. Do not build new features on it, and do not assume its tables describe the current ladder. If you must touch it, say so explicitly in your change description.

---

## Modules

| File | Responsibility |
|---|---|
| `server/tourney.js` | Ingest, detection, rating, ladder, match feed |
| `server/scoring.js` | ELO math. **Do not change values without the owner** |
| `server/badges.js` | 7 milestones, thresholds, progress |
| `server/career.js` | Monthly snapshots and the career timeline |
| `server/card.js` | Share card SVG (stage 6) |
| `server/dev-accounts.js` | Account management for the `dev` role. Three self-protection rules live here |
| `server/worn.js` | `wornForUsers(ids)` — cosmetics for a batch of users, used by the ladder, the match feed and the forum |
| `server/forum.js` | Forum rules: visibility, permissions, quotas, reports, blocks |
| `server/moderation.js` | Content filter for forum posts; held posts wait in `content_holds` |
| `server/anomaly.js` | Read-only statistical scan over match results. See `docs/MODERATION.md` |
| `server/schema-*.js` | Idempotent DDL, applied by `db.js` on every start |

---

## Data model (current path)

| Table | Role |
|---|---|
| `users` | Platform accounts (username, email, bcrypt hash, country, bio, role, status, `is_demo`) |
| `user_game_accounts` | One row per linked game account: `user_id`, `game_uid`, `player_name`, `linked_at` |
| `tourney_matches` | Settled and held match rows: `played_ts`, `won`, `kills`, `score`, `mode_id`, `detect_method`, `elo_before/after/delta`, `coins_awarded`, `is_placement`, `flag` |
| `tourney_ratings` | One row per player: `elo`, `peak_elo`, `matches`, `wins`, `total_kills`, `streak`, `best_streak`, `placement_count`, `placement_done` |
| `tourney_elo_history` | Rating curve points |
| `tourney_sync_state` | Per-player `last_seen_ts` (the watermark) and last note |
| `coin_ledger` | Append-only coin entries: `amount`, `balance_after`, `reason`, `ref_type`, `ref_id` |
| `behavior_flags` | Accumulated low-output signals, `reviewed` flag |
| `client_tokens` | Reserved for client authentication; currently unused |
| `cosmetic_items` / `cosmetic_owned` / `cosmetic_worn` | Pony Shop cosmetics. Display only; nothing here touches ELO |
| `career_snapshots` | Monthly career ledger (stage 1) |
| `forum_threads` / `forum_posts` | Threads and replies. Soft delete + separate moderator hide |
| `forum_reports` | Report queue. Unique per `(reporter, target)` |
| `forum_blocks` | One-way private blocks, `(user_id, blocked_id)` |
| `users.device_id` | Set on a `dev` account's first sign-in. Null means "any device" |
| `audit_log` | Server-side action log |

The `tourney_*` tables are created by `server/schema-tourney.js`, which `server/db.js` runs on every start. It is idempotent and additive — an existing database is never altered or dropped. `scripts/migrate-to-tourney.js` applies the same DDL and additionally reports what it created, so the two must be kept in sync.

`game_uid` is a uniqueness constraint: one game account can only be linked to one platform profile. A second claim returns `409 UID_TAKEN`.

---

## Frontend layout

- `client/src/App.tsx` — routes. `/arena`, `/ladder`, `/players/:username`, `/rules`, `/client`, `/login`, `/register`, plus legacy `/seasons`, `/matches`, `/admin`. `/submit` redirects to `/arena`.
- `client/src/i18n.tsx` — language provider. English is the default; Chinese is stored in `localStorage` under `hpa_lang`; `Ctrl+Shift+L` toggles it. All user-visible copy goes through `t(key, vars)`.
- `client/src/pages/Arena.tsx` — the "Start scoring" surface and result rendering.
- `client/src/components/Layout.tsx` — navigation, the header rating chip (reads `/api/tourney/me`, shows `Unranked` until placement completes), footer.

Adding a string: put the key in **both** dictionaries in `i18n.tsx` (English and Chinese), then call `t()`. A key that exists only in one dictionary silently falls back to the key name at runtime, which is easy to miss in review.

Legacy pages (`Seasons`, `SeasonDetail`, `Matches`, `MatchDetail`, `SubmitMatch`, `Admin`) are not localized and are no longer linked from navigation. They are kept for the admin/audit path only.

---

## Desktop client

- `desktop-client/main.cjs` — Electron main; loads the remote site from `desktop-client/default-server.txt`
- `desktop-client/read-registry.ps1` — the registry reader. Must ship **outside** `app.asar` (`asarUnpack`) because it is executed as a script file; the path is rewritten from `app.asar` to `app.asar.unpacked` at runtime
- `desktop-client/release/` — build output, gitignored; the installer is copied to `server/downloads/` for distribution

The reader is deliberately narrow: it looks up keys by prefix, parses the binary match-history blob as UTF-8 JSON, extracts the player's own row from each match, and returns a compact payload. See `docs/TOURNAMENT-PIPELINE.md` for the payload contract.

---

## Trust boundaries

- The client is **not** trusted. It can send anything. Detection and settlement happen server-side.
- Detection is server-side precisely so it can be tightened without shipping a new installer.
- The client drops other players' rows before sending. The server never receives another player's name or UID.
- Public profile endpoints must never expose `game_uid` of anyone but the requesting owner.

## Visual system (2026-11 UI pass)

The site runs three stylesheets, loaded in this order:

1. `client/src/styles/app.css` — the original layout engine (~5.7k lines). It owns
   grid, spacing and most component structure. Do not rewrite it in place.
2. `client/src/styles/brand.css` — the brand layer. It now carries the locked
   palette and every visual override on top of app.css.
3. `client/src/styles/arena.css` — the arena (tournament) page only.

### Palette

Locked to four colours plus derived neutrals; `brand.css: :root` is the only
place they are defined.

| token | value | role |
| --- | --- | --- |
| `--space` | `#11121b` | page background |
| `--space-2` / `--space-3` | `#171a26` / `#1f2333` | panels, raised surfaces |
| `--violet` / `--violet-bright` | `#713bce` / `#8f5cf0` | primary action, "mine/active" |
| `--gold` / `--gold-deep` | `#f4c94d` / `#c79a1e` | reward, rating, champion |
| `--soft` | `#f5f2ea` | body text |

Legacy names (`--ink`, `--paper`, `--paper-bg`, `--cream`, `--signal`, `--amber`)
are aliased to these, so app.css rules drift into the new palette automatically.
Two aliases are traps and are documented here on purpose:

* `--ink` is **light text** (`#f5f2ea`) now, not near-black. Any rule that paints
  a light background must not use `--ink` for text.
* `--cream` is the **page background**, so `color: var(--cream)` makes text vanish.

### Effects

`client/src/fx.ts` mounts, once, from `main.tsx`:

* a pixel-pony cursor (desktop only; gated on `(pointer: coarse)` being false and
  a viewport of at least 900px — it does **not** require `(pointer: fine)` because
  that query is false on headless browsers and some Linux/remote setups),
* a gold click ripple.

Scroll reveals live in `components/UI.tsx` (`<Reveal>`), not in fx.ts. The reveal
transition is pinned with `!important` in brand.css because `.record-card`'s own
transition rule comes later in the file at equal specificity and would otherwise
win, leaving cards stuck at `opacity: 0`.

All motion is disabled under `prefers-reduced-motion`, and `?nofx=1` disables the
effect layer for a single page load.

### Self-testing the UI without a browser

Playwright's Chromium download is blocked in the dev sandbox, but a headless
Chromium can be unpacked from the npm package `@sparticuz/chromium`
(`bin/chromium.br`, brotli) plus the `al2023.tar.br` libs (libnss3/libnspr4) and
`swiftshader.tar.br`. Screenshot and DOM assertions then run over CDP on port
9333. Notes:

* the container has **no system fonts** (`fc-list` is empty), so any glyph outside
  the two latin subsets renders as a tofu box there and only there;
* `Page.captureScreenshot` with a viewport taller than the window can hang; take
  viewport-sized screenshots while scrolling and stitch with ImageMagick instead.
