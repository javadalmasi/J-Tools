# J Flag

**J Flag** is a privacy-first server location and ASN indicator for Firefox — part of the **J Tools** family.

## Features

- **Local Server Country Detection**: Resolves the active tab's hostname via `browser.dns` (with a 10-minute in-memory cache) and identifies the server country offline.
- **ASN & Datacenter Identification**: Displays the resolved IPv4/IPv6 addresses, Autonomous System Number (ASN), and datacenter/network organization inside the toolbar popup.
- **DB-IP Lite Updates & CSV Import**: Download the monthly DB-IP Country Lite dataset (CC BY 4.0) or import custom CSV range files directly from Settings, with one-click backup restore.
- **Native Firefox UI & Theme Sync**: Styled like Firefox's built-in toolbar panels and `about:preferences`, automatically synced with Firefox Dark/Light mode and active Firefox theme colors.

> Note: Websites behind a CDN resolve to the edge server closest to your network connection.

## Install in Firefox

Load `apps/j-flag/manifest.json` via `about:debugging#/runtime/this-firefox`.

## License

Extension code is released under the **MIT License**. Compatible with **DB-IP Country Lite** data (CC BY 4.0).
