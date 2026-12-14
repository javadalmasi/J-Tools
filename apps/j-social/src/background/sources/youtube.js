/**
 * J Social Player — direct YouTube adapter (youtube.com itself, no third-party
 * front-end).
 *
 * Everything is read straight from YouTube's own pages with the browser's
 * cookie jar, so the request looks exactly like the user opening youtube.com:
 *   - watch page: `ytInitialPlayerResponse` (video details + streamingData
 *     formats) and `ytInitialData` (views, likes, description, channel,
 *     related videos).
 *   - results page: `ytInitialData` videoRenderer cards.
 *   - trending feed: `ytInitialData` richItemRenderer cards.
 * When the HTML page is not usable (playability wall), the InnerTube
 * `player`/`next` JSON endpoints are used as a fallback — still youtube.com.
 *
 * Streams are surfaced for the extension's own Shaka player:
 *   - muxed `formats` (MP4) → progressive entries,
 *   - `adaptiveFormats` with plain URLs → a client-built DASH manifest
 *     (see view/player.js — YouTube-like adaptive quality switching),
 *   - `hlsManifestUrl` for live streams,
 *   - `captionTracks` (timedtext, &fmt=vtt) for the CC button.
 */
import { formatDuration, parseViews } from "../../constants.js";
import { request, typedError } from "../net.js";

const BASE = "https://www.youtube.com";
const HL = "&hl=en&persist_hl=1";

/* ----------------------------------------------------------- JSON extraction */

/** Extract and parse a top-level `var NAME = {...};` script island. */
function scriptObject(html, name) {
  const patterns = [
    new RegExp(`var ${name}\\s*=\\s*(\\{.+?\\});`, "s"),
    new RegExp(`window\\["${name}"\\]\\s*=\\s*(\\{.+?\\});`, "s"),
  ];
  for (const re of patterns) {
    const m = re.exec(html);
    if (!m) continue;
    try {
      return JSON.parse(m[1]);
    } catch {
      /* truncated island — try the next pattern */
    }
  }
  return null;
}

/** Deep-collect every `key` renderer object inside a ytInitialData tree. */
function collect(node, key, out = [], limit = 60) {
  if (!node || typeof node !== "object" || out.length >= limit) return out;
  if (Array.isArray(node)) {
    for (const item of node) collect(item, key, out, limit);
    return out;
  }
  for (const [k, v] of Object.entries(node)) {
    if (k === key) out.push(v);
    else collect(v, key, out, limit);
  }
  return out;
}

/** First sub-object of the tree that has `key` as a property. */
function firstOf(node, key) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = firstOf(item, key);
      if (hit) return hit;
    }
    return null;
  }
  if (Object.prototype.hasOwnProperty.call(node, key)) return node[key];
  for (const v of Object.values(node)) {
    const hit = firstOf(v, key);
    if (hit) return hit;
  }
  return null;
}

/** Walk to the first object carrying `prop` itself (e.g. videoPrimaryInfoRenderer). */
function firstHaving(node, prop) {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = firstHaving(item, prop);
      if (hit) return hit;
    }
    return null;
  }
  if (Object.prototype.hasOwnProperty.call(node, prop)) return node;
  for (const v of Object.values(node)) {
    const hit = firstHaving(v, prop);
    if (hit) return hit;
  }
  return null;
}

const runsText = (node) =>
  Array.isArray(node?.runs) ? node.runs.map((r) => r.text).join("") : (node?.simpleText || "");

const thumbOf = (node) => {
  const list = node?.thumbnails || node?.thumbnail?.thumbnails;
  if (!Array.isArray(list) || !list.length) return "";
  return list[list.length - 1].url || "";
};

/** "62,357 views" / "1.2M views" / "62 هزار بازدید" → number (comma thousands kept). */
function ytViews(text) {
  const raw = String(text ?? "").trim().replace(/\s*(?:views?|بازدید|نمایش)\s*$/i, "").trim();
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw)) return parseViews(raw.replace(/,/g, ""));
  return parseViews(raw);
}

/* ------------------------------------------------------------- video parsing */

/** Deep-scan for the like-count accessibility text ("like this video along with N other people"). */
function findLikeCount(node, guard = { stop: false }) {
  if (!node || typeof node !== "object" || guard.stop) return 0;
  if (Array.isArray(node)) {
    for (const item of node) {
      const hit = findLikeCount(item, guard);
      if (hit) return hit;
    }
    return 0;
  }
  for (const [k, v] of Object.entries(node)) {
    if (k === "accessibilityText" && typeof v === "string") {
      const m = /along with ([\d.,]+[KMB]?) other people/i.exec(v) || /^(?:مردن به‌وسیله‌ی|)?([\d.,]+[KMB]?)\s*پسند/.exec(v);
      if (m) {
        guard.stop = true;
        return parseViews(m[1]);
      }
    }
    const hit = findLikeCount(v, guard);
    if (hit) return hit;
  }
  return 0;
}

/** ytInitialData (watch page) → normalized video facts. */
function factsFromData(data) {
  const primary = firstHaving(data, "videoPrimaryInfoRenderer")?.videoPrimaryInfoRenderer;
  const secondary = firstHaving(data, "videoSecondaryInfoRenderer")?.videoSecondaryInfoRenderer;
  const owner = secondary?.owner?.videoOwnerRenderer;
  return {
    views: ytViews(primary?.viewCount?.videoViewCountRenderer?.viewCount?.simpleText || runsText(primary?.viewCount?.videoViewCountRenderer?.viewCount)),
    dateText: primary?.dateText?.simpleText || "",
    likes: findLikeCount(primary?.videoActions) || findLikeCount(data),
    description: secondary?.attributedDescription?.content || "",
    author: {
      name: runsText(owner?.title) || owner?.title?.simpleText || "",
      avatar: thumbOf(owner),
      subs: owner?.subscriberCountText?.simpleText || "",
      url: owner?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl
        ? `${BASE}${owner.navigationEndpoint.browseEndpoint.canonicalBaseUrl}`
        : owner?.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || "",
    },
    related: relatedFromData(data),
  };
}

/** Related videos from the watch page's secondary results (compactVideoRenderer). */
function relatedFromData(data) {
  const out = [];
  const seen = new Set();
  for (const c of collect(data, "compactVideoRenderer", [], 40)) {
    const id = c.videoId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      title: runsText(c.title) || c.title?.simpleText || "",
      poster: thumbOf(c),
      duration: 0,
      durationText: c.lengthText?.simpleText || "",
      views: ytViews(c.shortViewCountText?.simpleText || c.viewCountText?.simpleText || ""),
      author: {
        name: runsText(c.shortBylineText) || c.shortBylineText?.simpleText || "",
        id: c.shortBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || "",
        url: c.shortBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl
          ? `${BASE}${c.shortBylineText.runs[0].navigationEndpoint.browseEndpoint.canonicalBaseUrl}`
          : "",
      },
      publishedText: c.publishedTimeText?.simpleText || "",
    });
    if (out.length >= 24) break;
  }
  return out;
}

/** playerResponse → normalized page payload. */
function videoFromPlayerResponse(pr, facts) {
  const v = pr?.videoDetails || {};
  const mf = pr?.microformat?.playerMicroformatRenderer || {};
  const related = facts ? facts.related : [];
  return {
    src: "youtube",
    id: v.videoId || "",
    title: v.title || mf.title?.simpleText || "",
    descriptionHtml: v.shortDescription || (facts?.description ?? "") || "",
    views: Number(v.viewCount) || (facts?.views ?? 0),
    likes: facts?.likes ?? 0,
    duration: Number(v.lengthSeconds) || Number(mf.lengthSeconds) || 0,
    durationText: v.lengthSeconds ? formatDuration(v.lengthSeconds, "en") : "",
    published: 0,
    publishedISO: String(mf.publishDate || "").slice(0, 10),
    publishedText: facts?.dateText || "",
    live: v.isLiveContent === true || Boolean(pr?.streamingData?.hlsManifestUrl),
    poster: thumbOf(mf.thumbnail) || `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
    tags: Array.isArray(v.keywords) ? v.keywords.slice(0, 24) : [],
    genre: v.category || mf.category || "",
    comments: 0,
    author: facts?.author?.name
      ? facts.author
      : {
        name: v.author || "",
        id: v.channelId || "",
        avatar: "",
        subs: "",
        url: v.channelId ? `${BASE}/channel/${v.channelId}` : "",
        verified: false,
      },
    related,
    via: "html",
    origin: BASE,
  };
}

/** streamingData → streams payload for the own player. */
function streamsFromStreamingData(sd, id, playerResponse = null) {
  const out = {
    kind: "embed",
    hls: "",
    dash: "",
    progressive: [],
    adaptive: [],
    qualities: [],
    defaultQuality: null,
    audioOnly: "",
    captions: [],
    embed: `${BASE}/embed/${id}`,
    backend: BASE,
  };
  if (!sd) return out;
  if (sd.hlsManifestUrl) out.hls = sd.hlsManifestUrl;
  if (sd.dashManifestUrl) out.dash = sd.dashManifestUrl;
  for (const f of sd.formats || []) {
    if (f?.url && (f.mimeType || "").includes("mp4")) {
      out.progressive.push({ label: f.qualityLabel || `itag ${f.itag}`, height: f.height || 0, url: f.url, itag: f.itag });
    }
  }
  for (const f of sd.adaptiveFormats || []) {
    if (!f?.url) continue; // ciphered streams need the player JS — skip
    out.adaptive.push({
      itag: f.itag,
      mime: (f.mimeType || "").split(";")[0],
      codecs: /codecs="?([^"]*)"?/.exec(f.mimeType || "")?.[1] || "",
      width: f.width || 0,
      height: f.height || 0,
      fps: f.fps || 0,
      bitrate: f.bitrate || 0,
      audioChannels: f.audioChannels || 0,
      url: f.url,
      initRange: f.initRange ? { start: Number(f.initRange.start), end: Number(f.initRange.end) } : null,
      indexRange: f.indexRange ? { start: Number(f.indexRange.start), end: Number(f.indexRange.end) } : null,
    });
  }
  const heights = new Set();
  for (const a of out.adaptive) {
    if (a.height && !a.audioChannels) heights.add(a.height);
  }
  out.qualities = [...heights]
    .sort((a, b) => b - a)
    .map((h) => ({ label: `${h}p`, height: h }));
  out.kind = out.hls ? "hls" : out.adaptive.length ? "adaptive-dash" : out.progressive.length ? "progressive" : "embed";
  const tracks = playerResponse?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
  out.captions = tracks
    .filter((c) => c?.baseUrl)
    .map((c) => ({
      lang: c.languageCode || c.vssId || "",
      name: runsText(c.name) || c.name?.simpleText || c.vssId || "",
      url: `${c.baseUrl}${c.baseUrl.includes("?") ? "&" : "?"}fmt=vtt`,
    }))
    .slice(0, 8);
  return out;
}

const playerResponseOf = (html) => scriptObject(html, "ytInitialPlayerResponse");
const dataOf = (html) => scriptObject(html, "ytInitialData");

/* --------------------------------------------------------------- innertube */

const INNERTUBE_KEY = "AIzaSyAO_FJ2SlqU8Q4STEHLRCil_L_YvRXtD0Q";
const INNERTUBE_CTX = { client: { clientName: "WEB", clientVersion: "2.20240401.00.00", hl: "en" } };

async function innertube(path, body, options = {}) {
  const res = await fetch(`${BASE}/youtubei/v1/${path}?key=${INNERTUBE_KEY}&prettyPrint=false`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ context: INNERTUBE_CTX, ...body }),
    signal: AbortSignal.timeout(Math.max(12000, options.timeoutMs || 15000)),
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw typedError("bad-json", `youtube.com ${path} returned unusable data`);
  }
}

/* ----------------------------------------------------------- public: video */

/**
 * One video, read directly from youtube.com.
 * @returns {Promise<{data: object, streams: object}>}
 */
export async function getYouTubeVideo(id, options = {}) {
  const page = await request(`${BASE}/watch?v=${encodeURIComponent(id)}${HL}`, options);
  if (page.body.kind === "challenge") throw typedError("challenge", "youtube.com challenged the request");
  const html = page.body.kind === "html" ? page.body.html : "";
  const pr = html ? playerResponseOf(html) : null;
  const data = html ? dataOf(html) : null;
  const status = pr?.playabilityStatus?.status;

  if (pr?.videoDetails?.videoId && (status === "OK" || status === "LIVE_STREAMABLE")) {
    const facts = data ? factsFromData(data) : null;
    return {
      data: videoFromPlayerResponse(pr, facts),
      streams: streamsFromStreamingData(pr.streamingData, pr.videoDetails.videoId, pr),
    };
  }

  // HTML page not usable (bot wall / consent) — InnerTube player, still youtube.com.
  const player = await innertube("player", { videoId: id, contentCheckOk: true, racyCheckOk: true }, options);
  const pstatus = player?.playabilityStatus?.status;
  if (player?.videoDetails?.videoId && (pstatus === "OK" || pstatus === "LIVE_STREAMABLE")) {
    let facts = null;
    try {
      const next = await innertube("next", { videoId: id }, options);
      facts = factsFromData(next);
    } catch {
      facts = null;
    }
    return {
      data: { ...videoFromPlayerResponse(player, facts), via: "api" },
      streams: streamsFromStreamingData(player.streamingData, player.videoDetails.videoId, player),
    };
  }
  if (pstatus === "ERROR" || /not have video|unavailable/i.test(String(player?.playabilityStatus?.reason || ""))) {
    throw typedError("not-found", "video unavailable on youtube.com");
  }
  if (page.status === 404) throw typedError("not-found", "video not found");
  throw typedError("challenge", `youtube.com did not serve this video (${pstatus || status || "NO_DATA"})`);
}

/* ---------------------------------------------------------- public: search */

/** Search results straight from youtube.com/results (server-rendered cards). */
export async function searchYouTube(query, options = {}) {
  const page = await request(`${BASE}/results?search_query=${encodeURIComponent(query)}${HL}`, options);
  if (page.body.kind === "challenge") throw typedError("challenge", "youtube.com challenged the search");
  const html = page.body.kind === "html" ? page.body.html : "";
  const data = html ? dataOf(html) : null;
  const out = [];
  const seen = new Set();
  for (const v of collect(data, "videoRenderer", [], 60)) {
    const id = v.videoId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      title: runsText(v.title),
      poster: thumbOf(v),
      duration: 0,
      durationText: v.lengthText?.simpleText || "",
      views: ytViews(v.viewCountText?.simpleText || ""),
      author: {
        name: runsText(v.ownerText) || v.ownerText?.runs?.[0]?.text || "",
        id: v.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || "",
        url: v.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl
          ? `${BASE}${v.ownerText.runs[0].navigationEndpoint.browseEndpoint.canonicalBaseUrl}`
          : "",
      },
      publishedText: v.publishedTimeText?.simpleText || "",
      description: String(runsText(v.detailedMetadataSnippets?.[0]?.snippetText)).slice(0, 220),
    });
    if (out.length >= 30) break;
  }
  if (!out.length) {
    // inner fallback — still youtube.com
    const j = await innertube("search", { query }, options);
    for (const v of collect(j, "videoRenderer", [], 60)) {
      const id = v.videoId;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        title: runsText(v.title),
        poster: thumbOf(v),
        duration: 0,
        durationText: v.lengthText?.simpleText || "",
        views: ytViews(v.viewCountText?.simpleText || ""),
        author: { name: runsText(v.ownerText), id: v.ownerText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || "", url: "" },
        publishedText: v.publishedTimeText?.simpleText || "",
        description: "",
      });
      if (out.length >= 30) break;
    }
  }
  if (!out.length) throw typedError("bad-json", "youtube.com search returned no videos");
  return out;
}

/* -------------------------------------------------------- public: trending */

/** Trending feed from youtube.com/feed/trending (server-rendered in a cookied browser). */
export async function trendingYouTube(options = {}) {
  const page = await request(`${BASE}/feed/trending${HL}`, options);
  if (page.body.kind === "challenge") throw typedError("challenge", "youtube.com challenged the trending feed");
  const html = page.body.kind === "html" ? page.body.html : "";
  const data = html ? dataOf(html) : null;
  let out = [];
  const seen = new Set();
  for (const v of collect(data, "videoRenderer", [], 60)) {
    const id = v.videoId;
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      title: runsText(v.title),
      poster: thumbOf(v),
      duration: 0,
      durationText: v.lengthText?.simpleText || "",
      views: ytViews(v.viewCountText?.simpleText || ""),
      author: { name: runsText(v.ownerText), id: "", url: "" },
      publishedText: v.publishedTimeText?.simpleText || "",
    });
    if (out.length >= 40) break;
  }
  if (!out.length) {
    // HTML shell (fresh profile) — InnerTube browse, still youtube.com
    const j = await innertube("browse", { browseId: "FEtrending" }, options);
    for (const v of collect(j, "videoRenderer", [], 60)) {
      const id = v.videoId;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        title: runsText(v.title),
        poster: thumbOf(v),
        duration: 0,
        durationText: v.lengthText?.simpleText || "",
        views: ytViews(v.viewCountText?.simpleText || ""),
        author: { name: runsText(v.ownerText), id: "", url: "" },
        publishedText: v.publishedTimeText?.simpleText || "",
      });
      if (out.length >= 40) break;
    }
  }
  if (!out.length) throw typedError("bad-json", "youtube.com trending returned no videos");
  return out;
}
