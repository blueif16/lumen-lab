#!/usr/bin/env bash
# Clean a generated model for the web: weld, simplify to about TRIS triangles, then compress as
# docs/design/lab3d.md "Adding a model of ours" says (meshopt, WebP textures at 2K; no Draco, no KTX2).
# Prints triangles and size before and after.
#
#   tools/models/clean.sh in.glb out.glb [TRIS=50000]
set -euo pipefail
in="$1"; out="$2"; tris="${3:-50000}"
gt="npx -y @gltf-transform/cli@4.5.1"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

tris_of() { $gt inspect "$1" --format md 2>/dev/null | awk -F'|' '/TRIANGLES/ {gsub(/[ ,]/,"",$0); for(i=1;i<=NF;i++) if($i=="TRIANGLES") {n+=$(i+2)}} END{print n+0}'; }

before_tris=$(tris_of "$in")
before_size=$(stat -c %s "$in")

$gt weld "$in" "$work/a.glb"
# Simplify by ratio to reach about $tris triangles; error bound kept loose so the ratio can be met.
ratio=$(python3 -I -c "import sys; b=int(sys.argv[1]); t=int(sys.argv[2]); print(min(1.0, t/b) if b else 1.0)" "$before_tris" "$tris")
$gt simplify "$work/a.glb" "$work/b.glb" --ratio "$ratio" --error 0.01
$gt optimize "$work/b.glb" "$out" --compress meshopt --texture-compress webp --texture-size 2048 --simplify false

after_tris=$(tris_of "$out")
after_size=$(stat -c %s "$out")
echo "before: ${before_tris} triangles, ${before_size} bytes"
echo "after:  ${after_tris} triangles, ${after_size} bytes"
