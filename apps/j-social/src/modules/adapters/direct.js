/**
 * Independent Source Adapter: Direct Media (MP4 / WebM / OGG / HLS .m3u8 / DASH .mpd)
 */
import { buildStandardPlaybackPlan } from "./base.js";
import { fetchWithTimeout, classifyError } from "../resilience.js";
import { buildIsolatedFetchOptions } from "../privacy.js";

const DIRECT_EXT_RE = /\.(mp4|webm|m3u8|mpd|ogg|mov|m4v)(\?|$|#)/i;

function inferDirectFormat(url) {
  const lower = String(url || "").toLowerCase();
  if (/\.m3u8(\?|$|#)/i.test(lower)) return { format: "hls", type: "application/x-mpegurl" };
  if (/\.mpd(\?|$|#)/i.test(lower)) return { format: "dash", type: "application/dash+xml" };
  if (/\.webm(\?|$|#)/i.test(lower)) return { format: "webm", type: "video/webm" };
  if (/\.ogg(\?|$|#)/i.test(lower)) return { format: "ogg", type: "video/ogg" };
  return { format: "mp4", type: "video/mp4" };
}

export const directAdapter = {
  id: "direct",
  name: "Direct Media",
  hosts: [],
  searchSupported: false,

  matchUrl(rawUrl) {
    return DIRECT_EXT_RE.test(String(rawUrl || "").trim());
  },

  extractVideoId(url) {
    try {
      const u = new URL(String(url));
      return u.pathname.split("/").filter(Boolean).pop() || u.hostname;
    } catch {
      return "";
    }
  },

  canonicalUrl(url) {
    return String(url || "").trim();
  },

  async search() {
    return [];
  },

  async getMetadata(videoUrl) {
    let title = String(videoUrl || "");
    let host = "Direct Media";
    try {
      const u = new URL(videoUrl);
      host = u.hostname.replace(/^www\./, "");
      const seg = u.pathname.split("/").filter(Boolean).pop() || host;
      title = decodeURIComponent(seg).replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim() || host;
    } catch {
      // ignore
    }
    return {
      sourceId: "direct",
      platform: "direct",
      videoId: this.extractVideoId(videoUrl),
      title,
      creator: host,
      sourceUrl: videoUrl,
      poster: "",
      durationSec: 0,
    };
  },

  async resolveStreams(videoUrl, ctx = {}) {
    const meta = await this.getMetadata(videoUrl);
    let { format, type } = inferDirectFormat(videoUrl);
    const fetchImpl = ctx.fetchImpl || globalThis.fetch;

    // Optional lightweight HEAD probe to refine Content-Type when direct URL lacks clear extension
    if (!DIRECT_EXT_RE.test(String(videoUrl || "")) && /^https?:\/\//i.test(videoUrl)) {
      try {
        const init = buildIsolatedFetchOptions({ method: "HEAD", signal: ctx.signal }, ctx.privacySettings);
        const res = await fetchWithTimeout(videoUrl, init, Number(ctx.timeoutMs || 4000), fetchImpl);
        const ct = String(res.headers?.get?.("content-type") || "").toLowerCase();
        if (ct.includes("mpegurl")) {
          format = "hls";
          type = "application/x-mpegurl";
        } else if (ct.includes("dash+xml")) {
          format = "dash";
          type = "application/dash+xml";
        } else if (ct.includes("webm")) {
          format = "webm";
          type = "video/webm";
        } else if (ct.includes("mp4")) {
          format = "mp4";
          type = "video/mp4";
        }
      } catch (err) {
        const classified = classifyError(err);
        ctx.healthMonitor?.recordFailure("direct", classified);
      }
    }

    return buildStandardPlaybackPlan({
      sourceId: "direct",
      videoId: meta.videoId,
      sourceUrl: videoUrl,
      title: meta.title,
      creator: meta.creator,
      streams: [{ src: videoUrl, type, format, qualityLabel: format.toUpperCase() }],
      hlsUrl: format === "hls" ? videoUrl : "",
      dashUrl: format === "dash" ? videoUrl : "",
    });
  },

  async getRelated() {
    return [];
  },

  async checkHealth() {
    return { sourceId: "direct", status: "healthy", latencyMs: 1, detail: "Native MP4/WebM/HLS/DASH ready" };
  },
};
