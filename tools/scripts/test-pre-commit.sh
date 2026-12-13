#!/usr/bin/env bash
# Tests for .githooks/pre-commit. Each case runs in a throwaway git repo.
# The fake secret is built at run time from two parts so this file never holds
# a secret-looking literal (gitleaks would flag it).
#
# Usage: tools/scripts/test-pre-commit.sh   (needs git and gitleaks)
set -u

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
HOOK="$ROOT/.githooks/pre-commit"
GIT="$(command -v git)"
FAILED=0
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

pass() { printf 'ok   %s\n' "$1"; }
fail() { printf 'FAIL %s\n' "$1"; FAILED=1; }

if ! command -v gitleaks >/dev/null 2>&1; then
  echo "FAIL gitleaks must be installed to run these tests (brew install gitleaks)"
  exit 1
fi

# new_repo NAME: create a repo with the hook installed, print its path.
new_repo() {
  dir="$WORK/$1"
  mkdir -p "$dir/.githooks"
  "$GIT" -C "$dir" init -q
  "$GIT" -C "$dir" config user.email "test@example.com"
  "$GIT" -C "$dir" config user.name "test"
  "$GIT" -C "$dir" config core.hooksPath .githooks
  [ -f "$HOOK" ] && cp "$HOOK" "$dir/.githooks/pre-commit"
  [ -f "$dir/.githooks/pre-commit" ] && chmod +x "$dir/.githooks/pre-commit"
  printf '%s' "$dir"
}

# 1. A staged fake secret is blocked and never printed.
P1="AKIA"; P2="QYLPMN5HHQLUXWZV"; SECRET="${P1}${P2}"
repo=$(new_repo secret)
printf 'aws_access_key_id = %s\n' "$SECRET" > "$repo/config.txt"
"$GIT" -C "$repo" add config.txt
out=$("$GIT" -C "$repo" commit -q -m "add" 2>&1); code=$?
if [ "$code" -ne 0 ]; then pass "blocks a staged fake secret"; else fail "blocks a staged fake secret (commit succeeded)"; fi
case "$out" in
  *"$SECRET"*) fail "does not print the secret (it was printed)" ;;
  *) pass "does not print the secret" ;;
esac

# 2. A clean change is allowed.
repo=$(new_repo clean)
printf 'hello\n' > "$repo/readme.txt"
"$GIT" -C "$repo" add readme.txt
if "$GIT" -C "$repo" commit -q -m "add" >/dev/null 2>&1; then pass "allows a clean change"; else fail "allows a clean change"; fi

# 3. Without gitleaks on PATH the commit is refused, with install help.
shim="$WORK/shim"; mkdir -p "$shim"
for tool in git tr wc sort sh cat; do
  p=$(command -v "$tool") && ln -sf "$p" "$shim/$tool"
done
repo=$(new_repo nogitleaks)
printf 'hello\n' > "$repo/readme.txt"
"$GIT" -C "$repo" add readme.txt
out=$(PATH="$shim" "$GIT" -C "$repo" commit -q -m "add" 2>&1); code=$?
if [ "$code" -ne 0 ]; then pass "refuses when gitleaks is missing"; else fail "refuses when gitleaks is missing (commit succeeded)"; fi
case "$out" in
  *"brew install gitleaks"*) pass "says how to install gitleaks" ;;
  *) fail "says how to install gitleaks" ;;
esac

# 4. Staged .env is blocked; .env.example is allowed.
repo=$(new_repo envfile)
printf 'KEY=value\n' > "$repo/.env"
"$GIT" -C "$repo" add -f .env
if "$GIT" -C "$repo" commit -q -m "add" >/dev/null 2>&1; then fail "blocks a staged .env"; else pass "blocks a staged .env"; fi

repo=$(new_repo envexample)
printf 'KEY=\n' > "$repo/.env.example"
"$GIT" -C "$repo" add .env.example
if "$GIT" -C "$repo" commit -q -m "add" >/dev/null 2>&1; then pass "allows .env.example"; else fail "allows .env.example"; fi

if [ "$FAILED" -eq 0 ]; then echo "all pre-commit tests passed"; else echo "pre-commit tests FAILED"; fi
exit "$FAILED"
