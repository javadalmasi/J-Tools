# J Tools — Firefox Extension Suite

**J Tools** is a family of independent, lightweight **Firefox Manifest V3** extensions that share a clean local-first core and a native **Firefox Settings & Toolbar Panel** user interface.

Each tool is built and installed as a standalone Firefox extension—no monolithic bundle, no remote telemetry, and zero third-party UI frameworks.

## Extensions in This Repository

| Extension | Folder | Add-on ID | Purpose |
| --- | --- | --- | --- |
| **J ADS Blocker** | `apps/j-ads` | `jads@jtools.local` | Fast network, cosmetic, and URL tracking-parameter blocker supporting EasyList, EasyPrivacy, PersianBlocker, and custom Adblock Plus / uBlock rules. |
| **J Agent** | `apps/j-agent` | `jagent@jtools.local` | Per-domain and global User-Agent switcher that overrides both HTTP `User-Agent` headers and `navigator.userAgent` cleanly per site. |
| **J App Detector** | `apps/j-appdet` | `jappdet@jtools.local` | Local web technology stack detector (frameworks, CMS, CDNs, analytics, servers) with optional on-demand CVE lookups via OSV.dev. |
| **J Flag** | `apps/j-flag` | `jflag@jtools.local` | Local server-country, IP, ASN, and datacenter indicator using `browser.dns` and an offline IP database with DB-IP Lite CSV import and update support. |

## Native Firefox Design & Theme Synchronization

Every extension popup and settings page is designed to look and behave like a built-in Firefox feature:

- **Native Settings (`about:preferences`) Layout**: Left navigation rail with pill-shaped active indicator and grouped dividers, top pill **Find in Settings** live search bar, rounded cards with inner hairline-divided groups, circular icon action buttons, and Firefox Acorn toggle switches.
- **Native Toolbar Popup Layout**: Compact floating panel with centered header & status badge, hero status container with full-width pill action CTA, secondary outlined pill row with chevron, and a bottom Settings link.
- **Automatic Dark / Light Mode**: Follows Firefox's color scheme (`prefers-color-scheme`) and supports explicit Light, Dark, or **Sync with Firefox Theme** modes.
- **Live Firefox Theme Palette Sync**: Requests the `theme` WebExtension permission and subscribes to `browser.theme.getCurrent()` and `browser.theme.onUpdated`. Surface backgrounds, card surfaces, borders, text, active navigation pills, and primary accent buttons automatically adapt to the user's active Firefox theme with WCAG contrast validation.
- **Bilingual LTR / RTL Support**: Full English (LTR) and Persian (RTL) support using logical CSS properties throughout.

## Repository Structure

```text
.
├── _shared/
│   ├── core/               # Shared storage, messaging bus, URL, IP, and rule utilities
│   └── shared/             # Firefox-native UI tokens, CSS, icon set, i18n, and theme.js sync engine
├── _assets/                # Shared country SVG flags, technology icons, and fonts
├── apps/
│   ├── j-ads/              # Standalone Firefox MV3 extension: J ADS Blocker
│   ├── j-agent/            # Standalone Firefox MV3 extension: J Agent
│   ├── j-appdet/           # Standalone Firefox MV3 extension: J App Detector
│   └── j-flag/             # Standalone Firefox MV3 extension: J Flag
├── scripts/
│   ├── sync.mjs            # Synchronizes _shared/core, _shared/shared, fonts, and flags into apps/*
│   └── verify-manifests.mjs# Validates every manifest.json and checks JS syntax across all extensions
├── tests/                  # Node.js unit tests for theme sync and all 4 extension engines
├── workbench/              # Interactive local preview studio for testing popups, settings, and Firefox themes
└── server.mjs              # Local dev server (port 3000) serving the interactive preview workbench
```

## Development & Preview

### Prerequisites

- **Node.js 20+**
- **Firefox 140+** (for loading the standalone MV3 extensions directly)

### Commands

```bash
# Install dependencies (for the local preview workbench)
npm install

# Start the interactive Firefox Extension Workbench on http://localhost:3000
npm run dev

# Sync shared core, UI styles, theme sync engine, fonts, and flags into all apps
npm run sync

# Run unit tests (theme token extraction, adblock engine, domain matching, tech detection, IP/ASN lookup)
npm test

# Validate all manifests and check JavaScript syntax
npm run lint

# Sync shared files and run full validation
npm run build
```

## Installing an Extension in Firefox

Each directory inside `apps/` is a self-contained Firefox MV3 extension with no build step required after `npm run sync`:

1. Open `about:debugging#/runtime/this-firefox` in Firefox.
2. Click **Load Temporary Add-on…**.
3. Select `manifest.json` inside any extension folder (`apps/j-ads`, `apps/j-agent`, `apps/j-appdet`, or `apps/j-flag`).

## Privacy & Licenses

- All J Tools extension code is released under the **MIT License** (see `LICENSE`).
- Extensions declare `data_collection_permissions: { required: ["none"] }` in their manifests and send zero analytics or telemetry.
- Third-party assets and compatible data sources retain their respective licenses (including Simple Icons / technology icons, country flags, Vazirmatn font under OFL, EasyList/EasyPrivacy, and DB-IP Country Lite under CC BY 4.0).
