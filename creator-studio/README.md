# Creator Studio

Author-side tooling for the Pixel Gun 3D channel. **Not part of the Happy Pony Arena
platform** — it does not touch `client/` or `server/`, has zero npm dependencies, and
runs on its own port.

## Run it

```bash
bash fetch-sources.sh     # pull the real meme samples from public GitHub repos → .sources/
node curate.mjs           # pick + copy them into public/sfx/real/, write public/manifest.json
node generate-sfx.mjs     # synthesize the 50-clip utility layer → public/sfx/synth/
node serve.mjs            # http://0.0.0.0:27400  (PORT=27500 to move it)
```

`fetch-sources.sh` needs `gh` (or swap in curl against `codeload.github.com`). It is
idempotent — existing files are skipped. After it runs, `curate.mjs` reports every clip
it resolved and refuses to write anything suspiciously small or non-audio.

Open `/` to audition clips, `/download/all.zip` for the whole pack (audio + `README.txt`
with the mixing levels + `ATTRIBUTION.txt` with the licence of every real sample).

## The two layers — and why they are separate

A meme cue only works if the audience has **heard it before**. A sound you synthesized
this afternoon is not a meme, it is a noise. So:

- **`public/sfx/real/` — 80 real meme samples**, curated from public GitHub repos.
  Vine boom, six-seven, emotional damage, FAHHH, roblox oof, villager hmm, metal pipe,
  sad trombone, airhorn, undertaker bell, among-us reveal, womp womp, the whole Italian
  brainrot family. This is the meme layer. Use this.
- **`public/sfx/synth/` — 50 synthesized utility cues**, built by `generate-sfx.mjs`
  from oscillators and noise. Whoosh, ding, pop, heartbeat, timer beep, ui tick,
  record scratch, hitmarker. These are *punctuation*, and punctuation has no provenance
  problem — so they are generated locally and are safe to monetize without asking anyone.

The bench shows the difference on every card: **blue `REAL` badge = provenance printed
in the card footer** (source repo, licence, mix level, original path); grey `SYNTH` =
generated here.

## What is in here

| File | What it is |
|---|---|
| `EDITING.md` | Segment-by-segment editing manual for a 12–15 minute commentary video: how to cut the first 12 seconds, how to cut each segment, what to insert where, which cue lands on which frame, where the English dub goes, §12 the licence red lines |
| `GUIDE.md` | Channel strategy, podcast-style editing, advanced English commentary, meme doctrine, OBS recording manual, cold-start plan for the first 10 videos |
| `RESEARCH.md` | Pixel Gun 3D community style, top-creator landscape, 2025–2026 editing trends, style confirmation |
| `fetch-sources.sh` | Re-downloads every third-party sample from its GitHub repo into `.sources/` |
| `curate.mjs` | The curation table: which file from which repo becomes which clip, at what tier and mix level, plus what is excluded on purpose |
| `generate-sfx.mjs` | Pure-Node synth for the utility layer (no deps, no samples) |
| `serve.mjs` | Static server + on-the-fly ZIP packer (writes `README.txt` and `ATTRIBUTION.txt` into the pack) |
| `public/index.html` | The sound bench: search, tier filter, real/synth filter, per-clip download, provenance, 12:30 placement map |
| `public/sfx/voice/*.mp3` | TTS reaction / mentality / shadowing lines — tracked, not regenerable |

## Nothing third-party goes into git

`.gitignore` excludes `.sources/`, `public/sfx/real/`, `public/sfx/synth/`,
`public/manifest.json` and `public/synth.json`. Everything there is reproducible from
the three commands above, and keeping unlicensed third-party audio out of the repo keeps
the licence question out of git history, where it is expensive to undo. The TTS voice
lines **are** tracked, because they were generated for this project and you study them
offline.

## Tier system

- **A = timeless.** Game-native cues (oof, villager hmm, among-us reveal, jumpscare) and
  punctuation cues (vine boom, airhorn, sad trombone, bass drop, rimshot, buzzer). Your
  main layer; they never date because they are punctuation, not memes. 44 of the 80.
- **B = current meme.** Six-seven, tung tung tung sahur, rizz, FAHHH, hehehe-haw,
  quandale wassup, the brainrot family, the real-person inserts. One or two per video,
  only for self-deprecation and absurd beats. 36 of the 80.

"Dated" is not the same as "old". The red lines are listed on the site under §05, and
`EDITING.md` §6.3 explains the three-second test.

## Excluded on purpose

Music-based memes (bad to the bone, Goku ultra instinct, sad violin, Dexter, John Cena,
the Spider-Man theme) are **not** in the pack, even though the source repos have them.
Content ID fingerprints melodies, not sound effects: a three-second sting is essentially
never matched, a three-second chorus is. Use the YouTube Audio Library for music.
`curate.mjs` keeps the full exclusion list with reasons, and it lands in
`ATTRIBUTION.txt` inside the ZIP.
