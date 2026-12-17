/**
 * Independent Source Adapter: Tamasha (https://tamasha.com/)
 */
import { executeSourceRequest, extractCommonMetadataFromHtml } from "./base.js";
import { parseVideoCardsFromHtml, resolveVideoPageAndEmbed } from "./iranian-common.js";

export const tamashaAdapter = {
  id: "tamasha",
  name: "Tamasha",
  hosts: ["tamasha.com"],
  searchSupported: true,

  matchUrl(rawUrl) {
    try {
      const s = String(rawUrl || "").trim().toLowerCase();
      const host = new URL(s.includes("://") ? s : `https://${s}`).hostname.replace(/^www\./, "");
      return host === "tamasha.com" || host.endsWith(".tamasha.com");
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
    return videoId ? `https://tamasha.com/v/${encodeURIComponent(videoId)}` : "";
  },

  embedUrlFor(videoId) {
    return videoId ? `https://tamasha.com/embed/${encodeURIComponent(videoId)}` : "";
  },

  async search(query, ctx = {}) {
    const q = String(query || "").trim();
    if (!q) return [];
    const limit = Math.min(12, Math.max(1, Number(ctx.limit || 8)));
    const { data: html } = await executeSourceRequest(
      "tamasha",
      `https://tamasha.com/search?q=${encodeURIComponent(q)}`,
      ctx,
      "text",
    );
    return parseVideoCardsFromHtml(html, {
      sourceId: "tamasha",
      baseUrl: "https://tamasha.com",
      hrefRe: /(?:https?:\/\/(?:www\.)?tamasha\.com)?\/v\/[a-zA-Z0-9_-]+/,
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
      const { data: html } = await executeSourceRequest("tamasha", sourceUrl, ctx, "text");
      const meta = extractCommonMetadataFromHtml(html, sourceUrl);
      return {
        sourceId: "tamasha",
        platform: "tamasha",
        videoId,
        sourceUrl,
        embedUrl: this.embedUrlFor(videoId),
        ...meta,
        title: meta.title || `Tamasha Video (${videoId})`,
        creator: meta.creator || "Tamasha",
      };
    } catch {
      return {
        sourceId: "tamasha",
        platform: "tamasha",
        videoId,
        sourceUrl,
        embedUrl: this.embedUrlFor(videoId),
        title: `Tamasha Video (${videoId})`,
        creator: "Tamasha",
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
      await executeSourceRequest("tamasha", "https://tamasha.com/", { ...ctx, maxRetries: 0 }, "text");
      return { sourceId: "tamasha", status: "healthy", latencyMs: Date.now() - started, detail: "Reachable" };
    } catch (err) {
      return { sourceId: "tamasha", status: "unhealthy", latencyMs: Date.now() - started, detail: err.message };
    }
  },
};
