#!/usr/bin/env bash
# Puts branch `main` on the public GitHub repo, with what stays on this machine taken out of every commit: our notes and
# design docs, everything for the coding agents, and the co-author lines they sign commits with (user, Dec 20: "nothing about
# Claude will be uploaded", "keep docs/ local too"). The local branch is never changed; each run rebuilds the public history from it and replaces main there.
#   scripts/publish-github.sh [owner/repo]     (default blueif16/lumen-lab)
#   DRY_RUN=1 scripts/publish-github.sh        builds and checks the public copy, pushes nothing
set -euo pipefail
REPO="${1:-blueif16/lumen-lab}"
LOCAL_ONLY=(docs STATUS.md AGENTS.md CLAUDE.md .claude)

root="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git clone --quiet --no-local --branch main --single-branch "$root" "$work/public"
cd "$work/public"
paths=(); for p in "${LOCAL_ONLY[@]}"; do paths+=(--path "$p"); done
uvx --quiet git-filter-repo --force --quiet --invert-paths "${paths[@]}" \
  --message-callback 'return re.sub(rb"(?im)^co-authored-by: claude\b.*\n?", b"", message).rstrip() + b"\n"'

# Nothing on the list may be left anywhere in the history.
left="$(git log --all --name-only --format= | grep -E '^(docs/|STATUS\.md$|AGENTS\.md$|CLAUDE\.md$|\.claude/)' | sort -u || true)"
if [ -n "$left" ]; then echo "still in the history:"; echo "$left"; exit 1; fi
signed="$(git log --all --format=%B | grep -ciE '^co-authored-by: claude' || true)"
if [ "$signed" != 0 ]; then echo "$signed commits still name Claude as co-author"; exit 1; fi
echo "public copy: $(git rev-list --count HEAD) commits, $(git ls-files | wc -l) files, none of: ${LOCAL_ONLY[*]}"

if [ -n "${DRY_RUN:-}" ]; then echo "dry run: nothing pushed"; exit 0; fi
git push --force --quiet "git@github.com:$REPO.git" HEAD:main
echo "pushed to https://github.com/$REPO"
