#!/usr/bin/env bash
# Push the current branch to origin as a specific GitHub account, without switching
# the active `gh` account (useful when your active account is a work account).
#
# Usage: tools/scripts/push-as.sh [account] [branch] [extra git push args...]
#   account  GitHub login to push as (default: iamSachinDev)
#   branch   branch to push (default: current branch)
#
# If the repo has workflow files and the account's token lacks the `workflow` scope,
# the script runs `gh auth refresh -s workflow` (interactive: browser + one-time code).
set -euo pipefail

account="${1:-iamSachinDev}"
branch="${2:-$(git rev-parse --abbrev-ref HEAD)}"
shift $(( $# > 2 ? 2 : $# )) || true

command -v gh >/dev/null || { echo "gh CLI not found" >&2; exit 1; }

# Scopes of the given account's token, read from `gh auth status`.
scopes_for() {
  gh auth status --hostname github.com 2>&1 | awk -v acct="$1" '
    $0 ~ "account " acct " " { inblock = 1; next }
    inblock && /Logged in to/ { exit }
    inblock && /Token scopes:/ { print; exit }'
}

if ! gh auth status --hostname github.com 2>&1 | grep -q "account $account "; then
  echo "gh is not logged in as $account. Run: gh auth login" >&2
  exit 1
fi

scopes="$(scopes_for "$account")"

has_workflows=false
if git ls-tree -r --name-only HEAD | grep -q '^\.github/workflows/'; then
  has_workflows=true
fi

if $has_workflows && [[ "$scopes" != *workflow* ]]; then
  echo "Token for $account lacks the 'workflow' scope; this repo has workflow files."
  echo "Starting: gh auth refresh -h github.com -u $account -s workflow"
  echo "Sign in as $account in the browser (not your work account) and approve the code."
  gh auth refresh -h github.com -u "$account" -s workflow
  scopes="$(scopes_for "$account")"
  if [[ "$scopes" != *workflow* ]]; then
    echo "Still no 'workflow' scope for $account. Aborting." >&2
    exit 1
  fi
fi

echo "Pushing $branch to origin as $account..."
git -c credential.helper= \
    -c "credential.helper=!f() { echo username=$account; echo password=\$(gh auth token --user $account); }; f" \
    push -u origin "$branch" "$@"
