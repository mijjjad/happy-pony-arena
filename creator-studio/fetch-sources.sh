#!/usr/bin/env bash
# Re-fetch every third-party sample that curate.mjs picks from.
#
# All sources are public GitHub repositories, so this works from any machine
# with `gh` installed and logged in (or plain curl against codeload.github.com).
# Nothing here is vendored into git — run this, then `node curate.mjs`.
#
#   bash fetch-sources.sh
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .sources && cd .sources

echo "── tarballs ────────────────────────────────────────────────"
# repo:branch  →  extracted into a directory named after the repo
for rb in \
  "THEbluefirestudios/memeboard-fdroid:main" \
  "AVTAVANTTOUT2/meme-sound-effects:master" \
  "Samifaisal54/MemeDeck:main" \
  "AryaanSheth/womp-womp:main" \
  "digitalby/xcode-sad-trombone:main" \
  "Burkino/roblox-return-oof-sound:master" \
  "mearnest-dev/Vine-Boom-Plugin:main" ; do
  r="${rb%%:*}"; b="${rb##*:}"; n="${r//\//_}"
  [ -d "$n" ] && { echo "  skip $r (already present)"; continue; }
  gh api "repos/$r/tarball/$b" > "$n.tgz"
  mkdir -p "$n" && tar -xzf "$n.tgz" -C "$n" --strip-components=1 && rm -f "$n.tgz"
  echo "  ok   $r"
done

echo "── individual files (CC0 Italian brainrot) ─────────────────"
# balaboom123/awesome-italian-brainrot is CC0-1.0 but 150 MB, so pull only the
# characters curate.mjs actually uses, through the raw-content media type.
mkdir -p cc0-brainrot
for c in tung-tung-tung-sahur tralalero-tralala bombardiro-crocodilo brr-brr-patapim \
         cappuccino-assassino chimpanzini-bananini lirili-larila ballerina-cappuccina trippi-troppi ; do
  [ -f "cc0-brainrot/$c.mp3" ] && { echo "  skip $c"; continue; }
  gh api -H "Accept: application/vnd.github.raw" \
    "repos/balaboom123/awesome-italian-brainrot/contents/characters/$c/$c.mp3" \
    > "cc0-brainrot/$c.mp3"
  echo "  ok   $c"
done

echo "── individual files (Minecraft villager set) ───────────────"
mkdir -p mc-villager-dork
for f in greet annoyed happy ouch ; do
  [ -f "mc-villager-dork/mc-$f.mp3" ] && { echo "  skip $f"; continue; }
  gh api -H "Accept: application/vnd.github.raw" \
    "repos/DorkMurderer/MinecraftVillagerSounds/contents/$f.mp3" > "mc-villager-dork/mc-$f.mp3"
  echo "  ok   $f"
done

echo "── individual files (onion-board, GPL-3.0) ─────────────────"
# 190 MB repo; take only the 11 files we use.
mkdir -p onion-board
for f in horn rimshot trombone boom buzzer clap coin drop hoot laser ; do
  [ -f "onion-board/$f.mp3" ] && { echo "  skip $f"; continue; }
  gh api -H "Accept: application/vnd.github.raw" \
    "repos/Onion-Alien/onion-board/contents/site/sounds/$f.mp3" > "onion-board/$f.mp3"
  echo "  ok   $f"
done
[ -f onion-board/crowd.ogg ] || gh api -H "Accept: application/vnd.github.raw" \
  "repos/Onion-Alien/onion-board/contents/assets/backgrounds/crowd.ogg" > onion-board/crowd.ogg

echo
echo "done → $(du -sh . | cut -f1) in .sources/"
echo "next: node curate.mjs"
