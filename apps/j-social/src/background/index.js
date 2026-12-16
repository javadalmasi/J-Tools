/**
 * J Social MV3 background controller.
 * Manages Focus Mode settings, Vidstack Studio saved library, live video metadata
 * enrichment (Aparat API, YouTube/Vimeo oEmbed, OG tags), title-based cross-platform
 * suggestions, timestamp bookmarks, notes, and tab broadcasting.
 */
import { createKV } from "../core/storage/kv.js";
import {
  DEFAULT_SOCIAL_SETTINGS,
  SEED_MEDIA_LIBRARY,
  detectPlatform,
  normalizeMediaInput,
  computeRelatedSuggestions,
  buildFocusCSS,
} from "../modules/social.js";

const kv = createKV(browser.storage.local);
const SETTINGS_KEY = "jsocial.settings";
const LIBRARY_KEY = "jsocial.library";

let settings = { ...DEFAULT_SOCIAL_SETTINGS };
let library = SEED_MEDIA_LIBRARY.map((item) => ({ ...item, bookmarks: [...(item.bookmarks || [])] }));

async function loadState() {
  const [savedSettings, savedLibrary] = await Promise.all([
    kv.get(SETTINGS_KEY, null),
    kv.get(LIBRARY_KEY, null),
  ]);
  if (savedSettings) settings = { ...DEFAULT_SOCIAL_SETTINGS, ...savedSettings };
  if (Array.isArray(savedLibrary) && savedLibrary.length > 0) {
    // Ensure seeded Iranian + global entries stay available when upgrading older stored libraries
    const existingIds = new Set(savedLibrary.map((i) => i.id));
    const missingSeeds = SEED_MEDIA_LIBRARY.filter((s) => !existingIds.has(s.id));
    library = [...savedLibrary, ...missingSeeds];
  } else {
    await kv.set(LIBRARY_KEY, library);
  }
}

const ready = loadState();

async function persistSettings() {
  await kv.set(SETTINGS_KEY, settings);
}

async function persistLibrary() {
  await kv.set(LIBRARY_KEY, library);
}

async function fetchJsonSafe(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchTextSafe(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return "";
    return await res.text();
  } catch {
    return "";
  } finally {
    clearTimeout(timer);
  }
}

function extractMetaTag(html, key) {
  const re1 = new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["']`, "i");
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["']`, "i");
  return (re1.exec(html)?.[1] || re2.exec(html)?.[1] || "").trim();
}

async function enrichMediaItem(item) {
  if (!item) return item;
  try {
    if (item.platform === "aparat" && item.videoId) {
      const api = await fetchJsonSafe(
        `https://www.aparat.com/etc/api/video/videohash/${encodeURIComponent(item.videoId)}`,
      );
      const v = api?.video;
      if (v) {
        return {
          ...item,
          title: v.title || item.title,
          creator: v.sender_name || v.username || item.creator,
          poster: v.big_poster || v.small_poster || item.poster,
          src: v.file_link || item.src,
          durationSec: Number(v.duration) || item.durationSec,
        };
      }
    } else if (item.platform === "youtube" && item.sourceUrl) {
      const oembed = await fetchJsonSafe(
        `https://www.youtube.com/oembed?url=${encodeURIComponent(item.sourceUrl)}&format=json`,
      );
      if (oembed) {
        return {
          ...item,
          title: oembed.title || item.title,
          creator: oembed.author_name || item.creator,
          poster: (oembed.thumbnail_url || "").replace(/hqdefault\.jpg$/, "maxresdefault.jpg") || item.poster,
        };
      }
    } else if (item.platform === "vimeo" && item.sourceUrl) {
      const oembed = await fetchJsonSafe(
        `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(item.sourceUrl)}`,
      );
      if (oembed) {
        return {
          ...item,
          title: oembed.title || item.title,
          creator: oembed.author_name || item.creator,
          poster: oembed.thumbnail_url || item.poster,
          durationSec: Number(oembed.duration) || item.durationSec,
        };
      }
    } else if (/^https?:\/\//i.test(item.sourceUrl || "")) {
      const html = await fetchTextSafe(item.sourceUrl);
      if (html) {
        const ogTitle = extractMetaTag(html, "og:title") || /<title>([^<]+)<\/title>/i.exec(html)?.[1]?.trim();
        const ogImage = extractMetaTag(html, "og:image");
        return {
          ...item,
          title: ogTitle || item.title,
          poster: ogImage || item.poster,
        };
      }
    }
  } catch {
    // Keep offline fallback metadata cleanly
  }
  return item;
}

async function fetchExternalSuggestions(title) {
  const q = String(title || "").trim().slice(0, 60);
  if (!q) return [];
  const data = await fetchJsonSafe(
    `https://www.aparat.com/etc/api/videoBySearch/text/${encodeURIComponent(q)}/perpage/6`,
    3500,
  );
  const rows = Array.isArray(data?.videobysearch) ? data.videobysearch : [];
  return rows
    .filter((r) => r?.uid && r?.title)
    .map((r) => ({
      id: `aparat-s-${r.uid}`,
      platform: "aparat",
      videoId: r.uid,
      title: r.title,
      creator: r.sender_name || r.username || "Aparat",
      sourceUrl: `https://www.aparat.com/v/${r.uid}`,
      embedUrl: `https://www.aparat.com/video/video/embed/videohash/${r.uid}/vt/frame`,
      src: r.file_link || `https://www.aparat.com/v/${r.uid}`,
      poster: r.big_poster || r.small_poster || "",
      posterFallback: "",
      durationSec: Number(r.duration) || 0,
      fromRemote: true,
    }));
}

async function broadcastCssToTabs() {
  try {
    const tabs = await browser.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id || !tab.url || !tab.url.startsWith("http")) continue;
      const platform = detectPlatform(tab.url);
      if (platform === "direct") continue;
      const css = buildFocusCSS(platform, settings);
      browser.tabs.sendMessage(tab.id, { type: "social:applyCss", payload: { css } }).catch(() => {});
    }
  } catch {
    // Ignore tabs query failures on restricted tabs
  }
}

async function getActiveTabInfo() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url || "";
  return {
    tabId: tab?.id || null,
    url,
    title: tab?.title || "",
    platform: detectPlatform(url),
  };
}

browser.runtime.onMessage.addListener(async (msg) => {
  await ready;
  const { type, payload = {} } = msg || {};

  try {
    switch (type) {
      case "settings:get":
        return { ok: true, data: { ...settings } };

      case "settings:set":
        settings = { ...settings, ...payload };
        await persistSettings();
        await broadcastCssToTabs();
        return { ok: true, data: { ...settings } };

      case "social:cssForUrl": {
        const platform = detectPlatform(payload.url || "");
        return { ok: true, data: { platform, css: buildFocusCSS(platform, settings) } };
      }

      case "social:state": {
        const active = await getActiveTabInfo();
        return {
          ok: true,
          data: {
            settings: { ...settings },
            active,
            libraryCount: library.length,
            watchLaterCount: library.filter((i) => i.watchLater).length,
          },
        };
      }

      case "social:library":
        return { ok: true, data: { items: library, settings: { ...settings } } };

      case "social:addUrl": {
        const base = normalizeMediaInput(payload.url, payload.title || "", payload.extra || {});
        if (!base) return { ok: false, error: { message: "Invalid media URL" } };
        const existing = library.find((x) => x.src === base.src || x.sourceUrl === base.sourceUrl);
        if (existing) {
          existing.savedAt = Date.now();
          await persistLibrary();
          return { ok: true, data: { item: existing, items: library } };
        }
        const item = await enrichMediaItem(base);
        library.unshift(item);
        await persistLibrary();
        return { ok: true, data: { item, items: library } };
      }

      case "social:fetchMeta": {
        const base = normalizeMediaInput(payload.url, payload.title || "");
        if (!base) return { ok: false, error: { message: "Invalid media URL" } };
        const enriched = await enrichMediaItem(base);
        return { ok: true, data: enriched };
      }

      case "social:suggestions": {
        const active =
          library.find((i) => i.id === payload.id) ||
          (payload.title ? { id: payload.id, title: payload.title, platform: payload.platform || "" } : library[0]);
        const remote = await fetchExternalSuggestions(active?.title || "");
        const suggestions = computeRelatedSuggestions(active, library, remote, 8);
        return { ok: true, data: { suggestions } };
      }

      case "social:saveCurrentTab": {
        const active = await getActiveTabInfo();
        const base = normalizeMediaInput(active.url || "https://files.vidstack.io/sprite-fight/720p.mp4", active.title);
        if (!base) return { ok: false, error: { message: "Cannot save current page URL" } };
        const item = await enrichMediaItem(base);
        library.unshift(item);
        await persistLibrary();
        return { ok: true, data: { item, items: library } };
      }

      case "social:updateItem": {
        const idx = library.findIndex((i) => i.id === payload.id);
        if (idx < 0) return { ok: false, error: { message: "Item not found" } };
        library[idx] = { ...library[idx], ...payload.patch };
        await persistLibrary();
        return { ok: true, data: { item: library[idx], items: library } };
      }

      case "social:removeItem": {
        library = library.filter((i) => i.id !== payload.id);
        await persistLibrary();
        return { ok: true, data: { items: library } };
      }

      case "social:addBookmark": {
        const item = library.find((i) => i.id === payload.id);
        if (!item) return { ok: false, error: { message: "Item not found" } };
        const bm = {
          id: `bm-${Date.now()}`,
          time: Math.max(0, Math.floor(Number(payload.time) || 0)),
          label: String(payload.label || "").trim() || `Bookmark`,
        };
        item.bookmarks = [...(item.bookmarks || []), bm].sort((a, b) => a.time - b.time);
        await persistLibrary();
        return { ok: true, data: { item, items: library } };
      }

      case "social:removeBookmark": {
        const item = library.find((i) => i.id === payload.id);
        if (!item) return { ok: false, error: { message: "Item not found" } };
        item.bookmarks = (item.bookmarks || []).filter((b) => b.id !== payload.bookmarkId);
        await persistLibrary();
        return { ok: true, data: { item, items: library } };
      }

      case "social:openStudio": {
        const studioUrl = browser.runtime.getURL("src/studio/index.html");
        await browser.tabs.create({ url: studioUrl });
        return { ok: true, data: { opened: true } };
      }

      default:
        return { ok: false, error: { message: `Unknown message: ${type}` } };
    }
  } catch (err) {
    return { ok: false, error: { message: err?.message || String(err) } };
  }
});
