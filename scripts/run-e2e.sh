#!/usr/bin/env bash
# Prepare a persistent Firefox profile and run the E2E suite.
# Firefox 162 no longer sideloads XPIs dropped into extensions/, so the
# suite installs them at runtime through geckodriver's moz/addon/install.
set -euo pipefail
cd "$(dirname "$0")/.."

FIREFOX="${FIREFOX:-/tmp/firefox/firefox}"
GECKODRIVER="${GECKODRIVER:-/tmp/geckodriver}"
PROFILE="${JT_PROFILE:-/tmp/jtools-profile}"

bash scripts/build-all.sh

rm -rf "$PROFILE"
mkdir -p "$PROFILE"

cat > "$PROFILE/user.js" <<'PREFS'
user_pref("xpinstall.signatures.required", false);
user_pref("extensions.autoDisableScopes", 0);
user_pref("extensions.enabledScopes", 15);
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
PREFS

JT_PROFILE="$PROFILE" JT_FIREFOX="$FIREFOX" JT_GECKODRIVER="$GECKODRIVER" node scripts/e2e.mjs
