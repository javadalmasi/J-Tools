# J Tools — Independent Firefox Extension Suite

A family of **8 independent Manifest V3 Firefox extensions** sharing a unified native Firefox **Settings (`about:preferences`)** and **Toolbar Panel** design language, real-time synchronization with **Firefox Dark/Light Mode** and active **`browser.theme`** color palettes, bilingual **English (LTR) / Persian (RTL)** UI, redesigned **Mozilla Acorn/Photon-style icons**, ready-to-install **`.xpi` builds**, and automated **GitHub Actions CI & Release** workflows.

## Extensions in the Suite

| Extension | Gecko ID | Version | Purpose |
| --- | --- | --- | --- |
| **J ADS Blocker** (`apps/j-ads`) | `jads@jtools.local` | `1.2.0` | Network & cosmetic ad/tracker blocker with EasyList, EasyPrivacy, PersianBlocker, custom rules, and per-site allowlisting |
| **J Agent** (`apps/j-agent`) | `jagent@jtools.local` | `1.1.0` | Per-domain User-Agent switcher with HTTP header override and `navigator` spoofing |
| **J App Detector** (`apps/j-appdet`) | `jappdet@jtools.local` | `1.2.0` | Wappalyzer 6.12.11 offline/live web stack detector, CVE vulnerability lookup, and **Expert Cloudflare Radar Scan** telemetry |
| **J Flag** (`apps/j-flag`) | `jflag@jtools.local` | `1.3.0` | Server IP geolocation with offline country database and toolbar country flag indicator |
| **J Font** (`apps/j-font`) | `jfont@jtools.local` | `1.1.0` | Per-site typography engine bundling **Vazirmatn** and **Dastkhat** fonts with live scale, line-height, and domain rules |
| **J Proxy** (`apps/j-proxy`) | `jproxy@jtools.local` | `1.1.0` | Smart split routing, Global Proxy, Direct mode, SOCKS5 remote DNS (`proxyDNS`), and domain bypass lists |
| **J RTL** (`apps/j-rtl`) | `jrtl@jtools.local` | `1.0.0` | Font-free bidirectional & RTL layout fixer scoped strictly to supported AI platforms + custom user sites with manual CSS, GitHub profile updates, and live **J Font** integration |
| **J Social** (`apps/j-social`) | `jsocial@jtools.local` | `2.0.0` | Distraction-free social focus mode (YouTube, X, Instagram, Reddit) + redesigned **Vidstack Player Studio** with watch queue, timestamp bookmarks, and notes |

## Highlights

- **J RTL & J Font Interactivity**:
  - `J RTL` focuses exclusively on clean RTL/LTR directionality for supported AI platforms (ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Grok, Copilot, Poe, Qwen, Mistral/Le Chat, OpenRouter, Duck AI, Kimi, LMArena, Z AI) plus user-added domains with manual custom CSS rules.
  - Injects **zero fonts** — delegates Persian/Latin typography directly to `J Font` (`jfont@jtools.local`) via cross-extension messaging, and pulls remote `rtl-profiles.json` updates directly from GitHub without reinstalling the extension.
- **Wappalyzer 6.12.11 + Cloudflare Radar Expert Mode (`J App Detector`)**:
  - Ships 1,006 validated signatures extracted from Wappalyzer 6.12.11 with optional live Wappalyzer.com v2 API lookup and an **Expert (Radar)** button inspecting verdicts, IP/ASN, TLS certificates, Radar rank/categories, security headers, and DNS records.
- **Redesigned J Social Studio powered by [Vidstack](https://vidstack.io/)**:
  - Bundles Vidstack Web Components (`<media-player>`, `<media-provider>`, `<media-video-layout>`), `media-captions`, and compiled local `<media-icon>` SVG definitions inside `apps/j-social/src/vendor/vidstack/` — **zero remote CDN fetches**, 100% Firefox MV3 CSP compliant.
  - Supports MP4, WebM, HLS (`.m3u8`), YouTube, and Vimeo URLs, Theater mode, live timestamp bookmarks that seek directly, Watch Later / Favorites collections, and persistent session notes.
- **Mozilla-Style Redesigned Icons & Controls**:
  - All 8 extensions feature uncropped Acorn/Photon-inspired superellipse squircle icons (`icon.svg`, `icon-48.png`, `icon-96.png`), Firefox pill `<select>` controls, uniform SVG iconography, and zero horizontal scrollbars inside popups.
- **Native Firefox UI & Theme Palette Sync**:
  - Settings pages follow Firefox `about:preferences` (left pill navigation, *Find in Settings* pill search bar, grouped settings cards, outline pill buttons).
  - Toolbar popups follow Firefox's native VPN panel layout and mirror Firefox Dark/Light mode and custom Firefox themes live via `browser.theme`.

## Repository Structure

```text
apps/
  j-ads/        # Independent Firefox MV3 extension
  j-agent/      # Independent Firefox MV3 extension
  j-appdet/     # Independent Firefox MV3 extension (Wappalyzer + Cloudflare Radar Expert)
  j-flag/       # Independent Firefox MV3 extension
  j-font/       # Independent Firefox MV3 extension (Vazirmatn & Dastkhat typography)
  j-proxy/      # Independent Firefox MV3 extension
  j-rtl/        # Independent Firefox MV3 extension (AI & custom-site RTL engine)
  j-social/     # Independent Firefox MV3 extension (+ Vidstack Studio)
_shared/        # Source of truth for shared core & native Firefox UI synced into each app
_assets/        # Shared Vazirmatn & Dastkhat fonts, country flags, technology icons
dist/           # Built ready-to-install Firefox .xpi packages + SHA256SUMS.txt
scripts/        # sync.mjs, verify-manifests.mjs, build-xpi.mjs, generate-icons.mjs
workbench/      # Local interactive Firefox preview workbench (port 3000)
.github/workflows/
  ci.yml        # Automated CI: sync, manifest/syntax lint, unit tests, XPI build & ZIP check
  release.yml   # Automated Release: publishes dist/*.xpi + SHA256SUMS.txt on tag push (v*)
```

## Development & Building `.xpi` Packages

```bash
# Install dependencies
npm install

# Sync shared core, UI, fonts, flags, and offline Vidstack vendor into all 8 extensions
npm run sync

# Validate all 8 manifests, MV3 CSP compliance, and JS syntax
npm run lint

# Run unit tests (Node built-in test runner)
npm test

# Build deterministic Firefox .xpi packages + SHA-256 checksums into dist/
npm run build:xpi

# Launch the local Firefox Extension Preview Workbench on http://localhost:3000
npm run dev
```

## Automated GitHub Actions Releases

1. Every push or pull request runs **`.github/workflows/ci.yml`** to verify manifests, test all pure modules, build all 8 `.xpi` archives, validate ZIP integrity (`unzip -tq`) and checksums (`sha256sum -c`), and upload `.xpi` build artifacts.
2. Pushing a version tag (for example `git tag v2.0.0 && git push origin v2.0.0`) or manually triggering **`.github/workflows/release.yml`** via `workflow_dispatch` automatically builds, verifies, and publishes a GitHub Release with all 8 `.xpi` files and `SHA256SUMS.txt` attached.

## Loading Locally in Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select any `apps/<extension>/manifest.json` (or install a signed/unsigned `.xpi` from `dist/` in Firefox Developer Edition / Nightly with `xpinstall.signatures.required = false`).

## License

MIT — see [LICENSE](LICENSE).
