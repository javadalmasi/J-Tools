/**
 * J Social Player — Aparat data layer.
 *
 * Aparat has an API and the extension reads it through the browser so
 * WAF/cookie challenges pass. Endpoints verified against the live site:
 *   1. GET https://www.aparat.com/api/v0/videos/{hash}?pr=1&mf=1&referer=direct
 *      — the exact call the video page itself makes (also carries
 *        file_link_all / hls for the extension's own player).
 *   2. GET https://www.aparat.com/api/v0/videos/{hash}/recommendations
 *      — similar videos (the page's own "پیشنهاد" list).
 *   3. GET https://www.aparat.com/api/v0/search/mix/{query}
 *      — the search page's own XHR (Video items with posters + streams).
 *   4. GET https://www.aparat.com/etc/api/video/videohash/{hash}
 *      — legacy JSON endpoint, kept as a fallback.
 * Playback uses Aparat's official embed (frame_src when provided) or the
 * direct hls/file links in the extension's own player.
 */
import { absolutize, parseViews, formatDuration, aparatEmbed } from "../../constants.js";
import { requestJSON, typedError } from "../net.js";

const BASE = "https://www.aparat.com";

/* ------------------------------------------------------------- normalization */

/** "2026-12-10 19:29:58" → ISO-ish string the view layer can format. */
function isoFromSdateReal(value) {
  if (typeof value !== "string") return "";
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(value);
  return m ? `${m[1]}T${m[2]}:00` : "";
}

function toNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Channel object from v0 (`{data:{...}}`) → flat author. */
function authorFromChannel(channel, ownerUsername) {
  const c = channel && channel.data ? channel.data : null;
  if (c && (c.username || c.name)) {
    return {
      name: c.displayName || c.name || c.username,
      handle: c.username || ownerUsername || "",
      avatar: c.avatar || "",
      url: c.username ? `${BASE}/${c.username.replace(/^\//, "")}` : "",
      subs: (c.follower_cnt || "").trim(),
      verified: false,
    };
  }
  return null;
}

/** v0 `file_link_all` + `hls` → streams payload for the own player. */
export function streamsFromV0(data, hash) {
  const out = { kind: "embed", hls: "", dash: "", progressive: [], qualities: [], defaultQuality: null, audioOnly: "", embed: data.frame_src || aparatEmbed(hash), backend: BASE };
  const hlsRaw = data.hls_link || data.hls || "";
  const hlsUrl = typeof hlsRaw === "string" ? hlsRaw : (hlsRaw && hlsRaw.link) || "";
  if (hlsUrl) {
    out.hls = hlsUrl;
    out.kind = "hls";
  }
  const all = Array.isArray(data.file_link_all) ? data.file_link_all : [];
  for (const item of all) {
    const url = Array.isArray(item.urls) && item.urls[0];
    if (!url) continue;
    const height = parseInt(String(item.profile || ""), 10) || 0;
    out.progressive.push({ label: item.profile || item.text || "", height, url });
  }
  if (!out.progressive.length && data.file_link) {
    out.progressive.push({ label: "auto", height: 0, url: data.file_link });
  }
  out.progressive.sort((a, b) => b.height - a.height);
  if (!out.hls && out.progressive.length) out.kind = "progressive";
  out.qualities = out.progressive;
  return out;
}

/** /api/v0/videos/{hash} → normalized page payload. */
export function normalizeV0(data, { via = "v0" } = {}) {
  const ch = authorFromChannel(data.Channel, data.owner_username);
  const author =
    ch ||
    {
      name: data.sender_name || data.owner_username || "",
      handle: data.owner_username || data.username || "",
      avatar: data.profilePhoto || "",
      url: data.owner_username ? `${BASE}/${data.owner_username}` : "",
      subs: "",
      verified: false,
    };
  const duration = toNumber(data.duration);
  const publishedISO = isoFromSdateReal(data.sdate_real);
  return {
    src: "aparat",
    id: data.uid,
    title: data.title || "",
    descriptionHtml: data.description || "",
    views: toNumber(data.visit_cnt_non_formatted) || parseViews(data.visit_cnt),
    likes: toNumber(data.like_cnt_non_formatted),
    duration,
    durationText: formatDuration(duration, "en"),
    published: 0,
    publishedISO,
    publishedText: data.sdate || data.date_exact || "",
    live: false,
    poster: data.big_poster || data.medium_poster || data.small_poster || "",
    tags: Array.isArray(data.tags_fa) && data.tags_fa.length ? data.tags_fa : Array.isArray(data.tags) ? data.tags : [],
    genre: data.category && data.category.name ? data.category.name : "",
    comments: toNumber(data.comment_cnt_non_formatted) || toNumber(data.comment_cnt),
    author,
    official: data.official === "yes" || data.official === true,
    embed: data.frame_src || aparatEmbed(data.uid),
    via,
    origin: BASE,
  };
}

/** Legacy /etc/api/video/videohash/{hash} → normalized page payload. */
export function normalizeLegacy(video) {
  const duration = toNumber(video.duration);
  return {
    src: "aparat",
    id: video.uid,
    title: video.title || "",
    descriptionHtml: video.description || "",
    views: toNumber(video.visit_cnt) || parseViews(video.visit_cnt),
    likes: toNumber(video.like_cnt),
    duration,
    durationText: formatDuration(duration, "en"),
    published: 0,
    publishedISO: "",
    publishedText: video.sdate || "",
    live: false,
    poster: video.big_poster || video.small_poster || "",
    tags: Array.isArray(video.tags) ? video.tags : [],
    genre: video.cat_name || "",
    comments: 0,
    author: {
      name: video.sender_name || video.username || "",
      handle: video.username || "",
      avatar: video.profilePhoto || "",
      url: video.username ? `${BASE}/${video.username}` : "",
      subs: "",
      verified: false,
    },
    official: video.official === "yes",
    embed: video.frame || aparatEmbed(video.uid),
    via: "legacy",
    origin: BASE,
  };
}

/** recommendations.video_recom item → related card. */
export function normalizeRecom(r) {
  const duration = toNumber(r.duration);
  const publishedISO = isoFromSdateReal(r.sdate_rss);
  return {
    id: r.uid,
    title: r.title || "",
    poster: r.medium_poster || r.big_poster || r.small_poster || "",
    duration,
    durationText: formatDuration(duration, "en"),
    views: toNumber(r.visit_cnt_int) || parseViews(r.visit_cnt),
    author: {
      name: r.sender_name || r.username || "",
      id: r.userid || "",
      handle: r.username || "",
      avatar: r.profilePhoto || "",
      url: r.username ? `${BASE}/${r.username}` : "",
    },
    publishedISO,
    publishedText: r.sdate_timediff ? relativeFromSeconds(Number(r.sdate_timediff)) : "",
  };
}

function relativeFromSeconds(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return "";
  if (sec < 3600) return `${Math.max(1, Math.round(sec / 60))} دقیقه پیش`;
  if (sec < 86400) return `${Math.round(sec / 3600)} ساعت پیش`;
  if (sec < 2592000) return `${Math.round(sec / 86400)} روز پیش`;
  if (sec < 31536000) return `${Math.round(sec / 2592000)} ماه پیش`;
  return `${Math.round(sec / 31536000)} سال پیش`;
}

/** /api/v0/search/mix Video item → search card. */
export function normalizeSearchVideo(v) {
  const duration = toNumber(v.duration);
  return {
    id: v.uid,
    title: v.title || "",
    poster: v.big_poster || v.medium_poster || v.small_poster || "",
    duration,
    durationText: formatDuration(duration, "en"),
    views: toNumber(v.visit_cnt_int) || parseViews(v.visit_cnt),
    author: {
      name: v.sender_name || v.username || "",
      id: v.userid || "",
      handle: v.username || "",
      avatar: v.profilePhoto || "",
      url: v.username ? `${BASE}/${v.username}` : "",
    },
    publishedISO: isoFromSdateReal(v.sdate_rss),
    publishedText: v.sdate || "",
    description: String(v.description || "").slice(0, 220),
  };
}

/** search/mix payload → array of Video cards. */
export function extractSearchMix(json) {
  const blocks = json && Array.isArray(json.data) ? json.data : [];
  for (const block of blocks) {
    const items = block?.mixV2?.data;
    if (Array.isArray(items)) {
      return items.filter((x) => x && x.type === "Video" && x.data && x.data.uid).map((x) => normalizeSearchVideo(x.data));
    }
  }
  return [];
}

/* ------------------------------------------------------------- public calls */

/**
 * Fetch one Aparat video (v0 API first, legacy as fallback).
 * @returns {Promise<{data: object, streams: object}>}
 * @throws {{code: 'not-found'|'challenge'|'network', message: string}}
 */
export async function getAparatVideo(hash, { timeoutMs = 8000, fetchImpl = fetch, solverOptions = {} } = {}) {
  try {
    const v0 = await requestJSON(`${BASE}/api/v0/videos/${encodeURIComponent(hash)}?pr=1&mf=1&referer=direct`, { timeoutMs, fetchImpl, ...solverOptions });
    if (v0 && v0.data && v0.data.uid) {
      return {
        data: normalizeV0(v0.data, { via: "v0" }),
        streams: streamsFromV0(v0.data, hash),
      };
    }
  } catch (err) {
    if (err.code === "not-found") throw typedError("not-found", "aparat video not found");
    if (err.code === "challenge") throw err;
    /* other failures fall through to the legacy API */
  }
  const legacy = await requestJSON(`${BASE}/etc/api/video/videohash/${encodeURIComponent(hash)}`, { timeoutMs, fetchImpl, ...solverOptions });
  if (legacy && legacy.video && legacy.video.uid) {
    const data = normalizeLegacy(legacy.video);
    return {
      data,
      streams: { kind: "embed", hls: "", dash: "", progressive: [], qualities: [], defaultQuality: null, audioOnly: "", embed: data.embed, backend: BASE },
    };
  }
  throw typedError("bad-json", "aparat returned unusable data");
}

/** Similar videos for an Aparat hash ([] when unavailable — never fatal). */
export async function getAparatRelated(hash, { timeoutMs = 8000, fetchImpl = fetch, solverOptions = {} } = {}) {
  const json = await requestJSON(`${BASE}/api/v0/videos/${encodeURIComponent(hash)}/recommendations`, { timeoutMs, fetchImpl, ...solverOptions });
  if (json && json.data && Array.isArray(json.data.video_recom)) {
    return json.data.video_recom.slice(0, 24).map(normalizeRecom);
  }
  return [];
}

/** Search Aparat through the search page's own mix API. */
export async function searchAparat(query, { timeoutMs = 8000, fetchImpl = fetch, solverOptions = {} } = {}) {
  const json = await requestJSON(`${BASE}/api/v0/search/mix/${encodeURIComponent(query)}`, { timeoutMs, fetchImpl, ...solverOptions });
  const cards = extractSearchMix(json);
  if (cards.length) return cards;
  throw typedError("bad-json", "aparat search failed");
}

export { absolutize, parseViews };
