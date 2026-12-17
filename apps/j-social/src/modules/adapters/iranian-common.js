/**
 * Shared HTML card parser + site extraction helper for Iranian video platforms.
 */
import {
  buildStandardPlaybackPlan,
  decodeHtmlEntities,
  executeSourceRequest,
  extractCommonMetadataFromHtml,
  extractJsonLdObjects,
  extractMediaStreamsFromHtml,
} from "./base.js";

/** Extract video search result cards from HTML pages + JSON-LD ItemList cleanly. */
export function parseVideoCardsFromHtml(html, { sourceId, baseUrl, hrefRe, extractVideoId, canonicalUrl, embedUrlFor, limit = 8 }) {
  const results = [];
  const seen = new Set();

  const pushCard = (id, title = "", poster = "", creator = "", durationSec = 0) => {
    if (!id || seen.has(id)) return;
    const cleanTitle = decodeHtmlEntities(String(title || "").replace(/\s+/g, " ").trim());
    if (!cleanTitle || cleanTitle.length < 2) return;
    seen.add(id);
    const absPoster = poster && poster.startsWith("//")
      ? `https:${poster}`
      : poster && poster.startsWith("/")
        ? `${baseUrl}${poster}`
        : poster || "";
    results.push({
      id: `${sourceId}:${id}`,
      sourceId,
      platform: sourceId,
      videoId: id,
      title: cleanTitle.slice(0, 160),
      creator: decodeHtmlEntities(creator) || baseUrl.replace(/^https?:\/\/(www\.)?/, ""),
      sourceUrl: canonicalUrl(id),
      embedUrl: embedUrlFor(id),
      src: canonicalUrl(id),
      poster: absPoster,
      durationSec: Number(durationSec) || 0,
      fromRemote: true,
    });
  };

  // 1. JSON-LD VideoObject / ItemList
  for (const ld of extractJsonLdObjects(html)) {
    const items = Array.isArray(ld?.itemListElement) ? ld.itemListElement.map((x) => x.item || x) : [ld];
    for (const node of items) {
      if (!node || typeof node !== "object") continue;
      const u = node.url || node["@id"] || "";
      const id = extractVideoId(u);
      if (id && (node.name || node.headline)) {
        pushCard(id, node.name || node.headline, node.thumbnailUrl || "", node.author?.name || "");
      }
      if (results.length >= limit) return results;
    }
  }

  // 2. Anchor cards matching platform video URL pattern
  const anchorRe = new RegExp(`<a\\b([^>]*href=["'](${hrefRe.source})["'][^>]*)>([\\s\\S]{0,600}?)<\\/a>`, "gi");
  let m;
  while ((m = anchorRe.exec(html)) && results.length < limit) {
    const attrs = m[1] || "";
    const href = m[2] || "";
    const inner = m[3] || "";
    const fullHref = href.startsWith("http") ? href : `${baseUrl}${href.startsWith("/") ? "" : "/"}${href}`;
    const id = extractVideoId(fullHref);
    if (!id) continue;

    const titleAttr = /\b(?:title|aria-label)=["']([^"']+)["']/i.exec(attrs)?.[1] || "";
    const imgAlt = /<img[^>]+alt=["']([^"']+)["']/i.exec(inner)?.[1] || "";
    const imgSrc = /<img[^>]+(?:data-src|src)=["']([^"']+)["']/i.exec(inner)?.[1] || "";
    const textOnly = inner.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const title = titleAttr || (textOnly.length >= 3 ? textOnly : imgAlt);
    if (!title) continue;

    pushCard(id, title, imgSrc);
  }

  return results;
}

/** Generic metadata + stream resolution flow against video page URL and embed page URL. */
export async function resolveVideoPageAndEmbed({
  adapter,
  videoUrlOrId,
  ctx = {},
  extraApiProbe = null,
}) {
  const videoId = adapter.extractVideoId(videoUrlOrId);
  const sourceUrl = adapter.canonicalUrl(videoId) || String(videoUrlOrId || "");
  const embedUrl = adapter.embedUrlFor(videoId);

  let title = `${adapter.name}${videoId ? ` (${videoId})` : ""}`;
  let creator = adapter.name;
  let poster = "";
  let durationSec = 0;
  let streams = [];
  let fallbackReason = "";

  if (typeof extraApiProbe === "function") {
    try {
      const apiRes = await extraApiProbe(videoId, ctx);
      if (apiRes) {
        if (apiRes.title) title = apiRes.title;
        if (apiRes.creator) creator = apiRes.creator;
        if (apiRes.poster) poster = apiRes.poster;
        if (apiRes.durationSec) durationSec = apiRes.durationSec;
        if (Array.isArray(apiRes.streams)) streams.push(...apiRes.streams);
      }
    } catch {
      // Continue to HTML + embed probes
    }
  }

  for (const targetUrl of [sourceUrl, embedUrl].filter((u) => /^https?:\/\//i.test(u))) {
    if (streams.some((s) => s.format === "mp4")) break;
    try {
      const { data: html } = await executeSourceRequest(adapter.id, targetUrl, ctx, "text");
      const meta = extractCommonMetadataFromHtml(html, sourceUrl);
      if (meta.title && title.startsWith(adapter.name)) title = meta.title;
      if (meta.poster && !poster) poster = meta.poster;
      if (meta.durationSec && !durationSec) durationSec = meta.durationSec;
      if (meta.creator && creator === adapter.name) creator = meta.creator;
      const pageStreams = extractMediaStreamsFromHtml(html, targetUrl);
      for (const st of pageStreams) {
        if (!streams.some((existing) => existing.src === st.src)) streams.push(st);
      }
    } catch (err) {
      fallbackReason = err?.message || fallbackReason;
    }
  }

  return buildStandardPlaybackPlan({
    sourceId: adapter.id,
    videoId,
    sourceUrl,
    title,
    creator,
    poster,
    durationSec,
    streams,
    embedUrl,
    fallbackReason: fallbackReason || `No unprotected direct MP4/HLS stream found on ${adapter.name}; clean embed fallback active.`,
  });
}
