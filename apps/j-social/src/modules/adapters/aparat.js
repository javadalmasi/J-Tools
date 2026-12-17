/**
 * Independent Source Adapter: Aparat (https://www.aparat.com/)
 * Uses official Aparat API (`videoBySearch`, `videohash`) + HTML stream fallback.
 */
import {
  buildStandardPlaybackPlan,
  executeSourceRequest,
  extractMediaStreamsFromHtml,
  extractCommonMetadataFromHtml,
} from "./base.js";

export const aparatAdapter = {
  id: "aparat",
  name: "Aparat",
  hosts: ["aparat.com"],
  searchSupported: true,

  matchUrl(rawUrl) {
    try {
      const s = String(rawUrl || "").trim().toLowerCase();
      const host = new URL(s.includes("://") ? s : `https://${s}`).hostname.replace(/^www\./, "");
      return host === "aparat.com" || host.endsWith(".aparat.com");
    } catch {
      return false;
    }
  },

  extractVideoId(urlOrId) {
    const raw = String(urlOrId || "").trim();
    if (!raw) return "";
    if (/^[a-zA-Z0-9_-]{3,24}$/.test(raw) && !raw.includes(".")) return raw;
    try {
      const u = new URL(raw.includes("://") ? raw : `https://${raw}`);
      const segs = u.pathname.split("/").filter(Boolean);
      const idx = segs.findIndex((s) => s === "v" || s === "videohash");
      if (idx >= 0 && segs[idx + 1]) return segs[idx + 1];
      return segs[0] || "";
    } catch {
      return "";
    }
  },

  canonicalUrl(videoId) {
    return videoId ? `https://www.aparat.com/v/${encodeURIComponent(videoId)}` : "";
  },

  embedUrlFor(videoId) {
    return videoId ? `https://www.aparat.com/video/video/embed/videohash/${encodeURIComponent(videoId)}/vt/frame` : "";
  },

  async search(query, ctx = {}) {
    const q = String(query || "").trim();
    if (!q) return [];
    const limit = Math.min(20, Math.max(1, Number(ctx.limit || 10)));
    const { data } = await executeSourceRequest(
      "aparat",
      `https://www.aparat.com/etc/api/videoBySearch/text/${encodeURIComponent(q)}/perpage/${limit}`,
      ctx,
      "json",
    );
    const rows = Array.isArray(data?.videobysearch) ? data.videobysearch : [];
    return rows
      .filter((r) => r?.uid && r?.title)
      .slice(0, limit)
      .map((r) => ({
        id: `aparat:${r.uid}`,
        sourceId: "aparat",
        platform: "aparat",
        videoId: r.uid,
        title: r.title,
        creator: r.sender_name || r.username || "Aparat",
        sourceUrl: this.canonicalUrl(r.uid),
        embedUrl: this.embedUrlFor(r.uid),
        src: r.file_link || this.canonicalUrl(r.uid),
        poster: r.big_poster || r.small_poster || "",
        durationSec: Number(r.duration) || 0,
        viewCount: Number(r.visit_cnt) || 0,
        fromRemote: true,
      }));
  },

  async getMetadata(videoUrlOrId, ctx = {}) {
    const videoId = this.extractVideoId(videoUrlOrId);
    const sourceUrl = this.canonicalUrl(videoId) || String(videoUrlOrId || "");
    if (!videoId) return { sourceId: "aparat", platform: "aparat", videoId: "", sourceUrl, title: sourceUrl };

    try {
      const { data } = await executeSourceRequest(
        "aparat",
        `https://www.aparat.com/etc/api/video/videohash/${encodeURIComponent(videoId)}`,
        ctx,
        "json",
      );
      const v = data?.video;
      if (v) {
        const streams = [];
        if (v.file_link) {
          streams.push({
            src: v.file_link,
            type: /\.m3u8/i.test(v.file_link) ? "application/x-mpegurl" : "video/mp4",
            format: /\.m3u8/i.test(v.file_link) ? "hls" : "mp4",
            qualityLabel: "Default",
            height: 720,
            width: 1280,
          });
        }
        if (Array.isArray(v.file_link_all)) {
          for (const f of v.file_link_all) {
            const u = Array.isArray(f?.urls) ? f.urls[0] : f?.url;
            if (!u) continue;
            const h = parseInt(String(f.profile || ""), 10) || 0;
            streams.push({
              src: u,
              type: /\.m3u8/i.test(u) ? "application/x-mpegurl" : "video/mp4",
              format: /\.m3u8/i.test(u) ? "hls" : "mp4",
              qualityLabel: f.profile || (h ? `${h}p` : "MP4"),
              height: h,
              width: h ? Math.round((h * 16) / 9) : 0,
            });
          }
        }
        return {
          sourceId: "aparat",
          platform: "aparat",
          videoId,
          title: v.title || `Aparat Video (${videoId})`,
          creator: v.sender_name || v.username || "Aparat",
          description: v.description || "",
          sourceUrl,
          embedUrl: this.embedUrlFor(videoId),
          poster: v.big_poster || v.small_poster || "",
          durationSec: Number(v.duration) || 0,
          streams: streams.sort((a, b) => (b.height || 0) - (a.height || 0)),
        };
      }
    } catch {
      // Fallback to HTML scrape below
    }

    return {
      sourceId: "aparat",
      platform: "aparat",
      videoId,
      title: `Aparat Video (${videoId})`,
      creator: "Aparat",
      sourceUrl,
      embedUrl: this.embedUrlFor(videoId),
      poster: "",
      durationSec: 0,
      streams: [],
    };
  },

  async resolveStreams(videoUrlOrId, ctx = {}) {
    const videoId = this.extractVideoId(videoUrlOrId);
    const sourceUrl = this.canonicalUrl(videoId) || String(videoUrlOrId || "");
    const meta = await this.getMetadata(videoUrlOrId, ctx);
    let streams = Array.isArray(meta.streams) ? [...meta.streams] : [];
    let poster = meta.poster || "";
    let title = meta.title;
    let fallbackReason = "";

    if (streams.length === 0 && /^https?:\/\//i.test(sourceUrl)) {
      try {
        const { data: html } = await executeSourceRequest("aparat", sourceUrl, ctx, "text");
        streams = extractMediaStreamsFromHtml(html, sourceUrl);
        const htmlMeta = extractCommonMetadataFromHtml(html, sourceUrl);
        poster = poster || htmlMeta.poster;
        title = title && !title.startsWith("Aparat Video") ? title : (htmlMeta.title || title);
      } catch (err) {
        fallbackReason = err?.message || "Aparat direct stream unavailable.";
      }
    }

    return buildStandardPlaybackPlan({
      sourceId: "aparat",
      videoId,
      sourceUrl,
      title,
      creator: meta.creator,
      poster,
      durationSec: meta.durationSec,
      streams,
      embedUrl: this.embedUrlFor(videoId),
      fallbackReason: fallbackReason || "Using Aparat clean embed player.",
    });
  },

  async getRelated(meta, ctx = {}) {
    const q = String(meta?.title || "").trim();
    if (!q) return [];
    try {
      return await this.search(q, { ...ctx, limit: 6 });
    } catch {
      return [];
    }
  },

  async checkHealth(ctx = {}) {
    const started = Date.now();
    try {
      await executeSourceRequest(
        "aparat",
        "https://www.aparat.com/etc/api/videoBySearch/text/video/perpage/1",
        { ...ctx, maxRetries: 0 },
        "json",
      );
      return { sourceId: "aparat", status: "healthy", latencyMs: Date.now() - started, detail: "API reachable" };
    } catch (err) {
      return { sourceId: "aparat", status: "unhealthy", latencyMs: Date.now() - started, detail: err.message };
    }
  },
};
