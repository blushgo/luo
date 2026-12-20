#!/bin/sh
# Rebuild the textured GLB. Only the generated .pipe needs to enter Bob's work area.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p out/bob public/models
python3 scripts/industrial/loom.py
output="$PWD/out/bob"
work="$output"
if [ -n "${BOB_WORKDIR:-}" ]; then
  work=$(mktemp -d "$BOB_WORKDIR/luo.XXXXXXXX")
  mv "$output/loom.pipe" "$work/"
fi
(
  cd "$work"
  bob eval loom.pipe --json --scene --out raw.glb > report.json || {
    printf 'Bob export failed in %s\n' "$PWD" >&2
    head -c 500 report.json >&2
    exit 1
  }
)
if [ "$work" != "$output" ]; then
  mv "$work/loom.pipe" "$work/raw.glb" "$work/report.json" "$output/"
  rmdir "$work"
fi
python3 -B scripts/industrial/surfaces.py
node scripts/industrial/pack.mjs
