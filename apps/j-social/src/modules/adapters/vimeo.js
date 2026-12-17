/**
 * Independent Source Adapter: Vimeo
 * Extracts progressive MP4 qualities + HLS streams from player.vimeo.com config JSON,
 * falls back to Vimeo oEmbed metadata & clean iframe/Vidstack Vimeo provider.
 */
import { buildStandardPlaybackPlan, executeSourceRequest } from "./base.js";

export const vimeoAdapter = {
  id: "vimeo",
  name: "Vimeo",
  hosts: ["vimeo.com", "player.vimeo.com"],
  searchSupported: true,

  matchUrl(rawUrl) {
    const s = String(rawUrl || "").trim().toLowerCase();
    if (s.startsWith("vimeo/")) return true;
    try {
      const host = new URL(s.includes("://") ? s : `https://${s}`).hostname.replace(/^www\./, "");
      return this.hosts.some((h) => host === h || host.endsWith(`.${h}`));
    } catch {
      return false;
    }
  },

  extractVideoId(urlOrId) {
    const raw = String(urlOrId || "").trim();
    if (!raw) return "";
    if (raw.startsWith("vimeo/")) {
      const id = raw.slice("vimeo/".length).split(/[/?#]/)[0];
      return /^\d+$/.test(id) ? id : "";
    }
    if (/^\d+$/.test(raw)) return raw;
    try {
      const u = new URL(raw.includes("://") ? raw : `https://${raw}`);
      return u.pathname.split("/").filter(Boolean).find((seg) => /^\d+$/.test(seg)) || "";
    } catch {
      return "";
    }
  },

  canonicalUrl(videoId) {
    return videoId ? `https://vimeo.com/${videoId}` : "";
  },

  embedUrlFor(videoId) {
    return videoId ? `https://player.vimeo.com/video/${videoId}?dnt=1` : "";
  },

  async search(query, ctx = {}) {
    const q = String(query || "").trim();
    if (!q) return [];
    const limit = Math.min(12, Math.max(1, Number(ctx.limit || 8)));
    const url = `https://vimeo.com/search?q=${encodeURIComponent(q)}`;
    const { data: html } = await executeSourceRequest("vimeo", url, ctx, "text");

    const results = [];
    const seen = new Set();
    // Vimeo search embeds JSON hydration clips or links `/123456789`
    const clipRe = /"clip":\s*\{[^}]*"uri":"\/videos\/(\d+)"[^}]*"name":"([^"]+)"/g;
    let m;
    while ((m = clipRe.exec(html)) && results.length < limit) {
      const id = m[1];
      if (seen.has(id)) continue;
      seen.add(id);
      results.push({
        id: `vimeo:${id}`,
        sourceId: "vimeo",
        platform: "vimeo",
        videoId: id,
        title: m[2].replace(/\\"/g, '"'),
        creator: "Vimeo",
        sourceUrl: this.canonicalUrl(id),
        embedUrl: this.embedUrlFor(id),
        src: `vimeo/${id}`,
        poster: "",
        durationSec: 0,
        fromRemote: true,
      });
    }

    // Secondary anchor scan if clip hydration pattern absent
    if (results.length === 0) {
      const hrefRe = /href="\/(\d{6,12})"[^>]*>([^<]{3,140})</g;
      while ((m = hrefRe.exec(html)) && results.length < limit) {
        const id = m[1];
        if (seen.has(id)) continue;
        seen.add(id);
        results.push({
          id: `vimeo:${id}`,
          sourceId: "vimeo",
          platform: "vimeo",
          videoId: id,
          title: m[2].trim(),
          creator: "Vimeo",
          sourceUrl: this.canonicalUrl(id),
          embedUrl: this.embedUrlFor(id),
          src: `vimeo/${id}`,
          poster: "",
          durationSec: 0,
          fromRemote: true,
        });
      }
    }
    return results;
  },

  async getMetadata(videoUrlOrId, ctx = {}) {
    const videoId = this.extractVideoId(videoUrlOrId);
    const sourceUrl = this.canonicalUrl(videoId) || String(videoUrlOrId || "");
    if (!videoId) return { sourceId: "vimeo", platform: "vimeo", videoId: "", sourceUrl, title: sourceUrl };

    try {
      const { data: oembed } = await executeSourceRequest(
        "vimeo",
        `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(sourceUrl)}`,
        ctx,
        "json",
      );
      if (oembed) {
        return {
          sourceId: "vimeo",
          platform: "vimeo",
          videoId,
          title: oembed.title || `Vimeo Video (${videoId})`,
          creator: oembed.author_name || "Vimeo",
          description: oembed.description || "",
          sourceUrl,
          embedUrl: this.embedUrlFor(videoId),
          poster: oembed.thumbnail_url || "",
          durationSec: Number(oembed.duration) || 0,
        };
      }
    } catch {
      // Fallback below
    }

    return {
      sourceId: "vimeo",
      platform: "vimeo",
      videoId,
      title: `Vimeo Video (${videoId})`,
      creator: "Vimeo",
      sourceUrl,
      embedUrl: this.embedUrlFor(videoId),
      poster: "",
      durationSec: 0,
    };
  },

  async resolveStreams(videoUrlOrId, ctx = {}) {
    const videoId = this.extractVideoId(videoUrlOrId);
    const sourceUrl = this.canonicalUrl(videoId) || String(videoUrlOrId || "");
    if (!videoId) {
      return buildStandardPlaybackPlan({
        sourceId: "vimeo",
        sourceUrl,
        title: "Vimeo",
        fallbackReason: "Invalid Vimeo video ID.",
      });
    }

    let fallbackReason = "";
    try {
      const { data: cfg } = await executeSourceRequest(
        "vimeo",
        `https://player.vimeo.com/video/${encodeURIComponent(videoId)}/config`,
        ctx,
        "json",
      );
      const files = cfg?.request?.files || {};
      const progressive = Array.isArray(files.progressive)
        ? files.progressive
            .filter((f) => f?.url)
            .map((f) => ({
              src: f.url,
              type: f.mime || "video/mp4",
              format: "mp4",
              height: Number(f.height) || 0,
              width: Number(f.width) || 0,
              qualityLabel: f.quality || (f.height ? `${f.height}p` : "MP4"),
            }))
            .sort((a, b) => (b.height || 0) - (a.height || 0))
        : [];

      const hlsCdns = files?.hls?.cdns || {};
      const defaultCdn = files?.hls?.default_cdn || Object.keys(hlsCdns)[0];
      const hlsUrl = (defaultCdn && hlsCdns[defaultCdn]?.url) || "";
      const textTracks = Array.isArray(cfg?.request?.text_tracks)
        ? cfg.request.text_tracks
            .filter((t) => t?.url)
            .map((t) => ({
              src: t.url.startsWith("/") ? `https://player.vimeo.com${t.url}` : t.url,
              label: t.label || t.lang || "Subtitles",
              language: t.lang || "en",
              kind: t.kind || "subtitles",
            }))
        : [];

      const thumbs = cfg?.video?.thumbs || {};
      const poster = thumbs["1280"] || thumbs["960"] || thumbs["640"] || thumbs.base || "";

      if (progressive.length > 0 || hlsUrl) {
        return buildStandardPlaybackPlan({
          sourceId: "vimeo",
          videoId,
          sourceUrl,
          title: cfg?.video?.title || `Vimeo Video (${videoId})`,
          creator: cfg?.video?.owner?.name || "Vimeo",
          poster,
          durationSec: Number(cfg?.video?.duration) || 0,
          streams: progressive,
          hlsUrl,
          subtitles: textTracks,
          embedUrl: this.embedUrlFor(videoId),
          vidstackSrc: `vimeo/${videoId}`,
        });
      }
      fallbackReason = "Vimeo player config contained no progressive/HLS stream URLs.";
    } catch (err) {
      fallbackReason = err?.message || "Vimeo stream config blocked or private.";
    }

    const meta = await this.getMetadata(videoId, ctx);
    return buildStandardPlaybackPlan({
      sourceId: "vimeo",
      videoId,
      sourceUrl,
      title: meta.title,
      creator: meta.creator,
      poster: meta.poster,
      durationSec: meta.durationSec,
      embedUrl: this.embedUrlFor(videoId),
      vidstackSrc: `vimeo/${videoId}`,
      fallbackReason: `${fallbackReason} Falling back to clean Vimeo embed.`,
    });
  },

  async getRelated(meta, ctx = {}) {
    if (!meta?.title) return [];
    try {
      return await this.search(meta.title, { ...ctx, limit: 4 });
    } catch {
      return [];
    }
  },

  async checkHealth(ctx = {}) {
    const started = Date.now();
    try {
      await executeSourceRequest(
        "vimeo",
        "https://vimeo.com/api/oembed.json?url=https%3A%2F%2Fvimeo.com%2F76979871",
        { ...ctx, maxRetries: 0 },
        "json",
      );
      return { sourceId: "vimeo", status: "healthy", latencyMs: Date.now() - started, detail: "oEmbed OK" };
    } catch (err) {
      return { sourceId: "vimeo", status: "unhealthy", latencyMs: Date.now() - started, detail: err.message };
    }
  },
};
