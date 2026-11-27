# Division of labour

Two parties work on this project. The line between them is **shipping**.

- **Builder** — the other AI agent. Writes product code on its own branch.
- **Maintainer** — the agent the owner talks to directly. Owns everything that reaches a player.

## Builder: what to work on

- New product features on a branch named `arena/<id>-happy-pony-arena`.
- UI, copy, and layout changes that stay inside `client/`.
- Server endpoints for features that do not exist yet, with tests under `scripts/`.
- Reading the docs in this directory before touching the pipeline.

## Builder: what to leave alone

| Area | Why |
|---|---|
| `desktop-client/` and the installer | The maintainer builds and ships the `.exe`. You cannot see the production machine's `server/downloads/`, so any assumption you make about it is likely wrong. |
| `server/downloads/` | 119 MB binaries, gitignored. Publishing is not your job. See `docs/DISTRIBUTION.md`. |
| Version numbers in `package.json` | Bumped by the maintainer at release time, together with the installer. |
| `server/scoring.js` | The math is settled and documented. If you believe it is wrong, write a case in `docs/` — do not change the weights. |
| `server/tourney.js` detector rules | Settlement correctness depends on them; a wrong change silently loses matches. |
| Schema migrations against real data | Never run one against production. Backup first, always. |
| `client/src/i18n.tsx` key renames | Keys are referenced across pages; renaming one renders the raw key. Add keys, do not rename them. |

## Builder: how to finish

1. Build must pass: `npm run build` (it runs `tsc --noEmit` first).
2. Push the branch. Do not merge into `main`.
3. In the hand-off message, state: what you changed, what you ran, what you did **not** run, and which docs you read.

Do not report a feature as done because it compiles. Compiling is not testing.

## Maintainer: what is taken off the Builder's plate

- Merging, conflict resolution, and deciding what actually goes live.
- `npm run dist`, installer naming, `extraResources` for `read-registry.ps1`, verifying the reader on a real machine.
- Bumping `desktop-client` version and the `/api/client/release` manifest target.
- Deploying, restarting, and rolling back.
- Telling the owner, in plain language, where to get the current build and how to test it.

## The one path that must always work

A player must always be able to reach the newest playable build:

1. Open the site, `Client` page.
2. The button reads `/api/client/release`, which scans `server/downloads/` and returns the newest installer.
3. Download, install, open. The shell loads the live site, so the client shows whatever is deployed.

The shell must contain `resources/read-registry.ps1`. If it does not, the client shows "The local reader is missing" and cannot score matches. Verify that file exists after every build — `docs/DISTRIBUTION.md` has the exact check.

That path is the maintainer's guarantee. The Builder never has to think about it.
