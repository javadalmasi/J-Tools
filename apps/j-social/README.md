# J Social

Distraction-free social focus extension and redesigned **Vidstack Media Studio** for Firefox (Manifest V3), part of the **J Tools** independent extension suite.

## Features

- **Redesigned Vidstack Media Studio**: Watch direct MP4, WebM, HLS (`.m3u8`), YouTube, and Vimeo streams in a calm, distraction-free Firefox tab powered locally by [Vidstack Player](https://vidstack.io/) (`<media-player>`, `<media-provider>`, `<media-video-layout>`) with zero remote CDN script dependencies.
- **Timestamp Bookmarks & Session Notes**: Capture exact timestamps while watching and jump straight back to any moment with one click, paired with persistent per-video notes.
- **Watch Queue & Theater Mode**: Organize saved videos into *All Media*, *Watch Later*, and *Favorites*, filter by platform or search query, and toggle Theater layout at any time.
- **Distraction-Free Social Focus Mode**: Cleanly hide YouTube Shorts, sidebar recommendations, comments, X/Twitter trending cards, Instagram Reels/Explore, and Reddit promoted posts.
- **Native Firefox UI & Theme Sync**: Toolbar popup and `about:preferences`-style Settings automatically synchronize with Firefox Dark/Light mode and active `browser.theme` color palettes in both English (LTR) and Persian (RTL).

## Permissions

- `storage` — Persist focus preferences, watch-later library, timestamp bookmarks, and notes locally.
- `tabs` & `activeTab` — Launch J Social Studio in a dedicated tab, apply live Focus CSS updates, and save the active tab URL to Studio.
- `theme` — Synchronize extension surfaces and Vidstack `--media-brand` accent colors with your active Firefox theme.

## Installation

Install the packaged `j-social-2.0.0.xpi` from `dist/` or load `apps/j-social/manifest.json` temporarily via `about:debugging#/runtime/this-firefox`.
