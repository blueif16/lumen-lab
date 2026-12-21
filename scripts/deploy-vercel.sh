#!/usr/bin/env bash
# Puts what's committed on this branch on Vercel as lumen-lab (team blueif23), from a clean export: other sessions leave
# unfinished files in the folder. A preview unless --prod is given. Prints the deployment's address last.
#   scripts/deploy-vercel.sh [--prod]
#
# Always says its target: a project's first deployment goes to production by itself otherwise (Dec 21, it did).
# Only a production build migrates the database (vercel.json); before a preview of a new migration, apply it with
# `pnpm db:migrate --supabase`. The checks then: VERCEL_AUTOMATION_BYPASS_SECRET=... pnpm tsx scripts/check-deployed.ts <url> <folder>
set -euo pipefail
target=preview
[[ "${1:-}" == "--prod" ]] && target=production
root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

git -C "$root" archive HEAD | tar -x -C "$work"
mkdir -p "$work/.vercel"
echo '{"projectId":"prj_dlIpBYBMN2VGfH69ELcee5TWRHKF","orgId":"team_BTZuHJGxRuO4Cao4NuK4zBOs","projectName":"lumen-lab"}' > "$work/.vercel/project.json"
echo "deploying $(git -C "$root" rev-parse --short HEAD) to $target"
cd "$work"
vercel deploy --scope blueif23 --yes --target "$target" 2>&1 | tee "$work/deploy.log" | sed 's/\x1b\[[0-9;]*[A-Za-z]//g' | grep -E "^Error|Build Completed|readyState" || true
url="$(sed 's/\x1b\[[0-9;]*[A-Za-z]//g' "$work/deploy.log" | grep -oE '"url": "https://[^"]+"' | head -1 | cut -d'"' -f4)"
[[ -n "$url" ]] || { tail -30 "$work/deploy.log"; exit 1; }
echo "$url"
