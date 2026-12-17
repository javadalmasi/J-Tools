/**
 * Independent Source Adapter: YouTube (via Multi-Instance Invidious + oEmbed + nocookie embed fallback)
 */
import {
  buildStandardPlaybackPlan,
  executeSourceRequest,
} from "./base.js";
import {
  requestWithInvidiousFailover,
  parseInvidiousVideoPayload,
  pickInvidiousThumbnail,
  probeInvidiousInstance,
  DEFAULT_INVIDIOUS_INSTANCES,
  normalizeInvidiousInstances,
} from "../invidious.js";

const ID_RE = /^[a-zA-Z0-9_-]{6,20}$/;

export const youtubeAdapter = {
  id: "youtube",
  name: "YouTube",
  hosts: ["youtube.com", "youtu.be", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"],
  searchSupported: true,

  matchUrl(rawUrl) {
    const s = String(rawUrl || "").trim().toLowerCase();
    if (s.startsWith("youtube/")) return true;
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
    if (raw.startsWith("youtube/")) {
      const id = raw.slice("youtube/".length).split(/[/?#]/)[0];
      return ID_RE.test(id) ? id : "";
    }
    if (ID_RE.test(raw) && !raw.includes(".") && !raw.includes("/")) return raw;
    try {
      const u = new URL(raw.includes("://") ? raw : `https://${raw}`);
      const host = u.hostname.replace(/^www\./, "").toLowerCase();
      if (host === "youtu.be") {
        const seg = u.pathname.split("/").filter(Boolean)[0] || "";
        return ID_RE.test(seg) ? seg : "";
      }
      if (u.pathname.startsWith("/shorts/") || u.pathname.startsWith("/embed/") || u.pathname.startsWith("/live/")) {
        const seg = u.pathname.split("/")[2] || "";
        return ID_RE.test(seg) ? seg : "";
      }
      const v = u.searchParams.get("v") || "";
      return ID_RE.test(v) ? v : "";
    } catch {
      return "";
    }
  },

  canonicalUrl(videoId) {
    return videoId ? `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}` : "";
  },

  embedUrlFor(videoId) {
    return videoId ? `https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?rel=0` : "";
  },

  async search(query, ctx = {}) {
    const q = String(query || "").trim();
    if (!q) return [];
    const limit = Math.min(20, Math.max(1, Number(ctx.limit || 10)));
    const { data, instanceUrl } = await requestWithInvidiousFailover(
      `/api/v1/search?q=${encodeURIComponent(q)}&type=video`,
      ctx,
    );
    const rows = Array.isArray(data) ? data : [];
    return rows
      .filter((r) => r?.videoId && r?.title)
      .slice(0, limit)
      .map((r) => ({
        id: `youtube:${r.videoId}`,
        sourceId: "youtube",
        platform: "youtube",
        videoId: r.videoId,
        title: r.title,
        creator: r.author || "YouTube",
        sourceUrl: this.canonicalUrl(r.videoId),
        embedUrl: this.embedUrlFor(r.videoId),
        src: `youtube/${r.videoId}`,
        poster: pickInvidiousThumbnail(r.videoThumbnails, r.videoId),
        durationSec: Number(r.lengthSeconds) || 0,
        publishedAt: r.published ? Number(r.published) * 1000 : 0,
        viewCount: Number(r.viewCount) || 0,
        viaInstance: instanceUrl,
        fromRemote: true,
      }));
  },

  async getMetadata(videoUrlOrId, ctx = {}) {
    const videoId = this.extractVideoId(videoUrlOrId);
    const sourceUrl = this.canonicalUrl(videoId) || String(videoUrlOrId || "");
    if (!videoId) {
      return { sourceId: "youtube", platform: "youtube", videoId: "", sourceUrl, title: sourceUrl };
    }

    try {
      const { data, instanceUrl } = await requestWithInvidiousFailover(
        `/api/v1/videos/${encodeURIComponent(videoId)}`,
        ctx,
      );
      const parsed = parseInvidiousVideoPayload(data, instanceUrl);
      if (parsed) {
        return {
          ...parsed,
          sourceUrl,
          embedUrl: this.embedUrlFor(videoId),
        };
      }
    } catch {
      // Fallback to YouTube oEmbed metadata cleanly
    }

    try {
      const { data: oembed } = await executeSourceRequest(
        "youtube",
        `https://www.youtube.com/oembed?url=${encodeURIComponent(sourceUrl)}&format=json`,
        ctx,
        "json",
      );
      if (oembed?.title) {
        return {
          sourceId: "youtube",
          platform: "youtube",
          videoId,
          title: oembed.title,
          creator: oembed.author_name || "YouTube",
          sourceUrl,
          embedUrl: this.embedUrlFor(videoId),
          poster: (oembed.thumbnail_url || "").replace(/hqdefault\.jpg$/, "maxresdefault.jpg") || pickInvidiousThumbnail([], videoId),
          durationSec: 0,
          streams: [],
          hlsUrl: "",
          subtitles: [],
          related: [],
        };
      }
    } catch {
      // Keep minimal base metadata
    }

    return {
      sourceId: "youtube",
      platform: "youtube",
      videoId,
      title: `YouTube Video (${videoId})`,
      creator: "YouTube",
      sourceUrl,
      embedUrl: this.embedUrlFor(videoId),
      poster: pickInvidiousThumbnail([], videoId),
      durationSec: 0,
      streams: [],
      hlsUrl: "",
      subtitles: [],
      related: [],
    };
  },

  async resolveStreams(videoUrlOrId, ctx = {}) {
    const videoId = this.extractVideoId(videoUrlOrId);
    const sourceUrl = this.canonicalUrl(videoId) || String(videoUrlOrId || "");
    if (!videoId) {
      return buildStandardPlaybackPlan({
        sourceId: "youtube",
        sourceUrl,
        title: "YouTube",
        fallbackReason: "Could not extract valid YouTube video ID.",
      });
    }

    let invidiousErr = "";
    try {
      const { data, instanceUrl } = await requestWithInvidiousFailover(
        `/api/v1/videos/${encodeURIComponent(videoId)}`,
        ctx,
      );
      const parsed = parseInvidiousVideoPayload(data, instanceUrl);
      if (parsed && (parsed.streams.length > 0 || parsed.hlsUrl)) {
        return {
          ...buildStandardPlaybackPlan({
            ...parsed,
            sourceUrl,
            embedUrl: this.embedUrlFor(videoId),
            vidstackSrc: `youtube/${videoId}`,
          }),
          related: parsed.related,
          viaInstance: instanceUrl,
        };
      }
      invidiousErr = "Invidious returned metadata without direct formatStreams/HLS URLs.";
    } catch (err) {
      invidiousErr = err?.message || "Invidious extraction failed.";
    }

    const meta = await this.getMetadata(videoId, ctx);
    return {
      ...buildStandardPlaybackPlan({
        sourceId: "youtube",
        videoId,
        sourceUrl,
        title: meta.title,
        creator: meta.creator,
        poster: meta.poster,
        durationSec: meta.durationSec,
        embedUrl: this.embedUrlFor(videoId),
        vidstackSrc: `youtube/${videoId}`,
        fallbackReason: invidiousErr || "Using Vidstack YouTube nocookie embed fallback.",
      }),
      related: meta.related || [],
    };
  },

  async getRelated(meta, ctx = {}) {
    if (Array.isArray(meta?.related) && meta.related.length > 0) return meta.related;
    if (meta?.title) {
      try {
        return await this.search(meta.title, { ...ctx, limit: 6 });
      } catch {
        return [];
      }
    }
    return [];
  },

  async checkHealth(ctx = {}) {
    const instances = normalizeInvidiousInstances(ctx.invidiousInstances || DEFAULT_INVIDIOUS_INSTANCES)
      .filter((i) => i.enabled !== false)
      .slice(0, 3);
    for (const inst of instances) {
      const res = await probeInvidiousInstance(inst.url, ctx);
      if (res.ok) {
        return {
          sourceId: "youtube",
          status: "healthy",
          latencyMs: res.latencyMs,
          detail: `Via ${inst.url.replace(/^https?:\/\//, "")}`,
        };
      }
    }
    return {
      sourceId: "youtube",
      status: "degraded",
      latencyMs: 0,
      detail: "Public Invidious instances unreachable or challenged; nocookie embed fallback active.",
    };
  },
};
