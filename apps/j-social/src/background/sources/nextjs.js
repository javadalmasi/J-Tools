/**
 * J Social Player — CafeVDo (cafevdo.zarebin.ir) + Varzesh3
 * (video.varzesh3.ir) adapters.
 *
 * Both are Next.js SSR apps with structured data:
 *  - CafeVDo: /video/{slug}/ with a VideoObject JSON-LD (contentUrl mp4),
 *    /search/?q= with __NEXT_DATA__ searchResultsResponse, and the home
 *    page's rows_page PLAYLIST rows.
 *  - Varzesh3: /video/{id}/{slug} with a VideoObject JSON-LD
 *    (contentUrl mp4) + an HLS master (r1-vod.varzesh3.ir), home page
 *    cards in HTML.
 */
import { request, typedError } from "../net.js";
import { card, decodeEntities, jsonLD, nextData, durText, toViews, isoDate } from "./htmlutil.js";

const CAFEVDO = "https://cafevdo.zarebin.ir";

/* -------------------------------------------------------------- CafeVDo */

/** searchResultsResponse item → card. */
export function normalizeCafeVdoItem(item) {
  return card({
    src: "cafevdo",
    id: item.slug || item.source_id || "",
    title: item.title || "",
    poster: item.cover_image_url || "",
    durationText: "",
    views: 0,
    author: item.publisher_info_name || "",
    publishedISO: isoDate(item.created_at),
    description: item.content || "",
  });
}

/** playlist_items item (home rows) → card. */
export function normalizeCafeVdoPlaylistItem(item) {
  return card({
    src: "cafevdo",
    id: item.slug || item.id || "",
    title: item.title || "",
    poster: item.cover_image_url || "",
    durationText: item.duration ? parseISOSafe(item.duration) : "",
    views: toViews(item.view_count),
    author: item.publisher_info_name || "",
    publishedISO: isoDate(item.publish_date || item.created_at),
  });
}

/** Home page → cards from the first PLAYLIST rows. */
export function extractCafeVdoHome(html) {
  const data = nextData(html);
  if (!data) return [];
  const rows = data?.props?.pageProps?.pageData?.rows_page || [];
  const out = [];
  for (const row of rows) {
    if (row.row_type !== "PLAYLIST") continue;
    const items = row.items && (row.items.playlist_items || row.items.items) || [];
    for (const item of items) {
      if (item && (item.slug || item.id)) out.push(normalizeCafeVdoPlaylistItem(item));
    }
  }
  return out.slice(0, 32);
}

/** /search/?q= page → cards from __NEXT_DATA__. */
export function extractCafeVdoSearch(html) {
  const data = nextData(html);
  const items = data?.props?.pageProps?.searchResultsResponse;
  if (!Array.isArray(items)) return [];
  return items.filter((x) => x && x.slug).map(normalizeCafeVdoItem).slice(0, 20);
}

/** /video/{slug}/ page → { data, streams } from VideoObject JSON-LD. */
export function parseCafeVdoWatch(html, slug) {
  const v = jsonLD(html, "VideoObject");
  const title = v?.name || (/<title>([^<]*)<\/title>/.exec(html) || [])[1] || "";
  if (!title) return null;
  const poster = Array.isArray(v?.thumbnailUrl) ? v.thumbnailUrl[0] : v?.thumbnailUrl;
  return {
    src: "cafevdo",
    id: slug,
    title,
    descriptionHtml: v?.description || "",
    views: 0,
    likes: 0,
    duration: isoDurationSeconds(v?.duration),
    durationText: durText(isoDurationSeconds(v?.duration)),
    published: 0,
    publishedISO: isoDate(v?.uploadDate),
    publishedText: "",
    live: false,
    poster: poster || "",
    tags: [],
    genre: "",
    comments: 0,
    author: { name: "کافه ویدیو", id: "", avatar: "", subs: "", url: CAFEVDO, verified: true },
    related: extractCafeVdoRelated(html),
    via: "html",
    origin: CAFEVDO,
  };
}

/** Extra mp4s on a watch page (quality variants + related suggestions). */
export function extractCafeVdoStreams(html, slug) {
  const v = jsonLD(html, "VideoObject");
  const out = { kind: "embed", hls: "", dash: "", progressive: [], qualities: [], defaultQuality: null, audioOnly: "", embed: `${CAFEVDO}/video/${slug}/`, backend: CAFEVDO };
  const content = v?.contentUrl || v?.embedUrl || "";
  if (content && /\.mp4/i.test(content)) out.progressive.push({ label: "auto", height: 0, url: content });
  if (out.progressive.length) out.kind = "progressive";
  out.qualities = out.progressive;
  return out;
}

/** Related videos on a watch page — the ld+json itemList of the page. */
export function extractCafeVdoRelated(html) {
  const out = [];
  const re = /<a[^>]+href="\/video\/([A-Za-z0-9_-]{2,24})\/"[^>]*>/g;
  const seen = new Set();
  let m;
  while ((m = re.exec(html)) !== null) {
    if (seen.has(m[1])) continue;
    seen.add(m[1]);
    // find the nearest preceding/following title
    const around = html.slice(Math.max(0, m.index - 300), m.index + 400);
    const t = /title="([^"]{2,160})"/.exec(around) || /alt="([^"]{2,160})"/.exec(around);
    out.push(card({ src: "cafevdo", id: m[1], title: t ? decodeEntities(t[1]) : "", poster: "" }));
    if (out.length >= 24) break;
  }
  return out;
}

export async function getCafeVdoVideo(slug, options = {}) {
  const page = await request(`${CAFEVDO}/video/${encodeURIComponent(slug)}/`, options);
  if (page.status === 404) throw typedError("not-found", "cafevdo video not found");
  if (page.body.kind !== "html" || !page.body.html) throw typedError("bad-json", "cafevdo page unreadable");
  const data = parseCafeVdoWatch(page.body.html, slug);
  if (!data) throw typedError("not-found", "cafevdo video not found");
  return { data, streams: extractCafeVdoStreams(page.body.html, slug) };
}

export async function searchCafeVdo(query, options = {}) {
  const page = await request(`${CAFEVDO}/search/?q=${encodeURIComponent(query)}`, options);
  if (page.body.kind === "html") {
    const cards = extractCafeVdoSearch(page.body.html);
    if (cards.length) return cards;
  }
  throw typedError("bad-json", "cafevdo search failed");
}

export async function homeCafeVdo(options = {}) {
  const page = await request(`${CAFEVDO}/`, { timeoutMs: 20000, ...options });
  if (page.body.kind === "html") {
    const cards = extractCafeVdoHome(page.body.html);
    if (cards.length) return cards;
  }
  throw typedError("bad-json", "cafevdo home failed");
}

/* ------------------------------------------------------------- Varzesh3 */

const V3 = "https://video.varzesh3.ir";
const V3_API = "https://web-api.varzesh3.ir";

/** web-api /v2.0/videos/{id}/next-videos item → card (the page's own "بعدی" list). */
export function normalizeVarzesh3Next(items) {
  const out = [];
  const seen = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    const id = String(item?.id || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(card({
      src: "varzesh3",
      id,
      title: item.title || "",
      poster: item.cover || "",
      durationText: item.duration || "",
      views: 0,
      author: "ورزش سه",
      publishedISO: isoDate(item.publishedOn),
      publishedText: item.persianPublishedOn || "",
    }));
    if (out.length >= 24) break;
  }
  return out;
}

/** Related videos through the site's own web API (the watch page loads these client-side). */
export async function getVarzesh3Related(id, options = {}) {
  const res = await request(`${V3_API}/v2.0/videos/${encodeURIComponent(id)}/next-videos`, options);
  const body = res.body.kind === "json" ? res.body.json : null;
  const cards = normalizeVarzesh3Next(Array.isArray(body) ? body : body?.data || body?.videos || []);
  if (!cards.length) throw typedError("bad-json", "varzesh3 next-videos empty");
  return cards;
}

export function extractVarzesh3Streams(html, id) {
  const out = { kind: "embed", hls: "", dash: "", progressive: [], qualities: [], defaultQuality: null, audioOnly: "", embed: `${V3}/embed/${id}`, backend: V3 };
  // The RSC flight payload escapes slashes ("https:\/\/r1-vod.../master.m3u8").
  const unescape = (s) => s.replace(/\\\//g, "/");
  const hlsRe = new RegExp(`https?:\\\\?\\/\\\\?\\/r?\\d*-vod[^"'\\s\\\\]*?\\/vod\\/${id}\\/[^"'\\s\\\\]*master\\.m3u8`);
  const hls = hlsRe.exec(html) || /(https?:\/\/[^"'\s\\]+\/vod\/[^"'\s\\]+\/master\.m3u8)/.exec(html);
  if (hls) out.hls = unescape(hls[0]);
  const v = jsonLD(html, "VideoObject");
  const content = v?.contentUrl;
  if (content && /\.mp4/i.test(content)) out.progressive.push({ label: "auto", height: 0, url: content });
  // quality mp4s from the RSC payload (videos-quality URLs)
  const seen = new Set(out.progressive.map((p) => p.url));
  const re = /https?:\/\/video-vcdn\.varzesh3\.ir\/videos-quality\/[^"'\s\\]+\.mp4/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const url = m[0].replace(/\\\//g, "/");
    if (seen.has(url)) continue;
    seen.add(url);
    out.progressive.push({ label: "auto", height: 0, url });
    if (out.progressive.length >= 5) break;
  }
  out.kind = out.hls ? "hls" : out.progressive.length ? "progressive" : "embed";
  out.qualities = out.progressive;
  return out;
}

export function parseVarzesh3Watch(html, id) {
  const v = jsonLD(html, "VideoObject");
  const title = v?.name || metaTitle(html);
  if (!title) return null;
  const poster = Array.isArray(v?.thumbnailUrl) ? v.thumbnailUrl[0] : v?.thumbnailUrl || "";
  return {
    src: "varzesh3",
    id,
    title,
    descriptionHtml: v?.description || "",
    views: 0,
    likes: 0,
    duration: isoDurationSeconds(v?.duration),
    durationText: durText(isoDurationSeconds(v?.duration)),
    published: 0,
    publishedISO: isoDate(v?.uploadDate),
    publishedText: "",
    live: false,
    poster,
    tags: [],
    genre: "ورزشی",
    comments: 0,
    author: { name: "ورزش سه", id: "", avatar: "", subs: "", url: V3, verified: true },
    related: [],
    via: "html",
    origin: V3,
  };
}

function metaTitle(html) {
  return (/<title>([^<]*)<\/title>/.exec(html) || [])[1] || "";
}

/** Home page cards: <a href="/video/{id}/{slug}"> + img alt/src + data-published-on. */
export function extractVarzesh3Cards(html) {
  const out = [];
  const seen = new Set();
  const re = /<a[^>]+href="\/video\/(\d{3,12})\/([^"]*)"/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const id = m[1];
    if (seen.has(id)) continue;
    seen.add(id);
    const after = html.slice(m.index, m.index + 900);
    const title = /alt="([^"]{2,160})"/.exec(after) || /title="([^"]{2,160})"/.exec(after);
    const img = /src="(https?:\/\/[^"]+\.(?:png|jpg|jpeg|webp)[^"]*)"/.exec(after);
    const published = /data-published-on="([^"]+)"/.exec(after);
    out.push(card({
      src: "varzesh3",
      id,
      title: title ? decodeEntities(title[1]) : decodeURIComponent(m[2]).replace(/-/g, " "),
      poster: img ? img[1] : "",
      durationText: "",
      views: 0,
      author: "ورزش سه",
      publishedISO: isoDate(published?.[1]),
    }));
    if (out.length >= 40) break;
  }
  return out;
}

export async function getVarzesh3Video(id, options = {}) {
  const page = await request(`${V3}/video/${encodeURIComponent(id)}/x`, { timeoutMs: 20000, ...options });
  if (page.status === 404) throw typedError("not-found", "varzesh3 video not found");
  if (page.body.kind !== "html" || !page.body.html) throw typedError("bad-json", "varzesh3 page unreadable");
  const data = parseVarzesh3Watch(page.body.html, id);
  if (!data) throw typedError("not-found", "varzesh3 video not found");
  try {
    data.related = await getVarzesh3Related(id, options);
  } catch {
    data.related = extractVarzesh3Cards(page.body.html).filter((c) => c.id !== id);
  }
  return { data, streams: extractVarzesh3Streams(page.body.html, id) };
}

export async function homeVarzesh3(options = {}) {
  const page = await request(`${V3}/`, { timeoutMs: 20000, ...options });
  if (page.body.kind === "html") {
    const cards = extractVarzesh3Cards(page.body.html);
    if (cards.length) return cards.slice(0, 24);
  }
  throw typedError("bad-json", "varzesh3 home failed");
}

/* --------------------------------------------------------------- helpers */

/** "PT4M58S" → 298 (0 when unparsable). */
function isoDurationSeconds(iso) {
  if (!iso || typeof iso !== "string") return 0;
  const m = /PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(iso);
  if (!m) return 0;
  return Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0);
}

function parseISOSafe(iso) {
  return durText(isoDurationSeconds(iso));
}
