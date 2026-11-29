#!/usr/bin/env bash
# Re-fetch the curated meme VIDEO inserts (green-screen staples).
# Same idea as fetch-sources.sh: nothing vendored into git, everything reproducible.
#   bash fetch-memes.sh && node curate-memes.mjs
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .sources/meme-videos && cd .sources/meme-videos

R="repos/TranHuuDat2004/green-screen-collection/contents/memes"
get() { # get <url-encoded filename> <local>
  [ -f "$2" ] && { echo "  skip $2"; return; }
  gh api -H "Accept: application/vnd.github.raw" "$R/$1" > "$2"
  echo "  ok   $2"
}

get "Green%20Screen%20Explosion__720p.mp4"                 explosion-greenscreen.mp4
get "Boom_%20Green%20screen_720p.mp4"                      boom-greenscreen.mp4
get "emotional%20damage_720p.mp4"                          emotional-damage-gs.mp4
get "ishowspeed%20skip%20skip%20skip%20green%20screen%20meme%20templa_720p.mp4" speed-skip-skip.mp4
get "KSI%20YES%20YES%20YES%20GREENSCREEN_720p.mp4"         ksi-yes-yes.mp4
get "penguinz0%20screaming%20green%20screen%20WOO%20YEAH%20BABY_%20Cr_720p.mp4" penguinz0-wooyeah.mp4
get "Japanese%20Guy%20scream%20meme%20Hitoshi%20Matsumoto%20_%20Chrom_720p.mp4" matsumoto-scream.mp4
get "Jesse%20crying%20Green%20Screen_720p.mp4"             jesse-crying.mp4
get "Green%20Screen%20_%20Man%20crying%20_memes%20_greenscreen%20_gre_480p.mp4" man-crying.mp4
get "technical%20difficulties%20screen_720p.mp4"           tech-difficulties.mp4
get "yakuza%20punch%20meme%20green%20screen_720p.mp4"      yakuza-punch.mp4
get "Chika%20Fujiwara%20Cute%20Dance%20_greenscreen__720p.mp4" chika-dance.mp4

echo
echo "done → $(du -sh . | cut -f1) in .sources/meme-videos/"
echo "next: node curate-memes.mjs"
