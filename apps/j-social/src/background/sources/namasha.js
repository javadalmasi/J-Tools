/**
 * J Social Player — Namasha adapter (namasha.com).
 *
 * Video pages are server-rendered: Open Graph tags for title/poster, a
 * JWPlayer setup block carrying a DASH Manifest.mpd and per-quality
 * progressive MP4 download links (…/videos/dl/{id}-{quality}/{title}.mp4),
 * plus a related-videos list. Search (/search?q=) and the home page use
 * the same thumbnail card markup (div.thumbnail[data-id] + /v/{id} links).
 */
import { absolutize, formatDuration, parseISODuration } from "../../constants.js";
import { request, typedError } from "../net.js";
import { card, decodeEntities, metaTag, durText, toViews, jsonLD } from "./htmlutil.js";

const BASE = "https://www.namasha.com";

/**
 * Extract the JWPlayer sources block from a watch page:
 * 'file': 'https://sNN.namasha.com/dash/{id}/Manifest.mpd', 'type': 'dash'
 * plus /videos/dl/{id}-{q}/… progressive URLs.
 */
export function extractNamashaStreams(html) {
  const out = { kind: "embed", hls: "", dash: "", progressive: [], qualities: [], defaultQuality: null, audioOnly: "", embed: "", backend: BASE };
  const dash = /'file'\s*:\s*'(https?:\/\/[^']+\/dash\/[^']+\.mpd)'/i.exec(html) || /"(https?:\/\/[^"]+\/dash\/[^"]+\.mpd)"/i.exec(html);
  if (dash) out.dash = dash[1];
  const hls = /'file'\s*:\s*'(https?:\/\/[^']+\.m3u8)'/i.exec(html) || /"(https?:\/\/[^"]+\.m3u8)"/i.exec(html);
  if (hls) out.hls = hls[1];
  const seen = new Map();
  const dlRe = /https?:\/\/(?:www\.)?namasha\.com\/videos\/dl\/(\d+)-(\d{3,4}p)\/[^"'\s]+/g;
  let m;
  while ((m = dlRe.exec(html)) !== null) {
    const height = parseInt(m[2], 10) || 0;
    if (!seen.has(m[2])) {
      seen.set(m[2], true);
      out.progressive.push({ label: m[2], height, url: m[0] });
    }
  }
  const og = metaTag(html, "og:video");
  if (og && !out.progressive.length && /\.mp4/i.test(og)) {
    out.progressive.push({ label: "auto", height: 0, url: og });
  }
  out.progressive.sort((a, b) => b.height - a.height);
  out.qualities = out.progressive;
  if (out.dash) out.kind = "dash";
  else if (out.hls) out.kind = "hls";
  else if (out.progressive.length) out.kind = "progressive";
  return out;
}

/** Related/playlist cards of a watch page (thumbnail list with /v/ links). */
export function extractNamashaRelated(html) {
  const out = [];
  const seen = new Set();
  const re = /<a href="(https?:\/\/(?:www\.)?namasha\.com\/v\/([A-Za-z0-9]{4,12}))"[^>]*title="([^"]{2,160})"/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    if (seen.has(m[2])) continue;
    seen.add(m[2]);
    // each card is <img data-src>…<span time-stamp>…<a title> — poster and
    // duration live just before the anchor; views just after it.
    const before = html.slice(Math.max(0, m.index - 900), m.index);
    const after = html.slice(m.index, m.index + 900);
    const poster = /(?:data-src|src)="(https:\/\/s\d+\.namasha\.com\/images\/preview\/[^"']+)"/.exec(before)?.[1] || "";
    const dur = (/"time-stamp[^"]*">\s*([^<]{1,10})\s*</.exec(before) || /"time-stamp[^"]*">\s*([^<]{1,10})\s*</.exec(after) || [])[1] || "";
    const views = />([^<]{1,18})\s*بازدید</.exec(after)?.[1];
    out.push(card({
      src: "namasha",
      id: m[2],
      title: decodeEntities(m[3]),
      poster,
      durationText: dur.trim(),
      views: toViews(views),
    }));
    if (out.length >= 24) break;
  }
  return out;
}

/** Generic thumbnail-card parser shared by home + search pages. */
export function extractNamashaCards(html) {
  const out = [];
  const seen = new Set();
  const blockRe = /<div class="thumbnail[^"]*"[^>]*data-id="(\d+)"[\s\S]*?(?=<div class="thumbnail |<\/article>)/g;
  let block;
  while ((block = blockRe.exec(html)) !== null) {
    const chunk = block[0];
    const link = /href="(https?:\/\/(?:www\.)?namasha\.com\/v\/([A-Za-z0-9]{4,12}))"/.exec(chunk);
    if (!link) continue;
    const id = link[2];
    if (seen.has(id)) continue;
    seen.add(id);
    const titleM = /<h3[^>]*>([^<]{2,180})<\/h3>/.exec(chunk) || /title="([^"]{2,180})"/.exec(chunk);
    const img = /data-src="([^"]+)"/.exec(chunk) || /src="([^"]+)"/.exec(chunk);
    const dur = /<span class="time-stamp[^"]*">([^<]+)<\/span>/.exec(chunk);
    const views = />([^<]{1,18})\s*بازدید</.exec(chunk);
    const author = /href="\/channel\/[^"]*"[^>]*>([^<]{1,60})</.exec(chunk);
    out.push(card({
      src: "namasha",
      id,
      title: titleM ? decodeEntities(titleM[1]).trim() : "",
      poster: img ? img[1] : "",
      durationText: dur ? dur[1].trim() : "",
      views: views ? toViews(views[1]) : 0,
      author: author ? decodeEntities(author[1]).trim() : "",
      authorURL: author ? `${BASE}/channel/${encodeURIComponent(author[1].trim())}` : "",
    }));
    if (out.length >= 40) break;
  }
  return out;
}

/** Parse a /v/{id} watch page → normalized page payload. */
export function parseNamashaWatch(html, id) {
  const ld = jsonLD(html, "VideoObject");
  const title = metaTag(html, "og:title") || ld?.name || (/<title>([^<]*)<\/title>/.exec(html) || [])[1] || "";
  const poster = metaTag(html, "og:image") || (Array.isArray(ld?.thumbnailUrl) ? ld.thumbnailUrl[0] : ld?.thumbnailUrl) || "";
  const description = metaTag(html, "og:description");
  if (!title) return null;
  const duration = (ld && parseISODuration(ld.duration || "")) || 0;
  const views = Number(ld?.interactionStatistic?.userInteractionCount) || toViews(/([\d.,]+\s*(?:هزار|میلیون|میلیارد)?)\s*بازدید/.exec(html)?.[1]);
  const author = /href="https:\/\/www\.namasha\.com\/channel\/[^"]*"[^>]*>([^<]{1,60})</.exec(html);
  const published = (ld && String(ld.uploadDate || "").slice(0, 10)) || "";
  return {
    src: "namasha",
    id,
    title: title.replace(/\s*-\s*نماشا\s*$/, ""),
    descriptionHtml: description,
    views,
    likes: toViews(/([\d.,]+)\s*پسند/.exec(html)?.[1]),
    duration,
    durationText: durText(duration),
    published: 0,
    publishedISO: (ld && String(ld.uploadDate || "").slice(0, 10)) || "",
    publishedText: published,
    live: false,
    poster,
    tags: [],
    genre: "",
    comments: 0,
    author: {
      name: author ? decodeEntities(author[1]).trim() : "نماشا",
      id: "",
      avatar: "",
      subs: "",
      url: author ? author[0].replace(/^href="/, "").replace(/"$/, "") : BASE,
      verified: false,
    },
    related: extractNamashaRelated(html),
    via: "html",
    origin: BASE,
  };
}

/** Public calls. All take the same options ({timeoutMs, fetchImpl, solverOptions}). */

export async function getNamashaVideo(id, options = {}) {
  const page = await request(`${BASE}/v/${encodeURIComponent(id)}`, options);
  if (page.status === 404) throw typedError("not-found", "namasha video not found");
  if (page.body.kind !== "html" || !page.body.html) throw typedError("bad-json", "namasha page unreadable");
  const data = parseNamashaWatch(page.body.html, id);
  if (!data) throw typedError("not-found", "namasha video not found");
  const streams = extractNamashaStreams(page.body.html);
  streams.embed = `https://www.namasha.com/v/${id}`;
  return { data, streams };
}

export async function searchNamasha(query, options = {}) {
  const page = await request(`${BASE}/search?q=${encodeURIComponent(query)}`, options);
  if (page.body.kind === "html") {
    const cards = extractNamashaCards(page.body.html);
    if (cards.length) return cards;
  }
  throw typedError("bad-json", "namasha search failed");
}

export async function homeNamasha(options = {}) {
  const page = await request(`${BASE}/`, options);
  if (page.body.kind === "html") {
    const cards = extractNamashaCards(page.body.html);
    if (cards.length) return cards.slice(0, 24);
  }
  throw typedError("bad-json", "namasha home failed");
}

export { formatDuration, absolutize };
