/**
 * J Social Base Adapter Contract & Shared Extraction Primitives:
 * Every video source (YouTube, Vimeo, Aparat, Namasha, iFilo, Tamasha, Jabeh, CafeVDO, Varzesh3, Direct)
 * implements this unified contract so search, metadata extraction, direct stream probing,
 * recommendations, playback planning, and health checks stay completely modular.
 */
import {
  ErrorKind,
  SourceError,
  classifyError,
  fetchWithTimeout,
  retryWithBackoff,
} from "../resilience.js";
import { buildIsolatedFetchOptions, EphemeralCookieJar } from "../privacy.js";
import { detectAccessChallenge } from "../invidious.js";

export function decodeHtmlEntities(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .trim();
}

export function extractMetaTag(html, key) {
  const escKey = String(key).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${escKey}["'][^>]+content=["']([^"']+)["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escKey}["']`, "i");
  return decodeHtmlEntities(re1.exec(html)?.[1] || re2.exec(html)?.[1] || "");
}

export function extractJsonLdObjects(html) {
  const out = [];
  const re = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    try {
      const parsed = JSON.parse(m[1].trim());
      if (Array.isArray(parsed)) out.push(...parsed);
      else if (parsed && typeof parsed === "object") out.push(parsed);
    } catch {
      // ignore malformed ld+json
    }
  }
  return out;
}

export function parseIsoDuration(iso) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(String(iso || "").trim());
  if (!m) return 0;
  return (Number(m[1] || 0) * 3600) + (Number(m[2] || 0) * 60) + Number(m[3] || 0);
}

/**
 * Extract direct MP4/WebM/HLS/DASH URLs embedded in HTML/JSON payloads safely via regex (no eval).
 */
export function extractMediaStreamsFromHtml(html, baseUrl = "") {
  const found = [];
  const seen = new Set();

  const addCandidate = (rawUrl, hintLabel = "") => {
    if (!rawUrl || typeof rawUrl !== "string") return;
    let cleaned = rawUrl
      .replace(/\\u002F/gi, "/")
      .replace(/\\\//g, "/")
      .replace(/&amp;/g, "&")
      .trim();
    if (!cleaned || cleaned.startsWith("data:") || cleaned.startsWith("blob:")) return;
    if (cleaned.startsWith("//")) cleaned = `https:${cleaned}`;
    else if (cleaned.startsWith("/") && baseUrl) {
      try {
        cleaned = new URL(cleaned, baseUrl).href;
      } catch {
        return;
      }
    }
    if (!/^https?:\/\//i.test(cleaned)) return;
    if (seen.has(cleaned)) return;
    seen.add(cleaned);

    const lower = cleaned.toLowerCase();
    let type = "";
    let format = "mp4";
    if (/\.m3u8(\?|$)/i.test(lower) || lower.includes("playlist.m3u8")) {
      type = "application/x-mpegurl";
      format = "hls";
    } else if (/\.mpd(\?|$)/i.test(lower)) {
      type = "application/dash+xml";
      format = "dash";
    } else if (/\.webm(\?|$)/i.test(lower)) {
      type = "video/webm";
      format = "webm";
    } else if (/\.mp4(\?|$)/i.test(lower) || lower.includes("mime=video/mp4") || lower.includes("/mp4")) {
      type = "video/mp4";
      format = "mp4";
    } else {
      return;
    }

    const qMatch = /([2347]\d{2}|1080|1440|2160)p/i.exec(`${hintLabel} ${cleaned}`);
    const height = qMatch ? Number(qMatch[1]) : 0;
    found.push({
      src: cleaned,
      type,
      format,
      height,
      width: height ? Math.round((height * 16) / 9) : 0,
      qualityLabel: height ? `${height}p` : format.toUpperCase(),
    });
  };

  // JSON-LD VideoObject contentUrl / embedUrl
  for (const ld of extractJsonLdObjects(html)) {
    const graph = Array.isArray(ld["@graph"]) ? ld["@graph"] : [ld];
    for (const node of graph) {
      if (!node || typeof node !== "object") continue;
      if (node.contentUrl) addCandidate(node.contentUrl, node.videoQuality || "");
      if (Array.isArray(node.encoding)) {
        for (const enc of node.encoding) addCandidate(enc?.contentUrl, enc?.encodingFormat || "");
      }
    }
  }

  // <video> / <source> tags
  const sourceRe = /<(?:video|source)[^>]+src=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = sourceRe.exec(html))) {
    addCandidate(m[1], m[0]);
  }

  // Meta og:video / twitter:player:stream
  for (const key of ["og:video:secure_url", "og:video:url", "og:video", "twitter:player:stream"]) {
    addCandidate(extractMetaTag(html, key), key);
  }

  // JSON config strings containing mp4 / m3u8 / mpd URLs
  const jsonUrlRe = /(?:https?:\\?\/\\?\/|https?:\/\/)[^"'\s<>\\]+\.(?:mp4|m3u8|mpd|webm)(?:\?[^"'\s<>\\]*)?/gi;
  while ((m = jsonUrlRe.exec(html))) {
    addCandidate(m[0]);
  }

  // Prefer progressive MP4/WebM sorted by highest resolution first, then HLS/DASH
  const rank = { mp4: 0, webm: 1, hls: 2, dash: 3 };
  return found.sort((a, b) => {
    const ra = rank[a.format] ?? 9;
    const rb = rank[b.format] ?? 9;
    if (ra !== rb) return ra - rb;
    return (b.height || 0) - (a.height || 0);
  });
}

export function extractCommonMetadataFromHtml(html, url = "") {
  const title =
    extractMetaTag(html, "og:title") ||
    extractMetaTag(html, "twitter:title") ||
    decodeHtmlEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] || "");
  const poster =
    extractMetaTag(html, "og:image") ||
    extractMetaTag(html, "twitter:image") ||
    extractMetaTag(html, "thumbnail") ||
    "";
  const description =
    extractMetaTag(html, "og:description") ||
    extractMetaTag(html, "description") ||
    "";
  let durationSec = 0;
  let creator = extractMetaTag(html, "author") || extractMetaTag(html, "og:site_name") || "";

  for (const ld of extractJsonLdObjects(html)) {
    const graph = Array.isArray(ld["@graph"]) ? ld["@graph"] : [ld];
    for (const node of graph) {
      if (node?.duration && !durationSec) durationSec = parseIsoDuration(node.duration);
      if (node?.author?.name && !creator) creator = decodeHtmlEntities(node.author.name);
      if (typeof node?.author === "string" && !creator) creator = decodeHtmlEntities(node.author);
    }
  }
  if (!durationSec) {
    const durMeta = extractMetaTag(html, "video:duration");
    if (durMeta && /^\d+$/.test(durMeta)) durationSec = Number(durMeta);
  }

  return {
    title: title.slice(0, 180),
    poster: poster.startsWith("//") ? `https:${poster}` : poster,
    description: description.slice(0, 600),
    durationSec,
    creator,
    sourceUrl: url,
  };
}

/** Perform an isolated HTTP GET (JSON or Text) wrapped in resilience RetryPolicy + RateLimiter + HealthMonitor. */
export async function executeSourceRequest(sourceId, url, ctx = {}, parseAs = "text") {
  const fetchImpl = ctx.fetchImpl || globalThis.fetch;
  const timeoutMs = Number(ctx.timeoutMs ?? 6000);
  const jar = ctx.ephemeralJar || new EphemeralCookieJar();

  const runAttempt = async () => {
    const started = Date.now();
    const targetHost = new URL(url).host;
    const init = buildIsolatedFetchOptions(
      {
        method: "GET",
        headers: ctx.headers || {},
        ephemeralJar: jar,
        targetHost,
        signal: ctx.signal,
      },
      ctx.privacySettings || { privatePlayback: true },
    );

    const res = await fetchWithTimeout(url, init, timeoutMs, fetchImpl);
    const latencyMs = Date.now() - started;
    const headers = {};
    try {
      res.headers?.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
    } catch {
      // ignore
    }

    const body = await res.text();
    const challenge = detectAccessChallenge({
      status: res.status,
      headers,
      contentType: headers["content-type"] || "",
      body,
    });

    if (challenge.detected) {
      throw new SourceError(`${sourceId}: ${challenge.reason}`, {
        kind: ErrorKind.CHALLENGE,
        status: res.status,
        retryable: false,
        sourceId,
      });
    }

    if (!res.ok) {
      throw classifyError(new Error(`${sourceId} returned HTTP ${res.status}`), res.status);
    }

    if (parseAs === "json") {
      try {
        return { data: JSON.parse(body), latencyMs, headers, finalUrl: res.url || url };
      } catch (err) {
        throw new SourceError(`${sourceId} returned invalid JSON`, {
          kind: ErrorKind.EXTRACT_FAIL,
          status: res.status,
          retryable: false,
          sourceId,
          cause: err,
        });
      }
    }
    return { data: body, latencyMs, headers, finalUrl: res.url || url };
  };

  const startedAt = Date.now();
  try {
    const exec = () =>
      retryWithBackoff(runAttempt, {
        maxRetries: ctx.maxRetries ?? 2,
        retryDelayMs: ctx.retryDelayMs ?? 450,
        signal: ctx.signal,
      });

    const { value } = ctx.rateLimiter
      ? await ctx.rateLimiter.schedule(sourceId, exec, ctx.signal)
      : await exec();

    ctx.healthMonitor?.recordSuccess(sourceId, value.latencyMs);
    return value;
  } catch (rawErr) {
    const err = classifyError(rawErr);
    ctx.healthMonitor?.recordFailure(sourceId, err, Date.now() - startedAt);
    throw err;
  }
}

/**
 * Standard Playback Plan builder:
 *  - Mode "direct" (MP4/WebM), "hls" (.m3u8), "dash" (.mpd) for Vidstack Player
 *  - Explicit "embed-fallback" when direct streams are unavailable or restricted
 */
export function buildStandardPlaybackPlan({
  sourceId,
  videoId = "",
  sourceUrl = "",
  title = "",
  creator = "",
  poster = "",
  durationSec = 0,
  streams = [],
  hlsUrl = "",
  dashUrl = "",
  subtitles = [],
  embedUrl = "",
  vidstackSrc = "",
  fallbackReason = "",
  expiresAt = 0,
}) {
  const mp4s = (streams || []).filter((s) => s?.src && (s.format === "mp4" || s.format === "webm" || /mp4|webm/i.test(s.type || "")));
  const hlsList = (streams || []).filter((s) => s?.src && (s.format === "hls" || /mpegurl/i.test(s.type || "")));
  const dashList = (streams || []).filter((s) => s?.src && (s.format === "dash" || /dash\+xml/i.test(s.type || "")));

  let mode = "embed-fallback";
  let playSrc = "";
  let mimeType = "";
  let sources = [];

  if (mp4s.length > 0) {
    mode = "direct";
    playSrc = mp4s[0].src;
    mimeType = mp4s[0].type || "video/mp4";
    sources = mp4s;
  } else if (hlsUrl || hlsList.length > 0) {
    mode = "hls";
    playSrc = hlsUrl || hlsList[0].src;
    mimeType = "application/x-mpegurl";
    sources = [{ src: playSrc, type: mimeType, qualityLabel: "HLS Adaptive" }];
  } else if (dashUrl || dashList.length > 0) {
    mode = "dash";
    playSrc = dashUrl || dashList[0].src;
    mimeType = "application/dash+xml";
    sources = [{ src: playSrc, type: mimeType, qualityLabel: "DASH Adaptive" }];
  } else if (vidstackSrc) {
    mode = "embed-fallback";
    playSrc = vidstackSrc;
  }

  return {
    sourceId,
    videoId,
    sourceUrl,
    title,
    creator,
    poster,
    durationSec: Number(durationSec) || 0,
    mode, // "direct" | "hls" | "dash" | "embed-fallback"
    src: playSrc,
    type: mimeType,
    sources,
    subtitles: Array.isArray(subtitles) ? subtitles : [],
    embedUrl,
    fallbackReason:
      mode === "embed-fallback"
        ? fallbackReason || "Direct media stream URL could not be extracted; clean embed/original-site playback is ready."
        : "",
    expiresAt: expiresAt || 0,
    resolvedAt: Date.now(),
  };
}
