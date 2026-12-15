# J App Detector

**J App Detector** is a local web technology stack detector for Firefox — part of the **J Tools** family.

## Features

- **100% Local Fingerprinting**: Detects frameworks, libraries, CMS platforms, CDNs, analytics, and web servers locally from HTTP headers, HTML, scripts, CSS, cookies, and DOM globals.
- **Version Detection & On-Demand CVE Check**: Extracts version strings when exposed and lets you optionally check individual detected packages against OSV.dev on demand.
- **Per-Tab Toolbar Badge**: Displays the detected technology count directly on the toolbar button for each open tab.
- **Native Firefox UI & Theme Sync**: Designed to match Firefox's native toolbar panel and `about:preferences` settings, synced live with Firefox Dark/Light mode and active theme colors.

## Install in Firefox

Load `apps/j-appdet/manifest.json` via `about:debugging#/runtime/this-firefox`.

## License

MIT License.
