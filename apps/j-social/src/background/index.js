/**
 * J Social MV3 background controller.
 * Manages Focus Mode settings, Vidstack Studio saved library, timestamp bookmarks,
 * notes, and tab broadcasting.
 */
import { createKV } from "../core/storage/kv.js";
import {
  DEFAULT_SOCIAL_SETTINGS,
  SEED_MEDIA_LIBRARY,
  detectPlatform,
  normalizeMediaInput,
  buildFocusCSS,
} from "../modules/social.js";

const kv = createKV(browser.storage.local);
const SETTINGS_KEY = "jsocial.settings";
const LIBRARY_KEY = "jsocial.library";

let settings = { ...DEFAULT_SOCIAL_SETTINGS };
let library = SEED_MEDIA_LIBRARY.map((item) => ({ ...item, bookmarks: [...item.bookmarks] }));

async function loadState() {
  const [savedSettings, savedLibrary] = await Promise.all([
    kv.get(SETTINGS_KEY, null),
    kv.get(LIBRARY_KEY, null),
  ]);
  if (savedSettings) settings = { ...DEFAULT_SOCIAL_SETTINGS, ...savedSettings };
  if (Array.isArray(savedLibrary) && savedLibrary.length > 0) {
    library = savedLibrary;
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
        const item = normalizeMediaInput(payload.url, payload.title || "");
        if (!item) return { ok: false, error: { message: "Invalid media URL" } };
        const existing = library.find((x) => x.src === item.src || x.sourceUrl === item.sourceUrl);
        if (existing) {
          existing.savedAt = Date.now();
          await persistLibrary();
          return { ok: true, data: { item: existing, items: library } };
        }
        library.unshift(item);
        await persistLibrary();
        return { ok: true, data: { item, items: library } };
      }

      case "social:saveCurrentTab": {
        const active = await getActiveTabInfo();
        const item = normalizeMediaInput(active.url || "https://files.vidstack.io/sprite-fight/720p.mp4", active.title);
        if (!item) return { ok: false, error: { message: "Cannot save current page URL" } };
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
