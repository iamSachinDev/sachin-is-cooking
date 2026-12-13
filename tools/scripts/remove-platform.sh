#!/usr/bin/env bash
# Remove a platform from the monorepo.
# Usage: tools/scripts/remove-platform.sh <platform> [--yes]
# Dry run by default; pass --yes to actually delete.
set -euo pipefail

name="${1:-}"
apply="${2:-}"

if [[ ! "$name" =~ ^[a-z0-9-]+$ ]]; then
  echo "usage: $0 <platform> [--yes]   (platform: lowercase letters, digits, dashes)" >&2
  exit 1
fi

root="$(cd "$(dirname "$0")/../.." && pwd)"
dir="platforms/$name"
workflow=".github/workflows/deploy-$name.yml"
k8s="infra/k8s/$name"

if [[ ! -d "$root/$dir" ]]; then
  echo "no such platform: $dir" >&2
  exit 1
fi

echo "Will remove:"
echo "  $dir/"
[[ -e "$root/$workflow" ]] && echo "  $workflow"
[[ -d "$root/$k8s" ]] && echo "  $k8s/"
[[ -f "$root/company/platforms/$name.md" ]] && echo "  company/platforms/$name.md"
echo "  CODEOWNERS lines mentioning /$dir/"

echo
echo "Other references to review by hand (docs, other platforms):"
grep -rn --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=dist --exclude-dir=.turbo \
  --exclude-dir="$name" -e "platforms/$name" -e "@sic/$name-" "$root" 2>/dev/null \
  | grep -v "remove-platform.sh" || echo "  none"

if [[ "$apply" != "--yes" ]]; then
  echo
  echo "Dry run only. Re-run with --yes to apply."
  exit 0
fi

rm -rf "${root:?}/$dir"
rm -f "$root/$workflow"
rm -rf "${root:?}/$k8s"
rm -f "$root/company/platforms/$name.md"

codeowners="$root/.github/CODEOWNERS"
if [[ -f "$codeowners" ]]; then
  grep -v "/$dir/" "$codeowners" > "$codeowners.tmp" || true
  mv "$codeowners.tmp" "$codeowners"
fi

echo
echo "Removed. Refreshing company/ facts, then reinstalling and rebuilding to surface anything that depended on $name..."
cd "$root"
node tools/scripts/update-company.mjs || echo "company/ refresh failed; run 'pnpm company:update' after fixing the repo."
pnpm install
pnpm build
