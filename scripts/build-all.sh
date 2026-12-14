#!/usr/bin/env bash
# Build every J Tools app into dist/<app>-<version>.xpi (no bundler needed).
set -euo pipefail
cd "$(dirname "$0")/.."

node scripts/sync-core.mjs
mkdir -p dist
BUILT=()

for app in j-flag j-agent j-font j-ads j-appdet j-proxy j-social; do
  dir="apps/$app"
  version=$(node -p "require('./$dir/manifest.json').version")
  name="$app-$version"
  staging="dist/.staging/$app"
  rm -rf "$staging"
  mkdir -p "$staging"
  cp "$dir/manifest.json" "$staging/"
  cp -r "$dir/src" "$staging/src"
  [ -f "$dir/README.md" ] && cp "$dir/README.md" "$staging/README.md"
  [ -f "$dir/LICENSE" ] && cp "$dir/LICENSE" "$staging/LICENSE"
  (cd "$staging" && zip -qr "$OLDPWD/dist/$name.xpi" .)
  BUILT+=("dist/$name.xpi")
done

echo "Built ${#BUILT[@]} extensions:"
for xpi in "${BUILT[@]}"; do ls -lh "$xpi" | awk '{print $5, $9}'; done
