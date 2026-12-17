/**
 * J Social Smart Link Interception & Loop Protection:
 *  - Intercepts user clicks on supported video links across tabs and opens them in Vidstack Studio
 *  - Honors global `interceptEnabled` + per-domain `interceptDomains` overrides
 *  - Excludes non-video pages (/channel, /user, /playlist, /settings, #hash, auth pages)
 *  - Excludes direct downloads (`download` attr, dl=1, /download/) & modifier clicks (Ctrl/Cmd/Shift/Alt/middle-click)
 *  - Enforces infinite-loop prevention via `jsocial_bypass=1` param & Studio origin check
 */
import { defaultRegistry } from "./adapters/registry.js";

const NON_VIDEO_PATH_RE = /^\/(?:channel|c|user|@[^/]+|playlist|playlists|feed|explore|shorts\/?$|search|results|settings|account|login|signup|about|help|terms|privacy|tag|category|categories)(?:\/|$)/i;
const DIRECT_DOWNLOAD_RE = /(?:\/download\/|[?&](?:dl|download)=1(?:&|$))/i;

export function buildBypassUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl));
    u.searchParams.set("jsocial_bypass", "1");
    return u.href;
  } catch {
    return String(rawUrl || "");
  }
}

export function isDomainInterceptEnabled(hostname, settings = {}) {
  if (!settings || settings.interceptEnabled === false) return false;
  const host = String(hostname || "").replace(/^www\./, "").toLowerCase();
  const map = settings.interceptDomains || {};
  if (Object.prototype.hasOwnProperty.call(map, host)) {
    return Boolean(map[host]);
  }
  for (const [k, val] of Object.entries(map)) {
    const clean = String(k).replace(/^www\./, "").toLowerCase();
    if (host === clean || host.endsWith(`.${clean}`)) return Boolean(val);
  }
  return true;
}

/**
 * Pure decision helper determining whether clicking a link should redirect to J Social Studio.
 */
export function shouldInterceptVideoLink({
  href = "",
  currentPageUrl = "",
  settings = {},
  hasDownloadAttr = false,
  targetAttr = "",
  ctrlKey = false,
  metaKey = false,
  shiftKey = false,
  altKey = false,
  button = 0,
  registry = defaultRegistry,
} = {}) {
  // Never steal modified clicks / middle-clicks / explicit downloads
  if (ctrlKey || metaKey || shiftKey || altKey || Number(button) !== 0) {
    return { intercept: false, reason: "modifier-click", sourceId: null, url: "" };
  }
  if (hasDownloadAttr) {
    return { intercept: false, reason: "download-attr", sourceId: null, url: "" };
  }

  const raw = String(href || "").trim();
  if (!raw || raw.startsWith("#") || /^(?:javascript|mailto|tel|blob|data):/i.test(raw)) {
    return { intercept: false, reason: "non-http", sourceId: null, url: "" };
  }

  // Never intercept links clicked inside Studio or explicit extension URLs
  if (String(currentPageUrl || "").includes("/studio/") || String(currentPageUrl || "").startsWith("moz-extension://")) {
    return { intercept: false, reason: "inside-studio", sourceId: null, url: "" };
  }

  let parsed;
  try {
    parsed = new URL(raw, /^https?:\/\//i.test(currentPageUrl) ? currentPageUrl : "https://example.com");
  } catch {
    return { intercept: false, reason: "invalid-url", sourceId: null, url: "" };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { intercept: false, reason: "non-http", sourceId: null, url: "" };
  }

  // Loop guard: explicit "Open on original site" bypass flag
  if (parsed.searchParams.get("jsocial_bypass") === "1") {
    return { intercept: false, reason: "bypass-flag", sourceId: null, url: parsed.href };
  }

  if (DIRECT_DOWNLOAD_RE.test(parsed.pathname + parsed.search)) {
    return { intercept: false, reason: "download-link", sourceId: null, url: parsed.href };
  }

  const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
  if (!isDomainInterceptEnabled(host, settings)) {
    return { intercept: false, reason: "disabled-for-domain", sourceId: null, url: parsed.href };
  }

  if (NON_VIDEO_PATH_RE.test(parsed.pathname)) {
    return { intercept: false, reason: "non-video-page", sourceId: null, url: parsed.href };
  }

  const adapter = registry.matchUrl(parsed.href);
  if (!adapter || adapter.id === "direct") {
    return { intercept: false, reason: "unsupported-source", sourceId: null, url: parsed.href };
  }

  const videoId = adapter.extractVideoId?.(parsed.href) || "";
  if (!videoId) {
    return { intercept: false, reason: "no-video-id", sourceId: adapter.id, url: parsed.href };
  }

  return {
    intercept: true,
    reason: "matched-video-link",
    sourceId: adapter.id,
    videoId,
    url: parsed.href,
    targetAttr,
  };
}
