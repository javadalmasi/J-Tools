/**
 * Independent Source Adapter: Varzesh3 Video (https://video.varzesh3.ir/ & https://video.varzesh3.com/)
 */
import { executeSourceRequest, extractCommonMetadataFromHtml } from "./base.js";
import { parseVideoCardsFromHtml, resolveVideoPageAndEmbed } from "./iranian-common.js";

export const varzesh3Adapter = {
  id: "varzesh3video",
  aliases: ["varzesh3"],
  name: "Varzesh3 Video",
  hosts: ["video.varzesh3.ir", "video.varzesh3.com", "varzesh3.ir", "varzesh3.com"],
  searchSupported: true,

  matchUrl(rawUrl) {
    try {
      const s = String(rawUrl || "").trim().toLowerCase();
      const host = new URL(s.includes("://") ? s : `https://${s}`).hostname.replace(/^www\./, "");
      return this.hosts.some((h) => host === h || host.endsWith(`.${h}`));
    } catch {
      return false;
    }
  },

  extractVideoId(urlOrId) {
    const raw = String(urlOrId || "").trim();
    if (!raw) return "";
    if (/^\d{4,12}$/.test(raw)) return raw;
    try {
      const u = new URL(raw.includes("://") ? raw : `https://${raw}`);
      const segs = u.pathname.split("/").filter(Boolean);
      const idx = segs.findIndex((s) => s === "video" || s === "watch" || s === "embed");
      if (idx >= 0 && segs[idx + 1]) return segs[idx + 1];
      return segs.find((s) => /^\d+$/.test(s)) || segs[segs.length - 1] || "";
    } catch {
      return "";
    }
  },

  _preferHost(rawUrl = "") {
    return String(rawUrl || "").toLowerCase().includes("varzesh3.com") ? "video.varzesh3.com" : "video.varzesh3.ir";
  },

  canonicalUrl(videoId, rawUrl = "") {
    if (!videoId) return "";
    return `https://${this._preferHost(rawUrl)}/video/${encodeURIComponent(videoId)}`;
  },

  embedUrlFor(videoId, rawUrl = "") {
    if (!videoId) return "";
    return `https://${this._preferHost(rawUrl)}/embed/${encodeURIComponent(videoId)}`;
  },

  async search(query, ctx = {}) {
    const q = String(query || "").trim();
    if (!q) return [];
    const limit = Math.min(12, Math.max(1, Number(ctx.limit || 8)));
    const endpoints = [
      `https://video.varzesh3.ir/search?q=${encodeURIComponent(q)}`,
      `https://video.varzesh3.com/search?q=${encodeURIComponent(q)}`,
    ];
    let lastErr = null;
    for (const url of endpoints) {
      try {
        const { data: html } = await executeSourceRequest("varzesh3video", url, ctx, "text");
        const baseUrl = new URL(url).origin;
        const cards = parseVideoCardsFromHtml(html, {
          sourceId: "varzesh3video",
          baseUrl,
          hrefRe: /(?:https?:\/\/video\.varzesh3\.(?:ir|com))?\/video\/\d+/,
          extractVideoId: (u) => this.extractVideoId(u),
          canonicalUrl: (id) => this.canonicalUrl(id, baseUrl),
          embedUrlFor: (id) => this.embedUrlFor(id, baseUrl),
          limit,
        });
        if (cards.length > 0) return cards;
      } catch (err) {
        lastErr = err;
      }
    }
    if (lastErr) throw lastErr;
    return [];
  },

  async getMetadata(videoUrlOrId, ctx = {}) {
    const videoId = this.extractVideoId(videoUrlOrId);
    const sourceUrl = /^https?:\/\//i.test(String(videoUrlOrId || ""))
      ? String(videoUrlOrId)
      : this.canonicalUrl(videoId);
    try {
      const { data: html } = await executeSourceRequest("varzesh3video", sourceUrl, ctx, "text");
      const meta = extractCommonMetadataFromHtml(html, sourceUrl);
      return {
        sourceId: "varzesh3video",
        platform: "varzesh3video",
        videoId,
        sourceUrl,
        embedUrl: this.embedUrlFor(videoId, sourceUrl),
        ...meta,
        title: meta.title || `Varzesh3 Video (${videoId})`,
        creator: meta.creator || "Varzesh3 Video",
      };
    } catch {
      return {
        sourceId: "varzesh3video",
        platform: "varzesh3video",
        videoId,
        sourceUrl,
        embedUrl: this.embedUrlFor(videoId, sourceUrl),
        title: `Varzesh3 Video (${videoId})`,
        creator: "Varzesh3 Video",
        poster: "",
        durationSec: 0,
      };
    }
  },

  async resolveStreams(videoUrlOrId, ctx = {}) {
    const raw = String(videoUrlOrId || "");
    const vid = this.extractVideoId(raw);
    const adapterProxy = {
      ...this,
      canonicalUrl: (id) => (/^https?:\/\//i.test(raw) ? raw : this.canonicalUrl(id, raw)),
      embedUrlFor: (id) => this.embedUrlFor(id, raw),
    };
    return resolveVideoPageAndEmbed({ adapter: adapterProxy, videoUrlOrId: vid || raw, ctx });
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
    for (const probeUrl of ["https://video.varzesh3.ir/", "https://video.varzesh3.com/"]) {
      try {
        await executeSourceRequest("varzesh3video", probeUrl, { ...ctx, maxRetries: 0 }, "text");
        return { sourceId: "varzesh3video", status: "healthy", latencyMs: Date.now() - started, detail: probeUrl };
      } catch {
        // try next mirror
      }
    }
    return {
      sourceId: "varzesh3video",
      status: "unhealthy",
      latencyMs: Date.now() - started,
      detail: "Varzesh3 Video unreachable",
    };
  },
};
