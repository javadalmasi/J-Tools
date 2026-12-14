#!/usr/bin/env bash
# Static validation + addons-linter for every app.
set -euo pipefail
cd "$(dirname "$0")/.."

node scripts/sync-core.mjs
FAILED=0

for app in j-flag j-agent j-font j-ads j-appdet j-proxy j-social; do
  echo "==================== $app ===================="
  if ! node scripts/validate-app.mjs "apps/$app"; then
    FAILED=1
    continue
  fi
  if ! npx --no-install addons-linter "apps/$app" --output json 2>/dev/null | tail -1 | node -e "
    let raw = '';
    process.stdin.on('data', (c) => (raw += c));
    process.stdin.on('end', () => {
      try {
        const report = JSON.parse(raw);
        const errors = report.errors || [];
        const notices = (report.notices || []).filter((n) => n._type !== 'suspicious_css' );
        if (errors.length) {
          console.log('addons-linter errors:', errors.length);
          for (const e of errors) console.log('  -', e.code, e.message);
          process.exit(1);
        }
        console.log('addons-linter: 0 errors,', (report.warnings || []).length, 'warnings,', notices.length, 'notices');
        for (const w of (report.warnings || []).slice(0, 6)) console.log('  w:', w.code, w.message);
      } catch (err) {
        console.error('linter output parse failed:', err.message);
        process.exit(1);
      }
    });
  "; then
    echo "addons-linter FAILED for $app"
    FAILED=1
  fi
done

exit $FAILED
