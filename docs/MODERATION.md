# Moderation

Two different problems get called "moderation" here, and they have nothing in common:

| | what it is | where it runs |
|---|---|---|
| **Content** | strangers writing text that other people read | `server/moderation.js`, on every post |
| **Results** | self-reported match data that produces a score | `server/tourney.js` (on ingest) + `server/anomaly.js` (on read) |

Neither one decides anything. Both produce **leads** that a person reads. This document says
exactly what triggers a lead, because a filter whose rules are secret is a filter nobody trusts.

---

## 1. Content filter

Every new thread and reply goes through `screenContent()` before it reaches the database. Three
outcomes: publish, hold, or (very rarely) nothing — there is no "delete" path at all.

**Held** means the text is stored in `content_holds` and *not* published. The author gets
`202` with a message saying it is waiting for a person. Nothing is thrown away: an admin either
publishes it verbatim (`Approve`) or drops it (`Discard`).

| rule | fires when | why this threshold |
|---|---|---|
| `solicitation` | text contains 代打 / 代练 / 刷分 / 卖号 / 外挂 / 加微信 / qq群 / `discord.gg/` / `t.me/` / telegram / aimbot / `sell account` … | account selling, boosting and cheat distribution have no innocent reading. The cost of a false positive is one admin click |
| `link-from-new-account` | any link, account younger than 48h | the classic first-post spam shape. Two days is short enough that a real newcomer just waits |
| `too-many-links` | 3+ links regardless of account age | three links in one forum post is a signature, not a habit |
| `link-only` | has a link and fewer than 20 characters of actual text | "buy here →" |
| `duplicate-body` | same normalized text (>40 chars) by the same author in the last 24h, or the same text already sitting in the hold queue | copy-paste posting across threads. The 40-character floor exists so "agreed" and "+1" never collide |
| `flood` | more than 8 threads+replies in 10 minutes | the per-action quotas are 3 and 30; exceeding both at once is not typing speed |

Admins bypass the filter — they already have the power to remove anything, so holding their own
posts only slows down a real answer.

**What it cannot do:** read intent. A player posting a Discord invite to find a squad on their
first day gets held, and that is the correct outcome for a filter that only reads text. The
queue shows the account age next to every row precisely so the human does not have to guess.

## 2. Result anomalies

Scores come from the player's own registry via the client, so the server has no second copy of
the truth. What it *does* have is consistency across many reports. `scanAnomalies()` recomputes
five patterns over a window (default 30 days) every time the admin page opens. It writes nothing.

| pattern | fires when | reasoning |
|---|---|---|
| `burst-window` | 10+ matches inside 3h | a long evening looks like this too — it is a timestamp question, not a guilt question |
| `score-spike` | one match at 4× the player's own median, needs ≥10 prior matches and median ≥150 | a good game is 1.5×, not 4× |
| `elo-climb` | +300 elo inside 24h over ≥6 matches | placement jumps are large but happen in fewer matches |
| `twin-results` | 3 identical (won, kills, score) rows within 2h | two is luck, three in a row is copy-paste |
| `fresh-account-top` | account under 7 days old, ≥8 matches, ladder position ≤5 | a real prodigy fits this description, so it is a prompt to look, never an action |

Everything scales with the player's own history, not an absolute number, so a strong player is
not punished for being strong.

## 3. Reading it without the browser

`npm run review:digest` prints one page: held content, open reports, behaviour flags, anomalies.
It is read-only and safe to run against a copy of the production database.

```bash
DB_PATH=/var/lib/hpa/pg3d.db node scripts/review-digest.js            # terminal
node scripts/review-digest.js --db /tmp/copy.db --days 7 --out d.txt   # file
node scripts/review-digest.js --json                                   # machine-readable
```

For daily use, one cron line is enough:

```cron
7 9 * * * cd /srv/hpa && DB_PATH=/var/lib/hpa/pg3d.db node scripts/review-digest.js --out /var/lib/hpa/digest.txt
```

`--out` writes the same text the terminal shows. Mailing it needs a mail transfer agent on the
host; if there isn't one, the file is still there to read over SSH.

## 4. What no amount of these rules fixes

- **Fabricated-but-plausible results.** A person who reads the format and invents fifteen
  believable matches will pass every rule here. The honest public claim stays "results are
  self-reported, reviewed by a person, rules published" — see `docs/AUDIT-2026-11.md` §2.5.
- **Coordinated deception by several accounts.** Two people trading wins look like two people
  playing.
- **Context.** Whether a post is cruel, unfunny or off-topic is a judgement the queue hands to a
  human on purpose.

When a decision actually matters, the tool is the account status (`suspended`) and the audit
log. Both are manual, by design.
