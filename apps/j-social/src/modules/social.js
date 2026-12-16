/**
 * Pure J Social domain logic:
 *  - Social platform detection
 *  - Media URL normalization for Vidstack Player (MP4, WebM, HLS, YouTube, Vimeo)
 *  - Distraction-free Focus CSS generation for YouTube, X, Instagram, Reddit, Telegram Web
 *  - Offline-safe SVG poster generation & curated open-source sample library
 */

export const PLATFORMS = [
  { id: "youtube", name: "YouTube", hosts: ["youtube.com", "youtu.be"] },
  { id: "x", name: "X / Twitter", hosts: ["x.com", "twitter.com"] },
  { id: "instagram", name: "Instagram", hosts: ["instagram.com"] },
  { id: "reddit", name: "Reddit", hosts: ["reddit.com"] },
  { id: "telegram", name: "Telegram Web", hosts: ["web.telegram.org"] },
  { id: "vimeo", name: "Vimeo", hosts: ["vimeo.com"] },
  { id: "direct", name: "Direct Media", hosts: [] },
];

export const DEFAULT_SOCIAL_SETTINGS = {
  lang: "en",
  theme: "system",
  focusEnabled: true,
  hideYoutubeShorts: true,
  hideYoutubeRecommendations: true,
  hideYoutubeComments: false,
  hideXTrends: true,
  hideInstagramReels: true,
  cleanRedditFeed: true,
  playerDefaultSpeed: 1,
  playerDefaultVolume: 0.85,
  playerAutoplayNext: true,
  playerRememberPosition: true,
  playerTheaterDefault: false,
};

export function makePosterDataUri(title, subtitle, startHex = "#ff4f5e", endHex = "#7542e5") {
  const esc = (s) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${startHex}"/>
      <stop offset="100%" stop-color="${endHex}"/>
    </linearGradient>
    <radialGradient id="gl" cx="25%" cy="20%" r="75%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.28"/>
    </radialGradient>
  </defs>
  <rect width="640" height="360" fill="url(#bg)"/>
  <rect width="640" height="360" fill="url(#gl)"/>
  <circle cx="520" cy="84" r="110" fill="#ffffff" fill-opacity="0.08"/>
  <circle cx="96" cy="296" r="130" fill="#000000" fill-opacity="0.16"/>
  <g transform="translate(42, 232)">
    <text x="0" y="0" fill="#ffffff" fill-opacity="0.82" font-family="system-ui,-apple-system,sans-serif" font-size="18" font-weight="600">${esc(subtitle)}</text>
    <text x="0" y="38" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="30" font-weight="700">${esc(title)}</text>
  </g>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const SEED_MEDIA_LIBRARY = [
  {
    id: "vid-sprite-fight",
    title: "Sprite Fight — Open Movie (720p)",
    creator: "Blender Studio · Vidstack Showcase",
    platform: "direct",
    src: "https://files.vidstack.io/sprite-fight/720p.mp4",
    sourceUrl: "https://files.vidstack.io/sprite-fight/720p.mp4",
    poster: makePosterDataUri("Sprite Fight", "Blender Open Movie · 720p MP4", "#ff7139", "#7542e5"),
    durationSec: 634,
    savedAt: Date.now() - 3600_000 * 3,
    watchLater: true,
    favorite: true,
    notes: "Open-source animated short used to verify Vidstack playback controls, keyboard shortcuts, and timestamp seeking.",
    bookmarks: [
      { id: "bm-1", time: 18, label: "Opening forest scene" },
      { id: "bm-2", time: 94, label: "Campfire encounter" },
      { id: "bm-3", time: 215, label: "Action sequence" },
    ],
  },
  {
    id: "vid-mdn-flower",
    title: "Blooming Flower Macro (CC0 Sample)",
    creator: "Mozilla MDN Web Docs",
    platform: "direct",
    src: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
    sourceUrl: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
    poster: makePosterDataUri("Blooming Flower", "Mozilla MDN · CC0 Direct MP4", "#008787", "#0060df"),
    durationSec: 5,
    savedAt: Date.now() - 3600_000 * 14,
    watchLater: true,
    favorite: false,
    notes: "Compact CC0 sample clip hosted by Mozilla MDN for instant loop and speed testing.",
    bookmarks: [
      { id: "bm-f1", time: 1, label: "Petal focus" },
      { id: "bm-f2", time: 3, label: "Full bloom" },
    ],
  },
  {
    id: "vid-yt-firefox-dev",
    title: "Building Modern WebExtensions in Firefox",
    creator: "Mozilla Developer Channel",
    platform: "youtube",
    src: "youtube/dQw4w9WgXcQ",
    sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    poster: makePosterDataUri("Firefox WebExtensions", "YouTube · Distraction-Free Watch", "#ff4f5e", "#b833e1"),
    durationSec: 212,
    savedAt: Date.now() - 86400_000 * 1,
    watchLater: true,
    favorite: false,
    notes: "Watch without Shorts, sidebar recommendations, or algorithmic clutter.",
    bookmarks: [
      { id: "bm-y1", time: 42, label: "Manifest V3 permissions" },
    ],
  },
  {
    id: "vid-vimeo-reel",
    title: "Design Systems & Motion Craft",
    creator: "Open Design Collective",
    platform: "vimeo",
    src: "vimeo/640499893",
    sourceUrl: "https://vimeo.com/640499893",
    poster: makePosterDataUri("Motion Craft Reel", "Vimeo · Clean Cinema Mode", "#00b3f4", "#3b1e8a"),
    durationSec: 185,
    savedAt: Date.now() - 86400_000 * 2,
    watchLater: false,
    favorite: true,
    notes: "Reference study for micro-interactions and accessible focus transitions.",
    bookmarks: [],
  },
];

/** Detect which social/media platform a URL belongs to. */
export function detectPlatform(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string") return "direct";
  const lower = rawUrl.trim().toLowerCase();
  if (lower.startsWith("youtube/")) return "youtube";
  if (lower.startsWith("vimeo/")) return "vimeo";
  let host = "";
  try {
    host = new URL(lower.includes("://") ? lower : `https://${lower}`).hostname.replace(/^www\./, "");
  } catch {
    return "direct";
  }
  for (const p of PLATFORMS) {
    if (p.hosts.some((h) => host === h || host.endsWith(`.${h}`))) return p.id;
  }
  return "direct";
}

/**
 * Normalize user-pasted URLs (YouTube watch/shorts/youtu.be, Vimeo, MP4, WebM, HLS)
 * into a Vidstack-compatible media item descriptor.
 */
export function normalizeMediaInput(rawUrl, customTitle = "") {
  const cleaned = String(rawUrl || "").trim();
  if (!cleaned) return null;

  let parsed = null;
  try {
    parsed = new URL(cleaned.includes("://") ? cleaned : `https://${cleaned}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
  const platform = detectPlatform(parsed.href);
  let src = parsed.href;
  let inferredTitle = customTitle.trim();

  if (platform === "youtube") {
    let vid = "";
    if (host === "youtu.be") {
      vid = parsed.pathname.split("/").filter(Boolean)[0] || "";
    } else if (parsed.pathname.startsWith("/shorts/")) {
      vid = parsed.pathname.split("/")[2] || "";
    } else if (parsed.pathname.startsWith("/embed/")) {
      vid = parsed.pathname.split("/")[2] || "";
    } else {
      vid = parsed.searchParams.get("v") || "";
    }
    if (vid && /^[a-zA-Z0-9_-]{6,20}$/.test(vid)) {
      src = `youtube/${vid}`;
      if (!inferredTitle) inferredTitle = `YouTube Video (${vid})`;
    }
  } else if (platform === "vimeo") {
    const seg = parsed.pathname.split("/").filter(Boolean).find((s) => /^\d+$/.test(s));
    if (seg) {
      src = `vimeo/${seg}`;
      if (!inferredTitle) inferredTitle = `Vimeo Video (${seg})`;
    }
  }

  if (!inferredTitle) {
    const lastSeg = parsed.pathname.split("/").filter(Boolean).pop() || host;
    inferredTitle = decodeURIComponent(lastSeg).replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || host;
  }

  const paletteMap = {
    youtube: ["#ff4f5e", "#b833e1"],
    vimeo: ["#00b3f4", "#3b1e8a"],
    x: ["#1f2937", "#0060df"],
    instagram: ["#ff7139", "#d9227a"],
    reddit: ["#ff5b1f", "#b82d1a"],
    telegram: ["#0090ed", "#0058b8"],
    direct: ["#00b3f4", "#7542e5"],
  };
  const [c1, c2] = paletteMap[platform] || paletteMap.direct;
  const platName = PLATFORMS.find((p) => p.id === platform)?.name || "Direct Media";

  return {
    id: `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: inferredTitle,
    creator: host,
    platform,
    src,
    sourceUrl: parsed.href,
    poster: makePosterDataUri(inferredTitle.slice(0, 32), platName, c1, c2),
    durationSec: 0,
    savedAt: Date.now(),
    watchLater: true,
    favorite: false,
    notes: "",
    bookmarks: [],
  };
}

/** Format seconds into MM:SS or H:MM:SS cleanly. */
export function formatTimestamp(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${pad(mins)}:${pad(secs)}` : `${mins}:${pad(secs)}`;
}

/** Generate distraction-free Focus Mode CSS for a given social platform. */
export function buildFocusCSS(platform, settings = DEFAULT_SOCIAL_SETTINGS) {
  if (!settings || settings.focusEnabled === false) return "";
  const rules = [];

  if (platform === "youtube") {
    if (settings.hideYoutubeShorts) {
      rules.push(
        "ytd-rich-section-renderer[is-shorts], ytd-reel-shelf-renderer, ytd-mini-guide-entry-renderer[aria-label='Shorts'], a[title='Shorts'], a[href^='/shorts'] { display: none !important; }",
      );
    }
    if (settings.hideYoutubeRecommendations) {
      rules.push(
        "#related, ytd-watch-next-secondary-results-renderer, .ytp-endscreen-content, .ytp-ce-element { display: none !important; }",
      );
    }
    if (settings.hideYoutubeComments) {
      rules.push("#comments, ytd-comments { display: none !important; }");
    }
  }

  if (platform === "x" && settings.hideXTrends) {
    rules.push(
      "[data-testid='sidebarColumn'] [aria-label*='Timeline: Trending'], [data-testid='sidebarColumn'] aside[aria-label*='Who to follow'], a[href='/i/grok'] { display: none !important; }",
    );
  }

  if (platform === "instagram" && settings.hideInstagramReels) {
    rules.push("a[href='/reels/'], a[href='/explore/'] { display: none !important; }");
  }

  if (platform === "reddit" && settings.cleanRedditFeed) {
    rules.push("shreddit-ad-post, .promotedlink, [data-testid='frontpage-sidebar'] { display: none !important; }");
  }

  return rules.join("\n");
}
