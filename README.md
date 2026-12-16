# J Tools — Independent Firefox Extension Suite

A family of **8 independent Manifest V3 Firefox extensions** sharing a unified native Firefox **Settings (`about:preferences`)** and **Toolbar Panel** design language, real-time synchronization with **Firefox Dark/Light Mode** and active **`browser.theme`** color palettes, bilingual **English (LTR) / Persian (RTL)** UI, redesigned **Mozilla Acorn/Photon-style icons**, ready-to-install **`.xpi` builds**, and automated **Bun + GitHub Actions CI & Release** workflows.

Repository: **https://github.com/javadalmasi/J-Tools**

## Extensions in the Suite

| Extension | Gecko ID | Version | Purpose |
| --- | --- | --- | --- |
| **J ADS Blocker** (`apps/j-ads`) | `jtools-ads@jdevloper.id` | `1.2.0` | Network & cosmetic ad/tracker blocker with EasyList, EasyPrivacy, PersianBlocker, custom rules, and per-site allowlisting |
| **J Agent** (`apps/j-agent`) | `jtools-agent@jdevloper.id` | `1.1.0` | Per-domain User-Agent switcher with HTTP header override and `navigator` spoofing |
| **J App Detector** (`apps/j-appdet`) | `jtools-appdet@jdevloper.id` | `1.2.0` | Wappalyzer 6.12.11 offline/live web stack detector, CVE vulnerability lookup, and **Expert Cloudflare Radar Scan** telemetry |
| **J Flag** (`apps/j-flag`) | `jtools-flag@jdevloper.id` | `1.3.0` | Live country flag toolbar icon (`browser.action.setIcon`), local + live RIPE/`ipwho.is` ASN lookup, and **`bgp.tools` / `bgp.he.net`** inspection links |
| **J Font** (`apps/j-font`) | `jtools-font@jdevloper.id` | `1.1.0` | Per-site typography engine bundling **Vazirmatn** and **Dastkhat** fonts with live scale, line-height, and domain rules |
| **J Proxy** (`apps/j-proxy`) | `jtools-proxy@jdevloper.id` | `1.1.0` | Smart split routing, **Country / Geo-Location rules**, independent **Split DNS (Proxy vs Direct DNS — Shecan, 403, DoH, SOCKS5)**, Global Proxy, Direct mode, and bypass lists |
| **J RTL** (`apps/j-rtl`) | `jtools-rtl@jdevloper.id` | `1.0.0` | Font-free bidirectional & RTL layout fixer scoped to 15+ supported AI platforms + custom user sites with manual CSS, GitHub profile updates, and live **J Font** integration |
| **J Social** (`apps/j-social`) | `jtools-social@jdevloper.id` | `2.0.0` | Distraction-free social focus mode + redesigned **Vidstack Player Studio** supporting **Aparat, Namasha, iFilo, CafeVido, Tamasha, Varzesh3 Video, YouTube, Vimeo, and Direct Media** with high-res posters and title-based cross-platform suggestions |

## Highlights

- **J RTL & J Font Interactivity**:
  - `J RTL` focuses exclusively on clean RTL/LTR directionality and open Shadow DOM support across ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Grok, Copilot, Poe, Qwen, Mistral/Le Chat, OpenRouter, Duck AI, Kimi, LMArena, and Z AI, plus user-added domains with manual custom CSS rules.
  - Injects **zero fonts** — delegates Persian/Latin typography directly to `J Font` (`jtools-font@jdevloper.id`) via cross-extension messaging, and pulls remote `rtl-profiles.json` updates directly from `https://raw.githubusercontent.com/javadalmasi/J-Tools/main/apps/j-rtl/src/profiles/rtl-profiles.json`.
- **Redesigned J Social Studio powered by [Vidstack](https://vidstack.io/)**:
  - Bundles Vidstack Web Components (`<media-player>`, `<media-provider>`, `<media-video-layout>`), `media-captions`, and compiled local `<media-icon>` SVG definitions inside `apps/j-social/src/vendor/vidstack/` — **zero remote CDN fetches**, 100% Firefox MV3 CSP compliant.
  - Supports **Aparat**, **Namasha**, **iFilo**, **CafeVido**, **Tamasha**, **Varzesh3 Video**, YouTube, Vimeo, MP4, WebM, and HLS (`.m3u8`), resolves high-resolution thumbnails with resilient offline SVG fallbacks, and displays title-matched **Related Videos Across Platforms**.
- **J Proxy Split DNS & Country Routing**:
  - Configures independent DNS resolvers for proxied traffic (`SOCKS5 Remote DNS`, Cloudflare DoH, Quad9 DoH, Google DoH, Custom) vs direct/domestic traffic (`Shecan`, `403.online`, `Radar Game`, Cloudflare, Quad9, System, Custom) alongside per-country routing rules (`IR -> Direct`, `DE -> SOCKS5`, etc.).
- **J Flag Toolbar Country Icon & BGP Inspection**:
  - Updates the toolbar action icon live to display the active tab server's SVG country flag (`src/assets/flags/<cc>.svg`), resolves ASN/datacenter locally or via RIPEstat / `ipwho.is`, and exposes direct links to `bgp.tools` and `bgp.he.net`.
- **Wappalyzer 6.12.11 + Cloudflare Radar Expert Mode (`J App Detector`)**:
  - Ships 1,006 validated signatures extracted from Wappalyzer 6.12.11 with optional live Wappalyzer.com v2 API lookup and an **Expert (Radar)** view inspecting verdicts, IP/ASN, TLS certificates, Radar rank/categories, security headers, and DNS records.
- **Native Firefox UI & Unified About Tab**:
  - Settings pages follow Firefox `about:preferences` (left pill navigation, *Find in Settings* pill search bar, grouped settings cards, outline pill buttons, unified About metadata across all 8 extensions).
  - Toolbar popups follow Firefox's native panel layout, prohibit horizontal scrolling, and mirror Firefox Dark/Light mode and custom Firefox themes live via `browser.theme`.

## Repository Structure

```text
apps/
  j-ads/        # jtools-ads@jdevloper.id
  j-agent/      # jtools-agent@jdevloper.id
  j-appdet/     # jtools-appdet@jdevloper.id
  j-flag/       # jtools-flag@jdevloper.id
  j-font/       # jtools-font@jdevloper.id
  j-proxy/      # jtools-proxy@jdevloper.id
  j-rtl/        # jtools-rtl@jdevloper.id
  j-social/     # jtools-social@jdevloper.id
_shared/        # Source of truth for shared core & native Firefox UI synced into each app
_assets/        # Shared Vazirmatn & Dastkhat fonts, country flags, technology icons
dist/           # Built ready-to-install Firefox .xpi packages + SHA256SUMS.txt
scripts/        # sync.mjs, verify-manifests.mjs, build-xpi.mjs, generate-icons.mjs
workbench/      # Local interactive Firefox preview workbench (port 3000)
.github/workflows/
  ci.yml        # Bun CI: sync, manifest/syntax lint, unit tests, XPI build & ZIP check
  release.yml   # Bun Release: publishes dist/*.xpi + SHA256SUMS.txt on tag push (v*)
```

## Development & Building `.xpi` Packages with Bun

```bash
# Install dependencies with Bun
bun install

# Sync shared core, UI, fonts, flags, and offline Vidstack vendor into all 8 extensions
bun run sync

# Validate all 8 manifests, MV3 CSP compliance, and JS syntax
bun run lint

# Run unit tests
bun run test

# Build deterministic Firefox .xpi packages + SHA-256 checksums into dist/
bun run build:xpi

# Launch the local Firefox Extension Preview Workbench on http://localhost:3000
bun run dev
```

## Automated GitHub Actions Releases

1. Every push or pull request runs **`.github/workflows/ci.yml`** using `oven-sh/setup-bun@v2` (`bun install --frozen-lockfile`) to verify manifests, test all pure modules, build all 8 `.xpi` archives, validate ZIP integrity (`unzip -tq`) and checksums (`sha256sum -c`), and upload `.xpi` build artifacts.
2. Pushing a version tag (for example `git tag v2.0.0 && git push origin v2.0.0`) or manually triggering **`.github/workflows/release.yml`** via `workflow_dispatch` automatically builds, verifies, and publishes a GitHub Release with all 8 `.xpi` files and `SHA256SUMS.txt` attached.

## Loading Locally in Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and select any `apps/<extension>/manifest.json` (or install a `.xpi` from `dist/` in Firefox Developer Edition / Nightly with `xpinstall.signatures.required = false`).

## License

MIT — see [LICENSE](LICENSE).
