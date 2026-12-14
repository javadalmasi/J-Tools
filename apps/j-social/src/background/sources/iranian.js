/**
 * J Social Player — adapters for the smaller Iranian sources:
 * Tamasha (tamasha.com), Jabeh (jabeh.com), ifilo (ifilo.net).
 *
 * Tamasha and Jabeh serve server-rendered /v/{id} pages with Open Graph data
 * and direct stream URLs in the HTML:
 *   - Tamasha: og:video mp4 + https://as-v1.tamasha.com/statics/stream/{id}/master.m3u8
 *   - Jabeh:   og:video mp4 (storage.mediaffic.ir), videojs player
 * ifilo is a Vue SSR app that ships a `window.__SSR_VIDEO__` JSON blob on
 * every watch page: title/description/duration/poster, the HLS stream
 * (moon.ifilo.net …/hls/dumbo.m3u8), per-quality mp4s, and the page's
 * "مرتبط" (related) list — the whole payload this adapter needs.
 */
import { request, typedError } from "../net.js";
import { card, decodeEntities, metaTag, durText, toViews, isoDate } from "./htmlutil.js";

/* ------------------------------------------------------------- Tamasha */

const TAMASHA = "https://tamasha.com";

export function extractTamashaStreams(html, id) {
  const out = { kind: "embed", hls: "", dash: "", progressive: [], qualities: [], defaultQuality: null, audioOnly: "", embed: `https://tamasha.com/v/${id}`, backend: TAMASHA };
  const hls = new RegExp(`https?:\\/\\/[^"'\\s\\\\]+\\/statics\\/stream\\/${id}\\/master\\.m3u8`).exec(html)
    || /(https?:\/\/[^"'\s\\]+\/statics\/stream\/[A-Za-z0-9]+\/master\.m3u8)/.exec(html);
  if (hls) out.hls = hls[0].replace(/\\\//g, "/");
  const og = metaTag(html, "og:video");
  if (og) out.progressive.push({ label: "360p", height: 360, url: og });
  out.kind = out.hls ? "hls" : out.progressive.length ? "progressive" : "embed";
  out.qualities = out.progressive;
  return out;
}

export function parseTamashaWatch(html, id) {
  const title = metaTag(html, "og:title");
  if (!title) return null;
  const poster = metaTag(html, "og:image");
  const duration = Number(/PT(\d+)M(\d+)S/.exec(html)?.[1] || 0) * 60 + Number(/PT[^M]*M(\d+)S/.exec(html)?.[1] || 0)
    || Number(/"duration"\s*:\s*"?(\d+)/.exec(html)?.[1]) || 0;
  return {
    src: "tamasha",
    id,
    title,
    descriptionHtml: metaTag(html, "og:description"),
    views: toViews(/([\d.,]+\s*(?:هزار|میلیون)?)\s*نمایش/.exec(html)?.[1]),
    likes: 0,
    duration,
    durationText: durText(duration),
    published: 0,
    publishedISO: isoDate(/(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/.exec(html)?.[1]),
    publishedText: "",
    live: false,
    poster,
    tags: [],
    genre: "",
    comments: 0,
    author: { name: "تماشا", id: "", avatar: "", subs: "", url: TAMASHA, verified: true },
    related: extractVLinks(html, "tamasha", TAMASHA, id),
    via: "html",
    origin: TAMASHA,
  };
}

export async function getTamashaVideo(id, options = {}) {
  const page = await request(`${TAMASHA}/v/${encodeURIComponent(id)}`, options);
  if (page.status === 404) throw typedError("not-found", "tamasha video not found");
  if (page.body.kind !== "html" || !page.body.html) throw typedError("bad-json", "tamasha page unreadable");
  const data = parseTamashaWatch(page.body.html, id);
  if (!data) throw typedError("not-found", "tamasha video not found");
  return { data, streams: extractTamashaStreams(page.body.html, id) };
}

/* --------------------------------------------------------------- Jabeh */

const JABEH = "https://jabeh.com";

export function extractJabehStreams(html, id) {
  const out = { kind: "embed", hls: "", dash: "", progressive: [], qualities: [], defaultQuality: null, audioOnly: "", embed: `${JABEH}/v/${id}`, backend: JABEH };
  const og = metaTag(html, "og:video");
  if (og && /^https?:/.test(og)) out.progressive.push({ label: "auto", height: 0, url: og });
  const extra = [...html.matchAll(/https?:\/\/[^"'\s\\]+\.mp4/g)].map((m) => m[0]);
  for (const u of extra) {
    if (!out.progressive.some((p) => p.url === u)) out.progressive.push({ label: "auto", height: 0, url: u });
  }
  if (out.progressive.length) out.kind = "progressive";
  out.qualities = out.progressive;
  return out;
}

export function parseJabehWatch(html, id) {
  const title = metaTag(html, "og:title") || (/<title>([^<]*)<\/title>/.exec(html) || [])[1] || "";
  if (!title) return null;
  return {
    src: "jabeh",
    id,
    title: title.replace(/\s*\|\s*جعبه\s*$/, ""),
    descriptionHtml: metaTag(html, "og:description"),
    views: toViews(/([\d.,]+\s*(?:هزار|میلیون)?)\s*(?:بازدید|نمایش)/.exec(html)?.[1]),
    likes: 0,
    duration: Number(/"duration"\s*:\s*"?(\d+)/.exec(html)?.[1]) || 0,
    durationText: "",
    published: 0,
    publishedISO: "",
    publishedText: "",
    live: false,
    poster: metaTag(html, "og:image"),
    tags: [],
    genre: "",
    comments: 0,
    author: { name: "جعبه", id: "", avatar: "", subs: "", url: JABEH, verified: true },
    related: extractVLinks(html, "jabeh", JABEH, id),
    via: "html",
    origin: JABEH,
  };
}

export async function getJabehVideo(id, options = {}) {
  const page = await request(`${JABEH}/v/${encodeURIComponent(id)}`, { timeoutMs: 20000, ...options });
  if (page.status === 404) throw typedError("not-found", "jabeh video not found");
  if (page.body.kind !== "html" || !page.body.html) throw typedError("bad-json", "jabeh page unreadable");
  const data = parseJabehWatch(page.body.html, id);
  if (!data) throw typedError("not-found", "jabeh video not found");
  return { data, streams: extractJabehStreams(page.body.html, id) };
}

/* --------------------------------------------------------------- ifilo */

const IFILO = "https://ifilo.net";

/** `window.__SSR_VIDEO__ = {…}` island of a watch page. */
export function extractIiloSSR(html) {
  const i = html.indexOf("window.__SSR_VIDEO__");
  if (i < 0) return null;
  const start = html.indexOf("=", i) + 1;
  const end = html.indexOf("</script>", start);
  if (end < 0) return null;
  const raw = html.slice(start, end).trim().replace(/;$/, "");
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * ifilo streams: the SSR blob's HLS stream + progressive mp4s (videoUrl and
 * any wind.ifilo.net quality variants found in the HTML).
 */
export function extractIiloStreams(html, ssr = null) {
  const out = { kind: "embed", hls: "", dash: "", progressive: [], qualities: [], defaultQuality: null, audioOnly: "", embed: "", backend: IFILO };
  if (ssr?.streamUrl && /\.m3u8/.test(ssr.streamUrl)) out.hls = ssr.streamUrl;
  if (ssr?.videoUrl && /\.mp4/.test(ssr.videoUrl)) out.progressive.push({ label: `${ssr.height || 480}p`, height: Number(ssr.height) || 480, url: ssr.videoUrl });
  const seen = new Set(out.progressive.map((p) => p.url));
  const re = /https?:\/\/wind\.ifilo\.net\/filo\/video\/[^"'\s\\]+-(\d{3,4})(?:X\d{3,4})?\.mp4/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    const height = parseInt(m[1], 10) || 0;
    if (seen.has(m[0])) continue;
    seen.add(m[0]);
    out.progressive.push({ label: `${height}p`, height, url: m[0] });
  }
  out.progressive.sort((a, b) => b.height - a.height);
  out.qualities = out.progressive;
  if (out.hls) out.kind = "hls";
  else if (out.progressive.length) out.kind = "progressive";
  return out;
}

/** Related cards: the page's "مرتبط" list, falling back to the play queue. */
export function extractIiloRelated(ssr, selfCode) {
  const raw = ssr?.side?.related?.items || ssr?.side?.playlist?.items || [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const code = item?.v || item?.videoCode || "";
    if (!code || code === selfCode || seen.has(code)) continue;
    seen.add(code);
    out.push(card({
      src: "ifilo",
      id: code,
      title: item.t || item.title || "",
      poster: item.itu || item.ip || "",
      duration: Number(item.du) || 0,
      durationText: durText(item.du),
      views: Number(item.vc) || 0,
      author: item.sn || "",
      authorURL: item.su ? `${IFILO}/${String(item.su).replace(/^\//, "")}` : "",
      publishedText: item.scd || "",
    }));
    if (out.length >= 24) break;
  }
  return out;
}

export function parseIiloWatch(html, id, ssr = null) {
  const blob = ssr || extractIiloSSR(html);
  const title = blob?.title || metaTag(html, "og:title") || (/<title>([^<]*)<\/title>/.exec(html) || [])[1] || "";
  if (!title && !blob) return null;
  const duration = Number(blob?.duration) || 0;
  const related = blob ? extractIiloRelated(blob, id) : extractVLinks(html, "ifilo", IFILO, id);
  return {
    src: "ifilo",
    id,
    title: title.replace(/\s*-\s*فیلو\s*$/, ""),
    descriptionHtml: blob?.description || metaTag(html, "og:description"),
    views: 0,
    likes: 0,
    duration,
    durationText: durText(duration),
    published: 0,
    publishedISO: "",
    publishedText: "",
    live: false,
    poster: blob?.poster || metaTag(html, "og:image"),
    tags: [],
    genre: "",
    comments: 0,
    author: { name: "فیلو", id: "", avatar: "", subs: "", url: IFILO, verified: true },
    related,
    via: "html",
    origin: IFILO,
  };
}

export async function getIiloVideo(id, options = {}) {
  const page = await request(`${IFILO}/v/${encodeURIComponent(id)}`, { timeoutMs: 20000, ...options });
  if (page.status === 404) throw typedError("not-found", "ifilo video not found");
  if (page.body.kind !== "html" || !page.body.html) throw typedError("bad-json", "ifilo page unreadable");
  const ssr = extractIiloSSR(page.body.html);
  const data = parseIiloWatch(page.body.html, id, ssr);
  if (!data) throw typedError("not-found", "ifilo video not found");
  const streams = extractIiloStreams(page.body.html, ssr);
  streams.embed = `${IFILO}/v/${id}`;
  return { data, streams };
}

/* ----------------------------------------------------- generic related scan */

/**
 * Same-source related cards for the plain-HTML sources (tamasha, jabeh and
 * ifilo's fallback): every /v/{id} anchor whose nearest neighbourhood carries
 * a title (title="" attribute, alt="" of an img, or a following <h3> text),
 * the current video excluded. Returns [] when the page renders related
 * client-side — the cross-source suggestions then take over on the watch page.
 */
export function extractVLinks(html, src, base, selfId) {
  const out = [];
  const seen = new Set();
  const anchors = [...html.matchAll(/<a[^>]+href="([^"]*\/v\/([A-Za-z0-9]{4,12})[^"]*)"[^>]*>/g)];
  for (const m of anchors) {
    const id = m[2];
    if (!id || id === selfId || seen.has(id)) continue;
    // must be a same-host /v/ link (not another site's)
    const href = m[1];
    if (/^https?:\/\//.test(href)) {
      try {
        if (!new URL(href).hostname.includes(new URL(base).hostname.replace(/^www\./, ""))) continue;
      } catch {
        continue;
      }
    }
    seen.add(id);
    const after = html.slice(m.index, m.index + 700);
    const before = html.slice(Math.max(0, m.index - 400), m.index);
    const title =
      /title="([^"]{2,160})"/.exec(m[0]) ||
      /alt="([^"]{2,160})"/.exec(after) ||
      /<h[2-4][^>]*>\s*<a[^>]*>\s*([^<]{2,160})\s*<\/a>/.exec(after) ||
      /<h[2-4][^>]*>([^<]{2,160})<\/h[2-4]>/.exec(after) ||
      /title="([^"]{2,160})"/.exec(before);
    const img = /(?:data-src|src)="(https?:\/\/[^"]+\.(?:webp|jpe?g|png)[^"]*)"/.exec(after);
    const views = />([\d.,]+\s*(?:هزار|میلیون)?)\s*(?:بازدید|نمایش)</.exec(after);
    const dur = /(\d{1,2}:\d{2}(?::\d{2})?)/.exec(after);
    out.push(card({
      src,
      id,
      title: title ? decodeEntities(title[1]).trim() : "",
      poster: img ? img[1] : "",
      durationText: dur ? dur[1] : "",
      views: views ? toViews(views[1]) : 0,
    }));
    if (out.length >= 24) break;
  }
  return out.filter((c) => c.title || c.poster);
}

export { IFILO as IFILO_BASE, JABEH as JABEH_BASE, TAMASHA as TAMASHA_BASE };
