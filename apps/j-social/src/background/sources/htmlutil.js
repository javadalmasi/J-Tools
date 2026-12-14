/**
 * J Social Player — small shared HTML parsing helpers (string-based, no
 * DOMParser, so every extractor is unit-testable in Node).
 */
import { parseViews, formatDuration } from "../../constants.js";

export function decodeEntities(text) {
  return String(text ?? "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ");
}

/** <meta property|name="x" content="y"> → y (first match, decoded). */
export function metaTag(html, prop) {
  const m = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, "i").exec(html)
    || new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+(?:property|name)=["']${prop}["']`, "i").exec(html);
  return m ? decodeEntities(m[1]) : "";
}

/** All <script type="application/ld+json"> islands parsed (bad ones skipped). */
export function jsonLDs(html) {
  const out = [];
  const re = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g;
  let m;
  while ((m = re.exec(html)) !== null) {
    try {
      out.push(JSON.parse(m[1]));
    } catch {
      /* skip broken island */
    }
  }
  return out;
}

/** First JSON-LD island of a given @type (VideoObject etc.). */
export function jsonLD(html, type) {
  for (const d of jsonLDs(html)) {
    if (d && String(d["@type"] || "") === type) return d;
  }
  return null;
}

/** Next.js __NEXT_DATA__ island → parsed object (or null). */
export function nextData(html) {
  const m = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

/** Pick the largest reasonable poster from candidates. */
export function pickPoster(...candidates) {
  for (const c of candidates) {
    const v = String(c || "").trim();
    if (v && /^https?:\/\//i.test(v)) return v;
  }
  return "";
}

/** Views from "1.2 هزار بازدید" / "864" / number. */
export function toViews(value) {
  if (value === null || value === undefined || value === "") return 0;
  if (typeof value === "number") return value;
  const raw = decodeEntities(String(value)).replace(/\s*بازدید.*$/, "").replace(/\s*نمایش.*$/, "").trim();
  const n = parseViews(raw);
  return n || 0;
}

/** duration seconds → durationText (latin digits; the view layer localizes). */
export function durText(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  if (!s) return "";
  return formatDuration(s, "en");
}

/** ISO ("2026-12-10T19:23:06" or with /) → "2026-12-10T19:23:00" for the view layer. */
export function isoDate(value) {
  if (!value) return "";
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})/.exec(String(value));
  if (m) return `${m[1]}T${m[2]}:00`;
  const d = /^(\d{4}-\d{2}-\d{2})$/.exec(String(value));
  return d ? `${d[1]}T00:00:00` : "";
}

/** Build the normalized card used in lists (related/search/home). */
export function card({ src, id, title, poster, duration, durationText, views, author, publishedText, publishedISO, authorURL, description }) {
  return {
    src,
    id: String(id ?? ""),
    title: String(title ?? "").trim(),
    poster: pickPoster(poster),
    duration: Number(duration) || 0,
    durationText: durationText || durText(duration),
    views: Number(views) || 0,
    author: { name: (author || "").trim(), id: "", url: authorURL || "" },
    publishedText: publishedText || "",
    publishedISO: publishedISO || "",
    description: String(description || "").slice(0, 220),
  };
}
