/**
 * Pure J Social domain logic:
 *  - Social & video platform detection (YouTube, Aparat, Namasha, iFilo, CafeVido, Tamasha, Varzesh3 Video, Vimeo, X, Instagram, Reddit, Telegram, Direct)
 *  - High-resolution thumbnail selection + offline-resilient SVG poster fallback
 *  - Media URL normalization for Vidstack Player & clean embed mode
 *  - Title-driven cross-platform video suggestions
 *  - Distraction-free Focus CSS generation
 */

import { DEFAULT_INVIDIOUS_INSTANCES } from "./invidious.js";
import { DEFAULT_SOURCE_CONFIGS } from "./adapters/registry.js";

export const PLATFORMS = [
  { id: "youtube", name: "YouTube", hosts: ["youtube.com", "youtu.be", "youtube-nocookie.com"] },
  { id: "aparat", name: "Aparat", hosts: ["aparat.com"] },
  { id: "namasha", name: "Namasha", hosts: ["namasha.com"] },
  { id: "ifilo", name: "iFilo", hosts: ["ifilo.net"] },
  { id: "cafevideo", name: "CafeVDO", hosts: ["cafevdo.zarebin.ir", "cafevdo.ir", "cafevdo.com", "cafevido.com", "cafevideo.ir"] },
  { id: "tamasha", name: "Tamasha", hosts: ["tamasha.com"] },
  { id: "jabeh", name: "Jabeh", hosts: ["jabeh.com"] },
  { id: "varzesh3video", name: "Varzesh3 Video", hosts: ["video.varzesh3.ir", "video.varzesh3.com", "varzesh3.ir", "varzesh3.com"] },
  { id: "vimeo", name: "Vimeo", hosts: ["vimeo.com", "player.vimeo.com"] },
  { id: "x", name: "X / Twitter", hosts: ["x.com", "twitter.com"] },
  { id: "instagram", name: "Instagram", hosts: ["instagram.com"] },
  { id: "reddit", name: "Reddit", hosts: ["reddit.com"] },
  { id: "telegram", name: "Telegram Web", hosts: ["web.telegram.org"] },
  { id: "direct", name: "Direct Media", hosts: [] },
];

export const VIDEO_SUGGESTION_PLATFORMS = [
  "youtube",
  "aparat",
  "vimeo",
  "ifilo",
  "namasha",
  "tamasha",
  "jabeh",
  "cafevideo",
  "varzesh3video",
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
  privatePlayback: true,
  interceptEnabled: true,
  interceptDomains: {},
  crossPlatformSuggestions: true,
  retryMaxRetries: 2,
  retryDelayMs: 450,
  requestTimeoutMs: 6000,
  invidiousInstances: DEFAULT_INVIDIOUS_INSTANCES,
  sourceConfigs: DEFAULT_SOURCE_CONFIGS,
};

export function makePosterDataUri(title, subtitle, startHex = "#ff4f5e", endHex = "#7542e5") {
  const esc = (s) =>
    String(s || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${startHex}"/>
      <stop offset="100%" stop-color="${endHex}"/>
    </linearGradient>
    <radialGradient id="gl" cx="25%" cy="20%" r="75%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.24"/>
      <stop offset="100%" stop-color="#000000" stop-opacity="0.32"/>
    </radialGradient>
  </defs>
  <rect width="1280" height="720" fill="url(#bg)"/>
  <rect width="1280" height="720" fill="url(#gl)"/>
  <circle cx="1040" cy="168" r="220" fill="#ffffff" fill-opacity="0.08"/>
  <circle cx="192" cy="592" r="260" fill="#000000" fill-opacity="0.16"/>
  <g transform="translate(84, 464)">
    <text x="0" y="0" fill="#ffffff" fill-opacity="0.86" font-family="Vazirmatn,system-ui,-apple-system,sans-serif" font-size="34" font-weight="600">${esc(subtitle)}</text>
    <text x="0" y="72" fill="#ffffff" font-family="Vazirmatn,system-ui,-apple-system,sans-serif" font-size="56" font-weight="700">${esc(title)}</text>
  </g>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const PLATFORM_PALETTES = {
  youtube: ["#ff4f5e", "#b833e1"],
  aparat: ["#ed145b", "#9b114d"],
  namasha: ["#0077ff", "#1e3a8a"],
  ifilo: ["#059669", "#0f766e"],
  cafevideo: ["#f97316", "#b91c1c"],
  tamasha: ["#7c3aed", "#4338ca"],
  jabeh: ["#0ea5e9", "#0369a1"],
  varzesh3video: ["#15803d", "#064e3b"],
  vimeo: ["#00b3f4", "#3b1e8a"],
  x: ["#1f2937", "#0060df"],
  instagram: ["#ff7139", "#d9227a"],
  reddit: ["#ff5b1f", "#b82d1a"],
  telegram: ["#0090ed", "#0058b8"],
  direct: ["#00b3f4", "#7542e5"],
};

export function getHighResThumbnailUrl(platform, videoId, remotePoster = "") {
  if (remotePoster && /^https?:\/\//i.test(remotePoster)) return remotePoster;
  if (platform === "youtube" && videoId) {
    return `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`;
  }
  return "";
}

export const SEED_MEDIA_LIBRARY = [
  {
    id: "vid-sprite-fight",
    title: "Sprite Fight — Open Movie (720p)",
    creator: "Blender Studio · Vidstack Showcase",
    platform: "direct",
    src: "https://files.vidstack.io/sprite-fight/720p.mp4",
    sourceUrl: "https://files.vidstack.io/sprite-fight/720p.mp4",
    embedUrl: "",
    poster: makePosterDataUri("Sprite Fight", "Blender Open Movie · 720p MP4", "#ff7139", "#7542e5"),
    posterFallback: makePosterDataUri("Sprite Fight", "Blender Open Movie · 720p MP4", "#ff7139", "#7542e5"),
    durationSec: 634,
    savedAt: Date.now() - 3600_000 * 2,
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
    id: "vid-aparat-webext",
    title: "آموزش طراحی افزونه فایرفاکس و رابط مدرن وب",
    creator: "کانال توسعه‌دهندگان وب · آپارات",
    platform: "aparat",
    src: "https://www.aparat.com/v/jtools8",
    sourceUrl: "https://www.aparat.com/v/jtools8",
    embedUrl: "https://www.aparat.com/video/video/embed/videohash/jtools8/vt/frame",
    poster: makePosterDataUri("آموزش افزونه فایرفاکس", "Aparat · HD Stream", "#ed145b", "#9b114d"),
    posterFallback: makePosterDataUri("آموزش افزونه فایرفاکس", "Aparat · HD Stream", "#ed145b", "#9b114d"),
    durationSec: 842,
    savedAt: Date.now() - 3600_000 * 5,
    watchLater: true,
    favorite: true,
    notes: "پخش تمیز ویدیوهای آموزشی آپارات بدون تبلیغات و پیشنهادهای حواس‌پرت‌کن.",
    bookmarks: [
      { id: "bm-a1", time: 65, label: "ساختار Manifest V3" },
    ],
  },
  {
    id: "vid-namasha-ui",
    title: "مستند طراحی رابط کاربری و سیستم رنگ Firefox Dark Mode",
    creator: "استودیو طراحی · نماشا",
    platform: "namasha",
    src: "https://www.namasha.com/v/UiDesign24",
    sourceUrl: "https://www.namasha.com/v/UiDesign24",
    embedUrl: "https://www.namasha.com/embed/UiDesign24",
    poster: makePosterDataUri("طراحی رابط کاربری فایرفاکس", "Namasha · HD", "#0077ff", "#1e3a8a"),
    posterFallback: makePosterDataUri("طراحی رابط کاربری فایرفاکس", "Namasha · HD", "#0077ff", "#1e3a8a"),
    durationSec: 515,
    savedAt: Date.now() - 3600_000 * 9,
    watchLater: true,
    favorite: false,
    notes: "",
    bookmarks: [],
  },
  {
    id: "vid-ifilo-stream",
    title: "بررسی پلیر ویدیویی Vidstack و استریم HLS",
    creator: "آکادمی وب · آی‌فیلو",
    platform: "ifilo",
    src: "https://ifilo.net/v/VidstackHLS",
    sourceUrl: "https://ifilo.net/v/VidstackHLS",
    embedUrl: "https://ifilo.net/embed/VidstackHLS",
    poster: makePosterDataUri("پلیر Vidstack و استریم HLS", "iFilo · Full HD", "#059669", "#0f766e"),
    posterFallback: makePosterDataUri("پلیر Vidstack و استریم HLS", "iFilo · Full HD", "#059669", "#0f766e"),
    durationSec: 430,
    savedAt: Date.now() - 3600_000 * 12,
    watchLater: false,
    favorite: false,
    notes: "",
    bookmarks: [],
  },
  {
    id: "vid-cafevido-oss",
    title: "معرفی ابزارهای متن‌باز و طراحی افزونه مرورگر",
    creator: "کافه‌ویدیو تکنولوژی",
    platform: "cafevideo",
    src: "https://www.cafevido.com/v/OpenTools99",
    sourceUrl: "https://www.cafevido.com/v/OpenTools99",
    embedUrl: "https://www.cafevido.com/embed/OpenTools99",
    poster: makePosterDataUri("ابزارهای متن‌باز مرورگر", "CafeVido · HD", "#f97316", "#b91c1c"),
    posterFallback: makePosterDataUri("ابزارهای متن‌باز مرورگر", "CafeVido · HD", "#f97316", "#b91c1c"),
    durationSec: 390,
    savedAt: Date.now() - 3600_000 * 16,
    watchLater: false,
    favorite: false,
    notes: "",
    bookmarks: [],
  },
  {
    id: "vid-tamasha-bun",
    title: "برنامه‌نویسی سریع وب با TypeScript و Bun",
    creator: "تک‌تایم · تماشا",
    platform: "tamasha",
    src: "https://tamasha.com/v/BunTS2026",
    sourceUrl: "https://tamasha.com/v/BunTS2026",
    embedUrl: "https://tamasha.com/embed/BunTS2026",
    poster: makePosterDataUri("TypeScript & Bun Runtime", "Tamasha · 1080p", "#7c3aed", "#4338ca"),
    posterFallback: makePosterDataUri("TypeScript & Bun Runtime", "Tamasha · 1080p", "#7c3aed", "#4338ca"),
    durationSec: 685,
    savedAt: Date.now() - 3600_000 * 20,
    watchLater: true,
    favorite: false,
    notes: "",
    bookmarks: [],
  },
  {
    id: "vid-varzesh3-highlights",
    title: "خلاصه و تحلیل تاکتیکی فوتبال اروپا — کیفیت بالا",
    creator: "ویدیو ورزش ۳",
    platform: "varzesh3video",
    src: "https://video.varzesh3.com/video/318940",
    sourceUrl: "https://video.varzesh3.com/video/318940",
    embedUrl: "https://video.varzesh3.com/embed/318940",
    poster: makePosterDataUri("تحلیل تاکتیکی فوتبال", "Varzesh3 Video · HD", "#15803d", "#064e3b"),
    posterFallback: makePosterDataUri("تحلیل تاکتیکی فوتبال", "Varzesh3 Video · HD", "#15803d", "#064e3b"),
    durationSec: 472,
    savedAt: Date.now() - 3600_000 * 24,
    watchLater: false,
    favorite: true,
    notes: "",
    bookmarks: [],
  },
  {
    id: "vid-yt-firefox-dev",
    title: "Building Modern WebExtensions in Firefox",
    creator: "Mozilla Developer Channel",
    platform: "youtube",
    src: "youtube/dQw4w9WgXcQ",
    sourceUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    embedUrl: "",
    poster: "https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg",
    posterFallback: makePosterDataUri("Firefox WebExtensions", "YouTube · Distraction-Free Watch", "#ff4f5e", "#b833e1"),
    durationSec: 212,
    savedAt: Date.now() - 86400_000 * 1,
    watchLater: true,
    favorite: false,
    notes: "Watch without Shorts, sidebar recommendations, or algorithmic clutter.",
    bookmarks: [{ id: "bm-y1", time: 42, label: "Manifest V3 permissions" }],
  },
  {
    id: "vid-vimeo-reel",
    title: "Design Systems & Motion Craft",
    creator: "Open Design Collective",
    platform: "vimeo",
    src: "vimeo/640499893",
    sourceUrl: "https://vimeo.com/640499893",
    embedUrl: "",
    poster: makePosterDataUri("Motion Craft Reel", "Vimeo · Clean Cinema Mode", "#00b3f4", "#3b1e8a"),
    posterFallback: makePosterDataUri("Motion Craft Reel", "Vimeo · Clean Cinema Mode", "#00b3f4", "#3b1e8a"),
    durationSec: 185,
    savedAt: Date.now() - 86400_000 * 2,
    watchLater: false,
    favorite: true,
    notes: "Reference study for micro-interactions and accessible focus transitions.",
    bookmarks: [],
  },
  {
    id: "vid-mdn-flower",
    title: "Blooming Flower Macro (CC0 Sample)",
    creator: "Mozilla MDN Web Docs",
    platform: "direct",
    src: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
    sourceUrl: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
    embedUrl: "",
    poster: makePosterDataUri("Blooming Flower", "Mozilla MDN · CC0 Direct MP4", "#008787", "#0060df"),
    posterFallback: makePosterDataUri("Blooming Flower", "Mozilla MDN · CC0 Direct MP4", "#008787", "#0060df"),
    durationSec: 5,
    savedAt: Date.now() - 3600_000 * 30,
    watchLater: false,
    favorite: false,
    notes: "Compact CC0 sample clip hosted by Mozilla MDN for instant loop and speed testing.",
    bookmarks: [{ id: "bm-f1", time: 1, label: "Petal focus" }],
  },
];

/** Curated cross-platform suggestion pool so every named platform participates in title-matching. */
export const CROSS_PLATFORM_CATALOG = [
  {
    id: "sug-aparat-1",
    platform: "aparat",
    title: "معماری مدرن وب و ساخت پلیر Vidstack در فایرفاکس",
    creator: "آپارات · جامعه وب",
    sourceUrl: "https://www.aparat.com/v/webdev26",
    embedUrl: "https://www.aparat.com/video/video/embed/videohash/webdev26/vt/frame",
    durationSec: 710,
  },
  {
    id: "sug-namasha-1",
    platform: "namasha",
    title: "طراحی سیستم‌های مدرن و انیمیشن‌های Open Movie Blender",
    creator: "نماشا · استودیو موشن",
    sourceUrl: "https://www.namasha.com/v/motion88",
    embedUrl: "https://www.namasha.com/embed/motion88",
    durationSec: 540,
  },
  {
    id: "sug-ifilo-1",
    platform: "ifilo",
    title: "آموزش ساخت افزونه WebExtensions و Dark Mode برای فایرفاکس",
    creator: "آی‌فیلو · برنامه‌نویسی",
    sourceUrl: "https://ifilo.net/v/ffext91",
    embedUrl: "https://ifilo.net/embed/ffext91",
    durationSec: 615,
  },
  {
    id: "sug-cafevido-1",
    platform: "cafevideo",
    title: "نقد و بررسی فیلم کوتاه Sprite Fight و جلوه‌های ویژه 720p",
    creator: "کافه‌ویدیو · سینما",
    sourceUrl: "https://www.cafevido.com/v/sprite720",
    embedUrl: "https://www.cafevido.com/embed/sprite720",
    durationSec: 495,
  },
  {
    id: "sug-tamasha-1",
    platform: "tamasha",
    title: "Design Systems & Modern TypeScript Workflow",
    creator: "تماشا · تک",
    sourceUrl: "https://tamasha.com/v/designSys",
    embedUrl: "https://tamasha.com/embed/designSys",
    durationSec: 460,
  },
  {
    id: "sug-varzesh3-1",
    platform: "varzesh3video",
    title: "خلاصه بازی و تحلیل تاکتیکی فوتبال با کیفیت HD",
    creator: "ویدیو ورزش ۳",
    sourceUrl: "https://video.varzesh3.com/video/319102",
    embedUrl: "https://video.varzesh3.com/embed/319102",
    durationSec: 528,
  },
  {
    id: "sug-yt-1",
    platform: "youtube",
    title: "Vidstack Player & HLS Open Movie Streaming Architecture",
    creator: "YouTube · Web Engineering",
    sourceUrl: "https://www.youtube.com/watch?v=M7lc1UVf-VE",
    src: "youtube/M7lc1UVf-VE",
    poster: "https://i.ytimg.com/vi/M7lc1UVf-VE/maxresdefault.jpg",
    durationSec: 410,
  },
  {
    id: "sug-jabeh-1",
    platform: "jabeh",
    title: "آموزش جامع طراحی سیستم‌های مدرن وب و Vidstack Player",
    creator: "جبهه · فناوری",
    sourceUrl: "https://jabeh.com/v/vidstack99",
    embedUrl: "https://jabeh.com/embed/vidstack99",
    durationSec: 488,
  },
  {
    id: "sug-vimeo-1",
    platform: "vimeo",
    title: "Blender Open Movie Lighting & Motion Design Showcase",
    creator: "Vimeo · Design Showcase",
    sourceUrl: "https://vimeo.com/76979871",
    src: "vimeo/76979871",
    durationSec: 300,
  },
].map((item) => {
  const platName = PLATFORMS.find((p) => p.id === item.platform)?.name || item.platform;
  const [c1, c2] = PLATFORM_PALETTES[item.platform] || PLATFORM_PALETTES.direct;
  const fallback = makePosterDataUri(item.title.slice(0, 34), platName, c1, c2);
  return {
    ...item,
    sourceId: item.platform,
    src: item.src || item.sourceUrl,
    poster: item.poster || fallback,
    posterFallback: fallback,
  };
});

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

function extractIranianVideoId(parsed, platform) {
  const segs = parsed.pathname.split("/").filter(Boolean);
  if (platform === "aparat") {
    const idx = segs.findIndex((s) => s === "v" || s === "videohash");
    if (idx >= 0 && segs[idx + 1]) return segs[idx + 1];
    return segs[0] || "";
  }
  if (platform === "namasha" || platform === "ifilo" || platform === "tamasha" || platform === "jabeh") {
    const idx = segs.findIndex((s) => s === "v" || s === "video" || s === "watch" || s === "embed");
    if (idx >= 0 && segs[idx + 1]) return segs[idx + 1];
    return segs[segs.length - 1] || "";
  }
  if (platform === "cafevideo") {
    const idx = segs.findIndex((s) => s === "v" || s === "video" || s === "watch" || s === "embed");
    if (idx >= 0 && segs[idx + 1]) return segs[idx + 1];
    return parsed.searchParams.get("v") || parsed.searchParams.get("id") || segs[segs.length - 1] || "";
  }
  if (platform === "varzesh3video") {
    const idx = segs.findIndex((s) => s === "video" || s === "watch" || s === "embed");
    if (idx >= 0 && segs[idx + 1]) return segs[idx + 1];
    return segs.find((s) => /^\d+$/.test(s)) || segs[segs.length - 1] || "";
  }
  return "";
}

function buildEmbedUrl(platform, vid, host) {
  if (!vid) return "";
  switch (platform) {
    case "aparat":
      return `https://www.aparat.com/video/video/embed/videohash/${encodeURIComponent(vid)}/vt/frame`;
    case "namasha":
      return `https://www.namasha.com/embed/${encodeURIComponent(vid)}`;
    case "ifilo":
      return `https://ifilo.net/embed/${encodeURIComponent(vid)}`;
    case "jabeh":
      return `https://jabeh.com/embed/${encodeURIComponent(vid)}`;
    case "cafevideo": {
      const targetHost = host.includes("cafevideo.ir")
        ? "cafevideo.ir"
        : host.includes("cafevdo.com")
          ? "www.cafevdo.com"
          : host.includes("cafevdo.ir")
            ? "cafevdo.ir"
            : "cafevdo.zarebin.ir";
      return `https://${targetHost}/embed/${encodeURIComponent(vid)}`;
    }
    case "tamasha":
      return `https://tamasha.com/embed/${encodeURIComponent(vid)}`;
    case "varzesh3video": {
      const targetHost = host.includes("varzesh3.com") ? "video.varzesh3.com" : "video.varzesh3.ir";
      return `https://${targetHost}/embed/${encodeURIComponent(vid)}`;
    }
    default:
      return "";
  }
}

/**
 * Normalize user-pasted URLs across YouTube, Vimeo, MP4/WebM/HLS, and Iranian platforms
 * (Aparat, Namasha, iFilo, Jabeh, CafeVDO, Tamasha, Varzesh3 Video).
 */
export function normalizeMediaInput(rawUrl, customTitle = "", extra = {}) {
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
  let src = extra.streamUrl || parsed.href;
  let embedUrl = extra.embedUrl || "";
  let videoId = "";
  let inferredTitle = String(customTitle || extra.title || "").trim();

  if (platform === "youtube") {
    if (host === "youtu.be") {
      videoId = parsed.pathname.split("/").filter(Boolean)[0] || "";
    } else if (parsed.pathname.startsWith("/shorts/") || parsed.pathname.startsWith("/embed/") || parsed.pathname.startsWith("/live/")) {
      videoId = parsed.pathname.split("/")[2] || "";
    } else {
      videoId = parsed.searchParams.get("v") || "";
    }
    if (videoId && /^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
      src = `youtube/${videoId}`;
      embedUrl = embedUrl || `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?rel=0`;
      if (!inferredTitle) inferredTitle = `YouTube Video (${videoId})`;
    }
  } else if (platform === "vimeo") {
    videoId = parsed.pathname.split("/").filter(Boolean).find((s) => /^\d+$/.test(s)) || "";
    if (videoId) {
      src = `vimeo/${videoId}`;
      embedUrl = embedUrl || `https://player.vimeo.com/video/${videoId}?dnt=1`;
      if (!inferredTitle) inferredTitle = `Vimeo Video (${videoId})`;
    }
  } else if (["aparat", "namasha", "ifilo", "jabeh", "cafevideo", "tamasha", "varzesh3video"].includes(platform)) {
    videoId = extractIranianVideoId(parsed, platform);
    if (!embedUrl && videoId) embedUrl = buildEmbedUrl(platform, videoId, host);
    const platName = PLATFORMS.find((p) => p.id === platform)?.name || platform;
    if (!inferredTitle && videoId) inferredTitle = `${platName} Video (${videoId})`;
  }

  if (!inferredTitle) {
    const lastSeg = parsed.pathname.split("/").filter(Boolean).pop() || host;
    inferredTitle = decodeURIComponent(lastSeg).replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || host;
  }

  const [c1, c2] = PLATFORM_PALETTES[platform] || PLATFORM_PALETTES.direct;
  const platName = PLATFORMS.find((p) => p.id === platform)?.name || "Direct Media";
  const posterFallback = makePosterDataUri(inferredTitle.slice(0, 34), platName, c1, c2);
  const poster = getHighResThumbnailUrl(platform, videoId, extra.poster || "") || posterFallback;

  return {
    id: `vid-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: inferredTitle,
    creator: extra.creator || host,
    platform,
    videoId,
    src,
    sourceUrl: parsed.href,
    embedUrl,
    poster,
    posterFallback,
    durationSec: Number(extra.durationSec || 0),
    savedAt: Date.now(),
    watchLater: true,
    favorite: false,
    notes: "",
    bookmarks: [],
  };
}

/** Tokenize English & Persian title words for cross-platform matching. */
export function tokenizeTitle(text) {
  const stop = new Set(["the", "and", "for", "with", "from", "into", "video", "hd", "mp4", "و", "در", "با", "به", "از", "برای", "این"]);
  return Array.from(
    new Set(
      String(text || "")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]+/gu, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 2 && !stop.has(w)),
    ),
  );
}

/**
 * Generate title-driven suggestions across ALL named video platforms.
 */
export function computeRelatedSuggestions(activeItem, library = [], externalCandidates = [], limit = 8) {
  const activeTokens = new Set(tokenizeTitle(`${activeItem?.title || ""} ${activeItem?.creator || ""}`));
  const seen = new Set();
  const pool = [];

  for (const cand of [...(externalCandidates || []), ...(library || []), ...CROSS_PLATFORM_CATALOG]) {
    if (!cand || cand.id === activeItem?.id || cand.sourceUrl === activeItem?.sourceUrl) continue;
    const key = cand.sourceUrl || cand.src || cand.id;
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const candTokens = tokenizeTitle(`${cand.title || ""} ${cand.creator || ""}`);
    let overlap = 0;
    for (const tok of candTokens) {
      if (activeTokens.has(tok)) overlap += 3;
      else {
        for (const aTok of activeTokens) {
          if (aTok.length >= 3 && (tok.includes(aTok) || aTok.includes(tok))) {
            overlap += 1.5;
            break;
          }
        }
      }
    }
    const crossSiteBonus = cand.platform && cand.platform !== activeItem?.platform ? 1.25 : 0.4;
    const remoteBonus = cand.fromRemote ? 2.5 : 0;
    pool.push({
      ...cand,
      _score: overlap + crossSiteBonus + remoteBonus,
    });
  }

  pool.sort((a, b) => b._score - a._score);

  // Pick a diverse spread covering multiple platforms first
  const selected = [];
  const usedPlatforms = new Set();
  for (const item of pool) {
    if (selected.length >= limit) break;
    if (!usedPlatforms.has(item.platform)) {
      usedPlatforms.add(item.platform);
      selected.push(item);
    }
  }
  for (const item of pool) {
    if (selected.length >= limit) break;
    if (!selected.includes(item)) selected.push(item);
  }
  return selected.map(({ _score, ...rest }) => rest);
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

/** Generate distraction-free Focus Mode CSS for social & video platforms. */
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

  if (platform === "aparat" && settings.hideYoutubeRecommendations) {
    rules.push(".related-videos, [data-test-id='related-videos'], .ads-wrapper { display: none !important; }");
  }

  if ((platform === "namasha" || platform === "ifilo" || platform === "cafevideo" || platform === "tamasha" || platform === "jabeh" || platform === "varzesh3video") && settings.hideYoutubeRecommendations) {
    rules.push(".ad-banner, .promo-banner, aside.related-list { display: none !important; }");
  }

  return rules.join("\n");
}
