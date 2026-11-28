# Distribution and release

Read this before touching a download button, a version number, or `server/downloads/`.

## The state of `server/downloads/` on the production machine

As of 2026-11-27, the production machine holds:

| File | Size | Note |
|---|---|---|
| `Happy-Pony-Arena-Setup-0.2.1.exe` | 119.4 MB | **the file the live download button points at** |
| `Happy-Pony-Arena-Setup-0.2.0.exe` | 119.4 MB | previous build |
| `Happy-Pony-Arena-Setup-0.2.0.exe.blockmap` | 0.1 MB | electron-builder artifact |
| `Happy-Pony-Arena-Setup-0.1.0.exe` | 119.3 MB | first Happy-Pony build |
| `PG3D-Competitive-Client-Setup-0.1.0.exe` | 119.0 MB | installer from before the rename; safe to delete |

> **This directory looks empty in a fresh clone, and that is correct.**
> `.gitignore` excludes `server/downloads/*.exe`. Installers are 119 MB binaries and do not belong in git history. A clone therefore contains only `server/downloads/README.md` — no `.exe`.
>
> Consequence: **never conclude "there is no installer" from a clone.** Check the production machine's directory, or ask the owner. This exact question has already been asked once and it wasted a round trip.

## Where the download button gets its file

`client/src/pages/ClientPage.tsx` holds two constants:

```ts
const CLIENT_FILE = '/downloads/Happy-Pony-Arena-Setup-0.2.1.exe';
const CLIENT_VERSION = '0.2.1';
```

The server mounts `server/downloads` at `/downloads` and adds an attachment header for `.exe`. Nothing else decides the download; there is no database row, no manifest table.

**Three values must agree, or the button 404s:**

1. `desktop-client/package.json` → `version`
2. `CLIENT_VERSION` in `ClientPage.tsx`
3. the actual filename in `server/downloads/`

The artifact name pattern is fixed by `artifactName: "Happy-Pony-Arena-Setup-${version}.${ext}"` in `desktop-client/package.json`, so the filename follows the version automatically.

## The shell is thin — most changes need no reinstall

The Electron app loads the **remote** site (address in `desktop-client/default-server.txt`). It contains no bundled frontend.

| You changed | What a player has to do |
|---|---|
| `client/` only | Nothing. `npm run build`, then reload the page. |
| `server/` only | Nothing. Restart the process. |
| `desktop-client/` (any file) | **Download the installer again.** |

So "the site is updated" and "there is a new installer" are different events. Only the third row produces a new `.exe`.

Files that force a rebuild when touched:

`main.cjs`, `preload.cjs`, `read-registry.ps1`, `settings.html`, `error.html`, `default-server.txt`, `package.json`, `build/icon.png`.

## Rebuild procedure

Two ways to produce the installer. Both end with the same file in `server/downloads/`.

**A. GitHub Actions (no Windows machine needed)**

Actions → *Windows installer* → **Run workflow**, paste the server address. The run produces
`Happy-Pony-Arena-Setup-<version>.exe` plus its `.sha256` as downloadable artifacts. Pushing a tag
that matches `desktop-client/package.json` (`v0.4.1`) also attaches both to a GitHub Release — that
release asset is what `RELEASE_URL` can point at, so the site never proxies 120 MB itself.

**B. One command on Windows**

```powershell
node scripts/package-client.mjs --url https://your-host
```

It writes the address into `default-server.txt`, installs `desktop-client` dependencies if missing,
runs electron-builder, hashes the artifact, and copies it into `server/downloads/` with a `.sha256`
sidecar. It refuses `trycloudflare.com` addresses unless you pass `--allow-tunnel`: two builds in a
row shipped a tunnel URL that was already dead, and the app opened to a connection error.

The manual path still works and is what the rest of this section describes:

```powershell
cd desktop-client
npm run dist          # → release\Happy-Pony-Arena-Setup-<version>.exe
```

Then verify — do not skip these two checks:

1. `release\win-unpacked\resources\app.asar.unpacked\read-registry.ps1` exists. If the reader is still inside `app.asar`, it cannot be executed and the client cannot read the registry.
2. Launch `release\win-unpacked\Happy Pony Arena.exe`, confirm it opens the site, and confirm the registry read returns `ok=true`.

Then publish:

1. Bump `desktop-client/package.json` `version` (0.4.1 → 0.5.0 for a real shell change).
2. Rebuild so the artifact name matches.
3. Copy the new `.exe` into `server/downloads/` — `scripts/package-client.mjs` does this step.
4. Nothing else. `/api/client/release` scans that directory on every request and picks the highest
   version, so the download button appears by itself; no client rebuild, no restart.
5. `curl -s https://your-host/api/client/release` to confirm `ready: true` and the expected version.

Do **not** leave an old installer as the button target after a shell change: returning players would keep the broken shell forever, because the shell never self-updates.

## What the shell does on its own

The client is a window plus a registry reader; it does not bundle the site. Two behaviours matter
when shipping a new shell:

- **Update prompt.** Six seconds after boot it asks `/api/client/release`, and if the published
  version is newer than `app.getVersion()` it offers to download it (Help → *Check for updates…*
  does the same on demand). *Skip this version* is remembered per version in
  `%APPDATA%\Happy Pony Arena\client-settings.json`. The shell never updates itself — the prompt
  exists so nobody stays on a dead build, not to replace repackaging.
- **First run.** If the packaged default does not answer and no settings file exists yet, the
  connection settings window opens by itself instead of leaving a newcomer on an error page.

`desktop-client/lib/util.cjs` holds the address and version logic; `node scripts/test-client.mjs`
covers it and fails if a file `main.cjs` requires is missing from `build.files` — the failure mode
that produces an installer which starts and immediately dies.

## Fresh clone, first boot

A clone has no `server/data/`. On first start the server creates the tournament schema; it does **not** create content. Expect an empty ladder, no accounts, and a landing page full of zeros. That is correct behaviour, not a bug — do not "fix" it by inventing seed data into the production path.

`npm run seed` resets the database. There is no demo password any more: the founding admin gets a
**random password printed once in the console** (or whatever you pass as `HPA_ADMIN_PASSWORD`).
Never run `--reset` on production.

## Going public — the checklist

Run through this once, in order, on the machine that will be reachable from the internet.

1. **Environment**
   - `DB_PATH=/var/lib/hpa/pg3d.db` — outside the repo, on a volume that survives redeploys.
   - `JWT_SECRET=<64 hex chars>` — otherwise a secret file is generated next to the DB; fine, but an
     explicit value survives a host rebuild.
   - `PORT=27311`, `HOST=127.0.0.1` if a proxy on the same box terminates TLS, and `TRUST_PROXY` set to
     the number of proxies in front of the app. Nothing else is required.
2. **Locked-out players** — there is no email service, so nobody can self-serve a reset. An admin
   opens Admin → Players → **Reset password**, which returns a one-time temporary password to hand
   over privately; the player changes it after signing in. The old password stops working immediately.
3. **Admin password** — if the DB was created before 2026-11-28 it may still have `admin1234`.
   The server prints a `WARNING` at boot when it finds one. Sign in and change it
   (`POST /api/auth/change-password`), then restart and confirm the warning is gone.
4. **TLS + proxy** — terminate TLS in front (Caddy/Cloudflare tunnel). `app.set('trust proxy', 1)`
   is the default, so rate limits and cookies see the real client IP. If you put **two** proxies in
   front, set `TRUST_PROXY=2`; if there is **no** proxy, set `TRUST_PROXY=false` or clients can send
   their own `X-Forwarded-For` and walk around the login limiter. Bind to loopback behind the proxy
   with `HOST=127.0.0.1`.
5. **Backups** — `node scripts/backup-db.js` before every release (it reads `DB_PATH` and writes next to
   the database, under `backups/`); copy that file off the machine.
6. **Run it as a service** — `deploy/` has a systemd unit, a Caddyfile and an env example, plus a
   step-by-step `deploy/README.md`. Read that instead of improvising; it also covers updates and backups.

7. **Checks after boot**
   ```
   curl -s localhost:27311/api/health
   node scripts/test-security.mjs
   node scripts/test-moderation.mjs
   npm run test:assets && npm run test:seasons
   node scripts/review-digest.js --db "$DB_PATH"   # should print a page of "none"
   ```
8. **Say it honestly** — the public line is "self-reported results, reviewed by a human, rules published".
   Do not claim results cannot be faked; see `docs/AUDIT-2026-11.md` §2.5.

## What a release is not

- A release is not a database migration. Schema changes need `node scripts/backup-db.js` first.
- A release is not a git tag. There is no tag discipline yet; the version lives in `desktop-client/package.json` and `ClientPage.tsx`.
- A new installer is not proof that anything works. Run `scripts/test-tourney.mjs` and `scripts/test-tourney-api.mjs`, then verify the shell by hand as described above.
