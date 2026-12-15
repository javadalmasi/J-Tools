# J ADS Blocker

**J ADS Blocker** is a lightweight, privacy-focused ad and tracker blocker for Firefox — part of the **J Tools** family.

## Features

- **Network Blocking**: Fast domain and URL filter matching with exception (`@@`) support and resource-type/third-party modifiers.
- **Tracking Parameter Stripping**: Removes tracking query parameters via `$removeparam` rules before requests are sent.
- **Cosmetic Element Hiding**: Injects site-specific and global CSS hiding rules (`##` and `#@#`) cleanly at document start.
- **Filter Lists & Custom Rules**: Built-in support for EasyList, EasyPrivacy, PersianBlocker, and personal Adblock Plus / uBlock rules.
- **Native Firefox UI & Theme Sync**: Matches Firefox's native toolbar popup and `about:preferences` settings layout, automatically syncing with Firefox Dark/Light mode and your active Firefox theme colors.

## Install in Firefox

Load `apps/j-ads/manifest.json` via `about:debugging#/runtime/this-firefox`.

## License

MIT License.
