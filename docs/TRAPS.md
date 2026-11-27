# Traps

Failure modes already paid for. Read this before "fixing" anything, and add to it when you find a new one.

---

## Registry reading

### 1. The `.ps1` must be saved with a UTF-8 BOM

Windows PowerShell 5.1 reads a script without a BOM as ANSI (GBK on a Chinese locale). Non-ASCII text in comments then eats following line breaks, and the script fails in ways that look like logic errors.

Symptom: a script that works when typed by hand but fails as a file.

Fix: re-save with BOM. Verify with `Get-Content -Encoding Byte -TotalCount 3` → `239 187 191`.

### 2. `Get-ItemProperty` is not a reliable reader here

Large integer and binary values come back wrong or throw under `Get-ItemProperty`. Use the .NET API on the key object:

```powershell
$key = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Software\Pixel Gun Team\Pixel Gun 3D')
$key.GetValue('slot_match_history_key_h...')
```

### 3. The match-history value name is hashed

There is no stable exact value name to hard-code. Enumerate values and match the `slot_match_history_key` prefix. A single hard-coded name will silently break on another install.

### 4. Only the most recent 10 matches exist

The `.h` array is capped at 10. This is not a bug to fix — it is a hard input limit. Any feature that needs older history needs server-side storage, not a deeper read.

---

## Detection

### 5. "Mode id is always 0" — the conclusion that cost a rewrite

An early check looked at the first five rows and found `m=0` everywhere, concluding that mode id was unusable. Those five rows were simply ordinary matches. Tournament rows carry `m=2`.

Rule: never conclude that a field is useless from a sample that contains only one class of row. Dump twenty rows and look for variance first.

### 6. A lost Tournament match does not change the trophy count

Measured: `m=2, r=2`, trophy delta `0`. A trophy-delta-only classifier therefore drops **every loss**. Mode id is the primary signal for exactly this reason.

### 7. A misclassification that still advances the watermark is permanent

If a row is judged "not a Tournament" and the watermark is pushed past it, it will never be reconsidered, and the player's match disappears from the ladder forever. The only recovery is a manual watermark rollback.

The current code stops advancing at a held row. Preserve that invariant.

### 8. `pending-trophy` rows must be promotable, and only once

Held rows keep the row in the table with a flag. Promoting later must delete the held row and write the settled row in one operation, or the same match will appear twice in history and pay twice.

### 9. Tournament trophy keys are not the only keys under that tree

`ArmsRace`, `Brawls2025`, `Debug2026`, `NewYear2025` and others also match a loose pattern. A classifier that matches too broadly invents Tournament results out of unrelated event progress. Anchor on `^GmhTournament`.

---

## Paths that were tried and do not work

| Route | What happened |
|---|---|
| `catalog.json` static lookup for mode names | Zero hits. The file does not describe match modes. |
| Install directory for match history | Files there are frozen at install time. No results. |
| `Player.log` / `Player-prev.log` for scores | Logs exist, but contain no scoreboard. All zeros. |
| `session_outcome.json` | Launcher state only. |
| Screenshot + OCR + both teams confirming | Works in principle, rejected as the product flow: fragile, slow, and demands opponent cooperation. |
| Reading game memory / capturing packets | Crosses the fair-play line. Not negotiable. |

---

## Packaging

### 10. A `.ps1` inside `app.asar` cannot be executed

The file is not on disk in a runnable form. Configure `asarUnpack` for the reader and rewrite the runtime path:

```js
path.replace('app.asar', 'app.asar.unpacked')
```

Then verify the file physically exists under `release\win-unpacked\resources\app.asar.unpacked\` before shipping.

### 11. `electron-builder` trying to download its own Electron dist fails offline

Point it at the local copy: `electronDist: node_modules/electron/dist`.

### 12. Don't run Electron with a relative path from the repo root

`electron.exe` lives in `desktop-client/node_modules/electron/dist/`. The repo root has no Electron. Probes must use the absolute path.

---

## Server

### 13. `SQLITE_CANTOPEN` is a path problem

The production database is `server/data/pg3d.db`. Pointing `DB_PATH` at `test-3v3.db` and forgetting the file exists produces `SQLITE_CANTOPEN`, which reads like a permissions failure. Check the path first.

### 14. Frontend changes do not need a restart; backend ones do

The API serves `client/dist` as static files. `npm run build` alone publishes frontend changes. Server modules are loaded at process start.

### 15. `npm run build` type-checks first

`tsc --noEmit` runs before Vite. A type error aborts the build, so "it built" means types were checked. It still does not mean anything ran.

---

## Frontend / i18n

### 16. A key present in only one dictionary renders as the raw key

`t()` falls back to the key name. In English mode a missing Chinese key is invisible; in Chinese mode the page shows `profile.joined` in the middle of a sentence. Always add keys to **both** dictionaries, then run the probe:

```powershell
& 'desktop-client\node_modules\electron\dist\electron.exe' scripts\probe-page-lang.cjs '/rules' 'zh'
```

### 17. Hard-coded strings survive a translation pass

Patterns like `${n} per match` inside a template literal are easy to miss while reading a file and obvious when the page renders in Chinese. Sweep with:

```
rg "[\u4e00-\u9fff]" client/src        # Chinese left in English-only code
```

and read the rendered page, not the source.

---

## Working with this repo from a shell

### 18. PowerShell here-strings and backticks will eat your JSX

Piping code through `-replace` with template literals (`${...}` inside backticks) breaks unpredictably. Edit source files with a file editor, not with shell string substitution.

### 19. Never test destructive paths against production

Production listens on `27311`. The isolated instance uses `27312` with `server/data/test-3v3.db` and `ALLOW_DEMO_LOGIN=1`. Test scripts default to the test port and refuse `27311` where relevant. Keep it that way.

### 20. Back up before touching schema

```powershell
node scripts/backup-db.js
```

Backups land in `server/data/backups/`. Do not delete existing backups, and do not treat a successful migration as proof that the data is correct.
