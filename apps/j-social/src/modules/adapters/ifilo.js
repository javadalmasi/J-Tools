/**
 * Independent Source Adapter: iFilo (https://ifilo.net/)
 */
import { executeSourceRequest, extractCommonMetadataFromHtml } from "./base.js";
import { parseVideoCardsFromHtml, resolveVideoPageAndEmbed } from "./iranian-common.js";

export const ifiloAdapter = {
  id: "ifilo",
  name: "iFilo",
  hosts: ["ifilo.net"],
  searchSupported: true,

  matchUrl(rawUrl) {
    try {
      const s = String(rawUrl || "").trim().toLowerCase();
      const host = new URL(s.includes("://") ? s : `https://${s}`).hostname.replace(/^www\./, "");
      return host === "ifilo.net" || host.endsWith(".ifilo.net");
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
    return videoId ? `https://ifilo.net/v/${encodeURIComponent(videoId)}` : "";
  },

  embedUrlFor(videoId) {
    return videoId ? `https://ifilo.net/embed/${encodeURIComponent(videoId)}` : "";
  },

  async search(query, ctx = {}) {
    const q = String(query || "").trim();
    if (!q) return [];
    const limit = Math.min(12, Math.max(1, Number(ctx.limit || 8)));
    const { data: html } = await executeSourceRequest(
      "ifilo",
      `https://ifilo.net/search?q=${encodeURIComponent(q)}`,
      ctx,
      "text",
    );
    return parseVideoCardsFromHtml(html, {
      sourceId: "ifilo",
      baseUrl: "https://ifilo.net",
      hrefRe: /(?:https?:\/\/(?:www\.)?ifilo\.net)?\/v\/[a-zA-Z0-9_-]+/,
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
      const { data: html } = await executeSourceRequest("ifilo", sourceUrl, ctx, "text");
      const meta = extractCommonMetadataFromHtml(html, sourceUrl);
      return {
        sourceId: "ifilo",
        platform: "ifilo",
        videoId,
        sourceUrl,
        embedUrl: this.embedUrlFor(videoId),
        ...meta,
        title: meta.title || `iFilo Video (${videoId})`,
        creator: meta.creator || "iFilo",
      };
    } catch {
      return {
        sourceId: "ifilo",
        platform: "ifilo",
        videoId,
        sourceUrl,
        embedUrl: this.embedUrlFor(videoId),
        title: `iFilo Video (${videoId})`,
        creator: "iFilo",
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
      await executeSourceRequest("ifilo", "https://ifilo.net/", { ...ctx, maxRetries: 0 }, "text");
      return { sourceId: "ifilo", status: "healthy", latencyMs: Date.now() - started, detail: "Reachable" };
    } catch (err) {
      return { sourceId: "ifilo", status: "unhealthy", latencyMs: Date.now() - started, detail: err.message };
    }
  },
};
