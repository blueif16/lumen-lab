#!/usr/bin/env bash
# Puts what's committed on this branch on Fly.io as Lumen Lab (fly.toml): one machine, always on, its data on a volume.
# It builds the container on Fly's builder from a clean export (other sessions leave unfinished files in the folder), brings the keys
# as Fly secrets (never printed), and ships a consistent copy of the local data as seed/, which the app takes on its first
# start on an empty volume (see the Dockerfile's CMD). Later deploys leave the live data on the volume alone.
#   scripts/deploy-fly.sh [data folder to copy]    (default: data-light next to this worktree)
set -euo pipefail
FLY="${FLY:-$HOME/.fly/bin/flyctl}"
root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
app="$(sed -n 's/^app = "\(.*\)"/\1/p' "$root/fly.toml")"
region="$(sed -n 's/^primary_region = "\(.*\)"/\1/p' "$root/fly.toml")"
data="${1:-$root/../data-light}"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

echo "1/5 export what's committed"
git -C "$root" archive HEAD | tar -x -C "$work"

echo "2/5 copy the data from $data"
mkdir -p "$work/seed"
tar -C "$data" --exclude='learnease.db*' -cf - . | tar -C "$work/seed" -xf -
# The database through SQLite's own backup, so a write in the middle of the copy can't tear it.
python3 - "$data/learnease.db" "$work/seed/learnease.db" <<'PY'
import sqlite3, sys
src, dst = sqlite3.connect(sys.argv[1]), sqlite3.connect(sys.argv[2])
src.backup(dst)
ok = dst.execute("pragma integrity_check").fetchone()[0]
dst.close(); src.close()
if ok != "ok": sys.exit(f"the copy of the database is damaged: {ok}")
PY
echo "    $(du -sh "$work/seed" | cut -f1) of data"

echo "3/5 the app and its volume on Fly"
if ! "$FLY" status -a "$app" >/dev/null 2>&1; then "$FLY" apps create "$app"; fi
if ! "$FLY" volumes list -a "$app" 2>/dev/null | grep -q lumen_data; then
  "$FLY" volumes create lumen_data --size 1 --region "$region" -a "$app" --yes
fi

echo "4/5 the keys, as Fly secrets"
{
  grep -E '^(ANTHROPIC_API_KEY|MODEL_PROVIDER|FIREWORKS_API_KEY|FIREWORKS_BASE_URL|FIREWORKS_MODEL|DEEPGRAM_API_KEY|EXA_API_KEY|SHYFAI_API_KEY|SHYFAI_API_BASE|IMAGE_MODEL|WIKIPEDIA_USER_AGENT)=' "$root/.env.local" | sed -E 's/^([A-Z_]+)=["'\'']?(.*[^"'\''])["'\'']?$/\1=\2/'
  if ! grep -q '^SHYFAI_API_KEY=' "$root/.env.local" && [ -f "$HOME/.shyfai_key" ]; then echo "SHYFAI_API_KEY=$(head -1 "$HOME/.shyfai_key")"; fi
} | "$FLY" secrets import -a "$app" --stage >/dev/null
echo "    set: $("$FLY" secrets list -a "$app" --json | grep -o '"Name": *"[A-Z_]*"' | sed 's/.*"\([A-Z_]*\)"/\1/' | tr '\n' ' ')"

echo "5/5 build on Fly's builder and deploy"
cd "$work"
"$FLY" deploy -a "$app" --config "$work/fly.toml" --remote-only --ha=false --wait-timeout 600
echo "live at https://$app.fly.dev"
