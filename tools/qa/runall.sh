#!/usr/bin/env bash
# Capture every listed transition, N at a time, then build 3x3 contact sheets.
#   runall.sh <out-dir> [parallel] [extra capture.mjs options] <transition> ...
# Pages in a shared headless browser get throttled when in the background, so
# capture.mjs gives each transition its own browser.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dir=$1; n=${2:-3}; shift 2
mkdir -p "$dir"
rm -f "$dir"/*.jpg "$dir"/*.json
i=0
for t in "$@"; do
  case $t in -*) opt=1; continue ;; esac
  if [ "${opt:-}" ]; then opts+=("$t"); opt=; continue; fi
  node "$here/capture.mjs" "${QA_BASE:-http://127.0.0.1:8765}" "$dir" --workers 1 ${opts[@]+"${opts[@]}"} "$t" > "$dir/$t.json" 2>&1 &
  i=$((i + 1)); (( i % n == 0 )) && wait
done
wait
python3 "$here/summary.py" "$dir"
for f in "$dir"/*-[0-9][0-9][0-9][0-9].jpg; do
  name=$(basename "$f" | sed -E 's/-[0-9]{4}\.jpg$//')
  [ -f "$dir/sheet-$name.jpg" ] || montage "$dir/$name"-*.jpg -tile 3x3 -geometry 480x270+3+3 -background '#111' "$dir/sheet-$name.jpg"
done
