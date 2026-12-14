/**
 * J Social Player — shared constants.
 *
 * Eight sources. "youtube" is read directly from youtube.com with the
 * browser's own cookie jar (watch/results/trending pages + the InnerTube
 * JSON endpoints as fallback); every other source is a direct service with
 * its own public page/API. All adapters normalize to the same card/page/
 * stream shapes consumed by the view layer.
 */

export const KEYS = {
  settings: "jsocial.settings",
  state: "jsocial.state",
  cache: "jsocial.cache",
  library: "jsocial.library",
};

export const SOURCES = ["youtube", "aparat", "namasha", "tamasha", "jabeh", "ifilo", "cafevdo", "varzesh3"];

/** Display names + colors per source (view badges, options). */
export const SOURCE_META = {
  youtube: { fa: "یوتیوب", en: "YouTube", color: "#ff0033" },
  aparat: { fa: "آپارات", en: "Aparat", color: "#ed145b" },
  namasha: { fa: "نماشا", en: "Namasha", color: "#0f9d58" },
  tamasha: { fa: "تماشا", en: "Tamasha", color: "#e91e63" },
  jabeh: { fa: "جعبه", en: "Jabeh", color: "#673ab7" },
  ifilo: { fa: "فیلو", en: "ifilo", color: "#00acc1" },
  cafevdo: { fa: "کافه ویدیو", en: "CafeVDo", color: "#f57c00" },
  varzesh3: { fa: "ورزش سه", en: "Varzesh3", color: "#1565c0" },
};

export const DEFAULT_SETTINGS = {
  lang: "fa",
  theme: "system",
  badge: true,
  enabled: true,
  redirectYouTube: true,
  redirectAparat: true,
  keepTime: true,
  autoplay: false,
  requestTimeout: 8000, // ms
  cacheTTL: 360, // minutes (6h) for video pages
  /* v1.1 */
  sources: { youtube: true, aparat: true, namasha: true, tamasha: true, jabeh: true, ifilo: true, cafevdo: true, varzesh3: true },
  redirectSites: { namasha: true, tamasha: true, jabeh: true, ifilo: true, cafevdo: true, varzesh3: true },
  challengeSolver: true, // auto-open a hidden tab to pass consent/bot walls
  playerMode: "native", // "native" (own Shaka player) | "embed"
  crossSource: true, // search & suggestions across all sources
};

/* --------------------------------------------------------------- formatting */

const YT_ID = "[A-Za-z0-9_-]{11}";
const APARAT_ID = "[A-Za-z0-9]{4,12}";

/**
 * Extract a playable video reference from a YouTube URL.
 * @param {string} raw
 * @returns {{id: string, t?: number, via: string} | null}
 */
export function matchYouTubeURL(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  const path = url.pathname;

  // youtu.be/<id>
  if (host === "youtu.be") {
    const m = new RegExp(`^/(${YT_ID})(?:[/?#]|$)`).exec(path);
    if (m) return { id: m[1], t: parseTimeParam(url.searchParams.get("t")), via: "youtu.be" };
    return null;
  }

  if (!host.endsWith("youtube.com")) return null;
  if (host === "music.youtube.com") return null; // different product, leave it alone

  // /watch?v=<id>
  if (path === "/watch" || path === "/watch/") {
    const id = url.searchParams.get("v");
    if (id && new RegExp(`^${YT_ID}$`).test(id)) {
      return { id, t: parseTimeParam(url.searchParams.get("t")), via: "watch" };
    }
    return null;
  }
  // /shorts/<id>, /live/<id>, /e/<id>
  const m = new RegExp(`^/(?:shorts|live|e)/(${YT_ID})(?:[/?#]|$)`).exec(path);
  if (m) return { id: m[1], t: parseTimeParam(url.searchParams.get("t")), via: path.split("/")[1] };
  return null;
}

/**
 * Extract a playable video reference from an Aparat URL.
 * @param {string} raw
 * @returns {{id: string, via: string} | null}
 */
export function matchAparatURL(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (!host.endsWith("aparat.com")) return null;
  const path = url.pathname;
  // /v/<hash> — canonical share link (extra path segments allowed)
  const m = new RegExp(`^/v/(${APARAT_ID})(?:[/?#]|$)`).exec(path);
  if (m) return { id: m[1], via: "v" };
  return null;
}

/**
 * Generic /v/{id} matcher shared by namasha / tamasha / jabeh / ifilo.
 * @param {string} raw @param {string} hostSuffix @param {number} [min] @param {number} [max]
 */
export function matchVHashURL(raw, hostSuffix, min = 4, max = 12) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (!host.endsWith(hostSuffix)) return null;
  const m = new RegExp(`^/v/([A-Za-z0-9]{${min},${max}})(?:[/?#]|$)`).exec(url.pathname);
  if (m) return { id: m[1], via: "v" };
  return null;
}

/** CafeVDo — cafevdo.ir / cafevdo.zarebin.ir /video/{slug}/ */
export function matchCafeVdoURL(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (host !== "cafevdo.ir" && !host.endsWith("cafevdo.zarebin.ir") && host !== "www.cafevdo.ir") return null;
  const m = /^\/video\/([A-Za-z0-9_-]{2,24})(?:\/|$)/.exec(url.pathname);
  if (m) return { id: m[1], via: "video" };
  return null;
}

/** Varzesh3 — video.varzesh3.ir/video/{id}/{slug?} */
export function matchVarzesh3URL(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (!host.endsWith("varzesh3.ir")) return null;
  const m = /^\/video\/(\d{3,12})(?:\/|$)/.exec(url.pathname);
  if (m) return { id: m[1], via: "video" };
  return null;
}

/** Map of source id → matcher, used by the router. */
export const URL_MATCHERS = {
  youtube: matchYouTubeURL,
  aparat: matchAparatURL,
  namasha: (raw) => matchVHashURL(raw, "namasha.com"),
  tamasha: (raw) => matchVHashURL(raw, "tamasha.com", 4, 10),
  jabeh: (raw) => matchVHashURL(raw, "jabeh.com", 4, 10),
  ifilo: (raw) => matchVHashURL(raw, "ifilo.net", 4, 12),
  cafevdo: matchCafeVdoURL,
  varzesh3: matchVarzesh3URL,
};

/**
 * Parse a YouTube `t` parameter into seconds ("90", "1m30s", "01:30").
 * @param {string|null} value
 * @returns {number|undefined}
 */
export function parseTimeParam(value) {
  if (value === null || value === undefined || value === "") return undefined;
  const raw = String(value).trim();
  if (/^\d+$/.test(raw)) return Number(raw);
  let m = /^(\d+):(\d{1,2})(?::(\d{1,2}))?$/.exec(raw);
  if (m) {
    if (m[3] !== undefined) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    return Number(m[1]) * 60 + Number(m[2]);
  }
  m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw.toLowerCase());
  if (m && (m[1] || m[2] || m[3])) {
    return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
  }
  return undefined;
}

/* --------------------------------------------------------------- formatting */

/**
 * Parse a human view count into a number ("864", "1.1K", "5.9 هزار",
 * "1.2M", "3٫4 میلیون").
 * @param {string|number} value
 * @returns {number}
 */
export function parseViews(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  const raw = String(value ?? "").replace(/[٫,]/g, ".").trim();
  const faScale = { هزار: 1e3, میلیون: 1e6, میلیون: 1e6, میلیارد: 1e9 };
  let m = /^([\d.]+)\s*(هزار|میلیون|میلیارد|میلیون)$/i.exec(raw);
  if (m) return Math.round(Number(m[1]) * faScale[m[2]]);
  m = /^([\d.]+)\s*([KkMm]| هزار| میلیون| میلیارد)?\s*(views?|بازدید)?$/.exec(raw);
  if (m) {
    const n = Number(m[1]);
    if (!Number.isFinite(n)) return 0;
    const unit = (m[2] || "").trim();
    if (/^[Kk]$/.test(unit)) return Math.round(n * 1e3);
    if (/^[Mm]$/.test(unit)) return Math.round(n * 1e6);
    if (unit in faScale) return Math.round(n * faScale[unit]);
    return Math.round(n);
  }
  return 0;
}

/**
 * Compact view count for display, YouTube style.
 * @param {number} n
 * @param {"fa"|"en"} lang
 */
export function compactViews(n, lang = "fa") {
  const value = Number(n) || 0;
  const fmt = (x, unit) => (lang === "fa" ? `${x}${unit}` : `${x}${unit}`);
  if (value >= 1e9) return fmt(trim(value / 1e9), lang === "fa" ? " میلیارد" : "B");
  if (value >= 1e6) return fmt(trim(value / 1e6), lang === "fa" ? " میلیون" : "M");
  if (value >= 1e3) return fmt(trim(value / 1e3), lang === "fa" ? " هزار" : "K");
  return String(value);
}

function trim(x) {
  const s = x >= 100 ? x.toFixed(0) : x >= 10 ? x.toFixed(1) : x.toFixed(1);
  return String(Number(s));
}

/** "PT4M24S" / 264 → "4:24" */
export function formatDuration(seconds, lang = "fa") {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (x) => String(x).padStart(2, "0");
  const text = h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
  if (lang !== "fa") return text;
  return text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
}

/** ISO-8601 duration "PT4M24S" → seconds (0 when unknown). */
export function parseISODuration(iso) {
  if (typeof iso !== "string" || !iso.startsWith("PT")) return 0;
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso) || [];
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

/* ------------------------------------------------------------------ helpers */

/** Normalize an instance origin ("inv.nadeko.net" → "https://inv.nadeko.net"). */
export function normalizeOrigin(raw) {
  let value = String(raw || "").trim().replace(/\/+$/, "");
  if (!value) return "";
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  try {
    const url = new URL(value);
    if (!url.hostname.includes(".")) return "";
    return url.origin;
  } catch {
    return "";
  }
}

/** Make a possibly instance-relative URL absolute. */
export function absolutize(base, raw) {
  const value = String(raw || "");
  if (!value) return "";
  if (/^(https?:|data:|blob:)/i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  try {
    return new URL(value, base).href;
  } catch {
    return value;
  }
}

/** Health snapshot reasons → i18n keys (used by popup/options). */
export const HEALTH_KEYS = {
  ok: "health.ok",
  challenge: "health.challenge",
  timeout: "health.timeout",
  network: "health.network",
  api: "health.api",
  unknown: "health.unknown",
};

/** Aparat embed URL (same URL the player page itself uses). */
export function aparatEmbed(hash) {
  return `https://www.aparat.com/video/video/embed/videohash/${hash}/vt/frame`;
}

/* ------------------------------------------------------- text relevance */

/**
 * Normalize text for matching: strip Persian/Arabic diacritics, unify Yeh/Kaf,
 * lowercase latin, drop punctuation.
 */
export function normalizeText(text) {
  return String(text || "")
    .replace(/[\u064B-\u0652\u0670\u0640]/g, "")
    .replace(/\u06CC/g, "ی")
    .replace(/\u064A/g, "ی")
    .replace(/\u06A9/g, "ک")
    .replace(/\u0643/g, "ک")
    .replace(/[\u200c\u200f\u200e]/g, " ")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * Relevance of a result title to a query (0..1): token overlap with
 * subsequence bonus. Used to order merged multi-source search results.
 */
export function textRelevance(query, title) {
  const q = normalizeText(query);
  const t = normalizeText(title);
  if (!q || !t) return 0;
  if (q === t) return 1;
  const qTokens = q.split(/\s+/).filter((x) => x.length > 1);
  if (!qTokens.length) return 0;
  let score = 0;
  for (const token of qTokens) {
    if (t.includes(token)) score += 1;
    else {
      // partial: token prefix appears (e.g. "فوتبال" in "فوتبالی")
      const stem = token.slice(0, Math.max(3, token.length - 2));
      if (stem.length > 2 && t.includes(stem)) score += 0.6;
    }
  }
  let s = score / qTokens.length;
  if (t.startsWith(q)) s += 0.15;
  return Math.max(0, Math.min(1, s));
}
