/**
 * Independent Source Adapter: CafeVDO (Zarebin) — cafevdo.zarebin.ir, cafevdo.ir, cafevdo.com, cafevideo.ir
 */
import { executeSourceRequest, extractCommonMetadataFromHtml } from "./base.js";
import { parseVideoCardsFromHtml, resolveVideoPageAndEmbed } from "./iranian-common.js";

export const cafevdoAdapter = {
  id: "cafevideo",
  aliases: ["cafevdo"],
  name: "CafeVDO",
  hosts: ["cafevdo.zarebin.ir", "cafevdo.ir", "cafevdo.com", "cafevido.com", "cafevideo.ir"],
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
    if (/^[a-zA-Z0-9_-]{3,32}$/.test(raw) && !raw.includes(".")) return raw;
    try {
      const u = new URL(raw.includes("://") ? raw : `https://${raw}`);
      const qv = u.searchParams.get("v") || u.searchParams.get("id");
      if (qv) return qv;
      const segs = u.pathname.split("/").filter(Boolean);
      const idx = segs.findIndex((s) => s === "v" || s === "video" || s === "embed" || s === "watch");
      if (idx >= 0 && segs[idx + 1]) return segs[idx + 1];
      return segs[segs.length - 1] || "";
    } catch {
      return "";
    }
  },

  _preferHost(rawUrl = "") {
    const s = String(rawUrl || "").toLowerCase();
    if (s.includes("cafevdo.ir")) return "cafevdo.ir";
    if (s.includes("cafevdo.com")) return "www.cafevdo.com";
    if (s.includes("cafevideo.ir")) return "cafevideo.ir";
    return "cafevdo.zarebin.ir";
  },

  canonicalUrl(videoId, rawUrl = "") {
    if (!videoId) return "";
    const host = this._preferHost(rawUrl);
    if (host === "www.cafevdo.com" || host === "cafevideo.ir") {
      return `https://${host}/v/${encodeURIComponent(videoId)}`;
    }
    return `https://${host}/video/${encodeURIComponent(videoId)}`;
  },

  embedUrlFor(videoId, rawUrl = "") {
    if (!videoId) return "";
    const host = this._preferHost(rawUrl);
    return `https://${host}/embed/${encodeURIComponent(videoId)}`;
  },

  async search(query, ctx = {}) {
    const q = String(query || "").trim();
    if (!q) return [];
    const limit = Math.min(12, Math.max(1, Number(ctx.limit || 8)));
    const endpoints = [
      `https://cafevdo.zarebin.ir/search?q=${encodeURIComponent(q)}`,
      `https://cafevdo.ir/search?q=${encodeURIComponent(q)}`,
    ];
    let lastErr = null;
    for (const url of endpoints) {
      try {
        const { data: html } = await executeSourceRequest("cafevideo", url, ctx, "text");
        const baseUrl = new URL(url).origin;
        const cards = parseVideoCardsFromHtml(html, {
          sourceId: "cafevideo",
          baseUrl,
          hrefRe: /(?:https?:\/\/(?:www\.)?(?:cafevdo\.zarebin\.ir|cafevdo\.ir|cafevdo\.com|cafevideo\.ir))?\/(?:v|video|watch)\/[a-zA-Z0-9_-]+/,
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
      const { data: html } = await executeSourceRequest("cafevideo", sourceUrl, ctx, "text");
      const meta = extractCommonMetadataFromHtml(html, sourceUrl);
      return {
        sourceId: "cafevideo",
        platform: "cafevideo",
        videoId,
        sourceUrl,
        embedUrl: this.embedUrlFor(videoId, sourceUrl),
        ...meta,
        title: meta.title || `CafeVDO Video (${videoId})`,
        creator: meta.creator || "CafeVDO",
      };
    } catch {
      return {
        sourceId: "cafevideo",
        platform: "cafevideo",
        videoId,
        sourceUrl,
        embedUrl: this.embedUrlFor(videoId, sourceUrl),
        title: `CafeVDO Video (${videoId})`,
        creator: "CafeVDO",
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
    for (const probeUrl of ["https://cafevdo.zarebin.ir/", "https://cafevdo.ir/"]) {
      try {
        await executeSourceRequest("cafevideo", probeUrl, { ...ctx, maxRetries: 0 }, "text");
        return { sourceId: "cafevideo", status: "healthy", latencyMs: Date.now() - started, detail: probeUrl };
      } catch {
        // try next host
      }
    }
    return {
      sourceId: "cafevideo",
      status: "unhealthy",
      latencyMs: Date.now() - started,
      detail: "CafeVDO endpoints unreachable",
    };
  },
};
