/**
 * Independent Source Adapter: Namasha (https://www.namasha.com/)
 */
import { executeSourceRequest, extractCommonMetadataFromHtml } from "./base.js";
import { parseVideoCardsFromHtml, resolveVideoPageAndEmbed } from "./iranian-common.js";

export const namashaAdapter = {
  id: "namasha",
  name: "Namasha",
  hosts: ["namasha.com"],
  searchSupported: true,

  matchUrl(rawUrl) {
    try {
      const s = String(rawUrl || "").trim().toLowerCase();
      const host = new URL(s.includes("://") ? s : `https://${s}`).hostname.replace(/^www\./, "");
      return host === "namasha.com" || host.endsWith(".namasha.com");
    } catch {
      return false;
    }
  },

  extractVideoId(urlOrId) {
    const raw = String(urlOrId || "").trim();
    if (!raw) return "";
    if (/^[a-zA-Z0-9_-]{3,28}$/.test(raw) && !raw.includes(".")) return raw;
    try {
      const u = new URL(raw.includes("://") ? raw : `https://${raw}`);
      const segs = u.pathname.split("/").filter(Boolean);
      const idx = segs.findIndex((s) => s === "v" || s === "video" || s === "embed");
      if (idx >= 0 && segs[idx + 1]) return segs[idx + 1];
      return segs[segs.length - 1] || "";
    } catch {
      return "";
    }
  },

  canonicalUrl(videoId) {
    return videoId ? `https://www.namasha.com/v/${encodeURIComponent(videoId)}` : "";
  },

  embedUrlFor(videoId) {
    return videoId ? `https://www.namasha.com/embed/${encodeURIComponent(videoId)}` : "";
  },

  async search(query, ctx = {}) {
    const q = String(query || "").trim();
    if (!q) return [];
    const limit = Math.min(12, Math.max(1, Number(ctx.limit || 8)));
    const { data: html } = await executeSourceRequest(
      "namasha",
      `https://www.namasha.com/search?q=${encodeURIComponent(q)}`,
      ctx,
      "text",
    );
    return parseVideoCardsFromHtml(html, {
      sourceId: "namasha",
      baseUrl: "https://www.namasha.com",
      hrefRe: /(?:https?:\/\/(?:www\.)?namasha\.com)?\/v\/[a-zA-Z0-9_-]+/,
      extractVideoId: (u) => this.extractVideoId(u),
      canonicalUrl: (id) => this.canonicalUrl(id),
      embedUrlFor: (id) => this.embedUrlFor(id),
      limit,
    });
  },

  async getMetadata(videoUrlOrId, ctx = {}) {
    const videoId = this.extractVideoId(videoUrlOrId);
    const sourceUrl = this.canonicalUrl(videoId) || String(videoUrlOrId || "");
    try {
      const { data: html } = await executeSourceRequest("namasha", sourceUrl, ctx, "text");
      const meta = extractCommonMetadataFromHtml(html, sourceUrl);
      return {
        sourceId: "namasha",
        platform: "namasha",
        videoId,
        sourceUrl,
        embedUrl: this.embedUrlFor(videoId),
        ...meta,
        title: meta.title || `Namasha Video (${videoId})`,
        creator: meta.creator || "Namasha",
      };
    } catch {
      return {
        sourceId: "namasha",
        platform: "namasha",
        videoId,
        sourceUrl,
        embedUrl: this.embedUrlFor(videoId),
        title: `Namasha Video (${videoId})`,
        creator: "Namasha",
        poster: "",
        durationSec: 0,
      };
    }
  },

  async resolveStreams(videoUrlOrId, ctx = {}) {
    return resolveVideoPageAndEmbed({ adapter: this, videoUrlOrId, ctx });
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
      await executeSourceRequest("namasha", "https://www.namasha.com/", { ...ctx, maxRetries: 0 }, "text");
      return { sourceId: "namasha", status: "healthy", latencyMs: Date.now() - started, detail: "Reachable" };
    } catch (err) {
      return { sourceId: "namasha", status: "unhealthy", latencyMs: Date.now() - started, detail: err.message };
    }
  },
};
