# IRON VOW — itch.io store page (draft, ready to paste)

Everything below is the copy for the project page, in the order itch asks for it.
Paste each block into the matching field; nothing here needs rewriting first.

---

## Title

`IRON VOW`

## Short tagline (itch "short description / tagline", max 200 chars)

> A first-person medieval sword duel where one clean bind wins the fight. Read the
> steel, take their blade, keep your vow. Short cinematic prologue, full English voice.

(159 characters.)

## Classification

- **Kind of project:** Game
- **Release status:** In development
- **Pricing:** Free (or "Name your own price" while in development)
- **Platforms:** Windows, macOS, Linux, HTML5
- **Made with:** Three.js, TypeScript

## Tags (itch allows 10)

`first-person` · `sword` · `melee` · `fighting` · `historical` · `medieval` ·
`cinematic` · `short` · `singleplayer` · `story-rich`

Genre: **Action**, **Fighting**

## Description

```markdown
Two men, one courtyard, and a blade you have to learn to trust.

IRON VOW is a first-person sword-fighting game about the moment before the strike.
You do not mash a combo string. You read the other man's shoulder, take his blade
with a parry or a bind, and answer inside the opening he just gave you. A thrust
that lands cleanly is worth more than twenty wild swings — and a wild swing is how
you die.

**The prologue.** Your brother puts a wooden sword in your hand and asks you to
mean it. Six shots, fully voiced in English, with subtitles that follow the
performance. It ends the way a lesson should: with a real blade and no more advice.

**The duel.** Tower shields, plate, and a man who punishes every whiff. Break his
guard, find the seam in his armour, or bleed out trying.

**The practice pell.** A heavy post of oak behind the sanctum, waiting for anyone
who wants to feel the weight of a cut before betting their life on it.

- First-person swordplay with a physical blade you can feel, not an animation
- Guard breaks, binds, and armour seams instead of health bars and combos
- A short, complete prologue with English voice acting and synced subtitles
- English by default, with a Chinese UI option
- Runs in the browser, or as a single downloaded HTML file

Built on Three.js. No install, no launcher, no account.
```

## "More information" section

```markdown
### Controls

| Input | Action |
|---|---|
| `W A S D` | Footwork |
| Mouse | Aim and cut — the blade follows your hand |
| `Shift` / dash | Footwork burst |
| Right mouse | Raise the buckler |
| `1`–`6` | Choose the sword |
| `I` / `K` | Grip change (half-sword / reverse) |
| `Tab` | Cycle target lock |
| `M` | World map (campaign) |
| `Esc` | Pause / skip the cinematic |

### What this build contains

- The full prologue, playable end to end, with voice and subtitles
- A practice pell for pure feel testing
- A duel against the Brother with armour plates, guard breaks and a killing blow
- The courtyard arena with the sanctum, gate wall and blossom tree

The campaign layer (world map, holdings, diplomacy) is in development and is
reachable from the main menu; expect it to change.

### A note on performance

The game targets 60 fps on integrated graphics and degrades gracefully: bloom and
post effects pin down to a cheaper path on weak GPUs, and the standalone build
falls back to a non-post-processing renderer if the device cannot hold 30 fps.
If the browser build stutters, the downloaded HTML file is the same game with
fewer tabs competing for the GPU.
```

## Credits

```
Design, code and art direction: the IRON VOW team
Engine: Three.js
Voice: English cast (prologue: the brother, the narrator)
```

## Screenshots — upload in this order

| Order | File | Caption |
|---|---|---|
| 1 | `cover.png` | Key art |
| 2 | `shot-02-gate.jpg` | The courtyard, seen through the gate |
| 3 | `shot-03-the-lesson.jpg` | *"I thought he was joking."* — the prologue |
| 4 | `shot-00-blossom.jpg` | The brother's lesson |
| 5 | `shot-04-duel.jpg` | The duel: guard, blade and armour |

All screenshots are 1280×720 JPEGs captured from the build in this repository, at
the same settings a player gets after pressing START. The key art is the only
painted image; the rest are in-engine frames.

## Cover image specs

`cover.png` is **864 × 1152** (3:4). itch asks for a 630×500 "cover image" on the
project tile and a 3:2 banner in some layouts — the 3:4 art crops cleanly to both
(keep the swordsman centred), so upload `cover.png` first and let itch do the
crop. If a 16:9 embed card is needed, use `shot-02-gate.jpg`.

## Pre-upload checklist

- [ ] `dist/iron-vow-standalone.html` rebuilt from the current commit
- [ ] Upload as an **HTML** file, "This file will be played in the browser"
- [ ] Viewport in the embed: **1280 × 720**, fullscreen button on
- [ ] Test the uploaded build in a private window, with sound, start to duel
- [ ] Confirm the language switch is reachable on the title screen
- [ ] Mark the project "In development" and say so in the description

## How these screenshots were made (repeat this when the build changes)

The cinematic renders in a 2:1 letterbox inside a taller canvas, so a plain
1280×720 capture would ship with black bars. Capture at **1280×880**, find the
first lit row (101 px at this aspect), then:

```bash
convert raw.png -crop 1280x720+0+101 +repage -quality 90 shot.jpg
```

The gameplay shot (`shot-04-duel.jpg`) has no letterbox — 1280×720 straight from
the frame. Keep every screenshot at 1280×720; itch's grid assumes it.
