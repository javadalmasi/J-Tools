/**
 * J Social MV3 Background Controller:
 * Unified orchestration layer connecting:
 *  - Multi-source Adapter Registry (YouTube/Invidious, Vimeo, Aparat, Namasha, iFilo, Tamasha, Jabeh, CafeVDO, Varzesh3, Direct)
 *  - Resilience Engine (RetryPolicy, HealthMonitor, RateLimiter, CacheStore, secret redaction)
 *  - Private Playback isolation (`credentials: omit`, stripped personal headers)
 *  - Unified Multi-Source Search & Cross-Platform Recommendations
 *  - Per-User Isolated Store (Profiles, Favorites, Multi-Playlists, Watch History & Resume, Bookmarks, Notes)
 *  - Focus Mode CSS & Smart Link Interception broadcasting
 */
import { createKV } from "../core/storage/kv.js";
import {
  DEFAULT_SOCIAL_SETTINGS,
  SEED_MEDIA_LIBRARY,
  CROSS_PLATFORM_CATALOG,
  detectPlatform,
  normalizeMediaInput,
  buildFocusCSS,
} from "../modules/social.js";
import {
  CacheStore,
  HealthMonitor,
  RateLimiter,
  createResilienceContext,
} from "../modules/resilience.js";
import {
  DEFAULT_INVIDIOUS_INSTANCES,
  addInvidiousInstance,
  removeInvidiousInstance,
  setDefaultInvidiousInstance,
  reorderInvidiousInstance,
  probeInvidiousInstance,
  normalizeInvidiousInstances,
} from "../modules/invidious.js";
import { defaultRegistry } from "../modules/adapters/registry.js";
import { runUnifiedSearch, classifySearchInput } from "../modules/search.js";
import { buildCrossPlatformRecommendations } from "../modules/recommend.js";
import {
  ensureStoreState,
  listUserProfiles,
  createUserProfile,
  switchUserProfile,
  renameUserProfile,
  toggleFavorite,
  toggleWatchLater,
  createPlaylist,
  renamePlaylist,
  deletePlaylist,
  addVideoToPlaylist,
  removeVideoFromPlaylist,
  reorderPlaylistItems,
  getPlaylistsWithMeta,
  recordPlaybackProgress,
  deleteHistoryItem,
  clearHistory,
  getHistoryItems,
  getResumePosition,
  listLibraryItemsForUser,
  hydrateItemForUser,
  upsertMediaRecord,
  getActiveUser,
  makeMediaKey,
} from "../modules/userStore.js";

const kv = createKV(browser.storage.local);
const SETTINGS_KEY = "jsocial.settings";
const USER_STORE_KEY = "jsocial.userStore.v2";
const LEGACY_LIBRARY_KEY = "jsocial.library";

const healthMonitor = new HealthMonitor({ cooldownMs: 60_000, maxFailureCount: 2 });
const rateLimiter = new RateLimiter({ minIntervalMs: 200, maxConcurrent: 4 });
const cacheStore = new CacheStore(200);

let settings = { ...DEFAULT_SOCIAL_SETTINGS };
let userStore = ensureStoreState(null, SEED_MEDIA_LIBRARY);

function buildAdapterContext(extra = {}) {
  const res = createResilienceContext(settings);
  return {
    ...res,
    privacySettings: { privatePlayback: settings.privatePlayback !== false },
    invidiousInstances: normalizeInvidiousInstances(settings.invidiousInstances || DEFAULT_INVIDIOUS_INSTANCES),
    healthMonitor,
    rateLimiter,
    cacheStore,
    ...extra,
  };
}

async function loadState() {
  const [savedSettings, savedUserStore, legacyLibrary] = await Promise.all([
    kv.get(SETTINGS_KEY, null),
    kv.get(USER_STORE_KEY, null),
    kv.get(LEGACY_LIBRARY_KEY, null),
  ]);

  if (savedSettings && typeof savedSettings === "object") {
    settings = {
      ...DEFAULT_SOCIAL_SETTINGS,
      ...savedSettings,
      invidiousInstances: normalizeInvidiousInstances(savedSettings.invidiousInstances || DEFAULT_INVIDIOUS_INSTANCES),
    };
  }

  if (savedUserStore && savedUserStore.users) {
    userStore = ensureStoreState(savedUserStore, SEED_MEDIA_LIBRARY);
  } else {
    const seed = Array.isArray(legacyLibrary) && legacyLibrary.length > 0 ? legacyLibrary : SEED_MEDIA_LIBRARY;
    userStore = ensureStoreState(null, seed);
    for (const s of SEED_MEDIA_LIBRARY) upsertMediaRecord(userStore, s);
    await kv.set(USER_STORE_KEY, userStore);
  }
}

const ready = loadState();

async function persistSettings() {
  await kv.set(SETTINGS_KEY, settings);
}

async function persistUserStore() {
  await kv.set(USER_STORE_KEY, userStore);
}

async function resolveVideoUrl(rawUrl, ctxOverride = {}) {
  const cleanUrl = String(rawUrl || "").trim();
  const base = normalizeMediaInput(cleanUrl);
  if (!base) throw new Error("Invalid media URL");

  const cacheKey = `resolve:${base.platform}:${base.videoId || base.sourceUrl}`;
  const cached = !ctxOverride.forceRefresh ? cacheStore.get(cacheKey) : null;
  if (cached) return { ...cached, cached: true };

  const adapter = defaultRegistry.matchUrl(cleanUrl) || defaultRegistry.get(base.platform) || defaultRegistry.get("direct");
  const ctx = buildAdapterContext(ctxOverride);

  try {
    const plan = await adapter.resolveStreams(cleanUrl, ctx);
    const merged = {
      ...base,
      ...plan,
      title: plan.title && !/^Direct Media|Untitled/i.test(plan.title) ? plan.title : base.title,
      creator: plan.creator || base.creator,
      poster: plan.poster || base.poster,
      posterFallback: base.posterFallback,
      durationSec: Number(plan.durationSec || base.durationSec || 0),
    };
    cacheStore.set(cacheKey, merged, 180_000);
    return merged;
  } catch (err) {
    return {
      ...base,
      mode: "embed-fallback",
      sources: [],
      subtitles: [],
      fallbackReason: err?.message || "Extraction failed; clean fallback ready.",
    };
  }
}

async function broadcastToTabs() {
  try {
    const tabs = await browser.tabs.query({});
    for (const tab of tabs) {
      if (!tab.id || !tab.url || !tab.url.startsWith("http")) continue;
      const platform = detectPlatform(tab.url);
      const css = platform === "direct" ? "" : buildFocusCSS(platform, settings);
      browser.tabs
        .sendMessage(tab.id, {
          type: "social:applyCss",
          payload: {
            css,
            intercept: {
              interceptEnabled: settings.interceptEnabled !== false,
              interceptDomains: settings.interceptDomains || {},
            },
          },
        })
        .catch(() => {});
    }
  } catch {
    // Ignore tabs query restrictions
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

function buildUserStudioPayload() {
  const items = listLibraryItemsForUser(userStore);
  const playlists = getPlaylistsWithMeta(userStore);
  const history = getHistoryItems(userStore);
  const profiles = listUserProfiles(userStore);
  return {
    items,
    playlists,
    history,
    profiles,
    activeUserId: userStore.activeUserId,
    settings: { ...settings },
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
        settings = {
          ...settings,
          ...payload,
          ...(payload?.invidiousInstances
            ? { invidiousInstances: normalizeInvidiousInstances(payload.invidiousInstances) }
            : {}),
        };
        await persistSettings();
        await broadcastToTabs();
        return { ok: true, data: { ...settings } };

      case "social:cssForUrl": {
        const platform = detectPlatform(payload.url || "");
        return {
          ok: true,
          data: {
            platform,
            css: buildFocusCSS(platform, settings),
            intercept: {
              interceptEnabled: settings.interceptEnabled !== false,
              interceptDomains: settings.interceptDomains || {},
            },
          },
        };
      }

      case "social:state": {
        const active = await getActiveTabInfo();
        const user = getActiveUser(userStore);
        return {
          ok: true,
          data: {
            settings: { ...settings },
            active,
            activeUser: { id: user.id, name: user.name },
            libraryCount: Object.keys(userStore.mediaItems || {}).length,
            watchLaterCount: (user.watchLater || []).length,
            favoritesCount: (user.favorites || []).length,
            historyCount: (user.history || []).length,
          },
        };
      }

      case "social:library":
        return { ok: true, data: buildUserStudioPayload() };

      case "social:search": {
        const classified = classifySearchInput(payload.query || "", defaultRegistry);
        if (classified.kind === "url") {
          const resolved = await resolveVideoUrl(classified.url, { forceRefresh: Boolean(payload.forceRefresh) });
          return {
            ok: true,
            data: {
              kind: "url",
              query: payload.query || "",
              resolved,
              items: [resolved],
              sourceErrors: [],
            },
          };
        }
        const result = await runUnifiedSearch({
          query: payload.query || "",
          sourceFilter: payload.sourceFilter || "all",
          sortBy: payload.sortBy || "relevance",
          sourceConfigs: settings.sourceConfigs,
          ctx: buildAdapterContext(),
          limitPerSource: payload.limitPerSource || 6,
        });
        return { ok: true, data: { kind: "query", ...result } };
      }

      case "social:resolve": {
        const resolved = await resolveVideoUrl(payload.url || "", { forceRefresh: Boolean(payload.forceRefresh) });
        const resumeSec = getResumePosition(userStore, resolved);
        return { ok: true, data: { ...resolved, resumeSec } };
      }

      case "social:addUrl": {
        const base = normalizeMediaInput(payload.url, payload.title || "", payload.extra || {});
        if (!base) return { ok: false, error: { message: "Invalid media URL" } };
        let resolved = base;
        try {
          resolved = await resolveVideoUrl(base.sourceUrl || payload.url);
        } catch {
          // Keep normalized base cleanly
        }
        const merged = upsertMediaRecord(userStore, {
          ...base,
          ...resolved,
          title: payload.title || resolved.title || base.title,
        });
        if (payload.watchLater !== false) {
          const user = getActiveUser(userStore);
          if (!user.watchLater.includes(merged.key)) user.watchLater.unshift(merged.key);
        }
        await persistUserStore();
        return {
          ok: true,
          data: {
            item: hydrateItemForUser(userStore, merged.key),
            resolved,
            ...buildUserStudioPayload(),
          },
        };
      }

      case "social:fetchMeta": {
        const resolved = await resolveVideoUrl(payload.url || "");
        return { ok: true, data: resolved };
      }

      case "social:suggestions": {
        const items = listLibraryItemsForUser(userStore);
        const active =
          items.find((i) => i.id === payload.id || i.key === payload.id) ||
          (payload.title ? { id: payload.id, title: payload.title, creator: payload.creator || "", platform: payload.platform || "" } : items[0]);
        const result = await buildCrossPlatformRecommendations({
          activeItem: active,
          library: items,
          fallbackCatalog: CROSS_PLATFORM_CATALOG,
          sourceConfigs: settings.sourceConfigs,
          ctx: buildAdapterContext(),
          limit: Number(payload.limit || 12),
          enableRemoteSearch: settings.crossPlatformSuggestions !== false,
        });
        return { ok: true, data: { suggestions: result.items, sourceErrors: result.sourceErrors } };
      }

      case "social:saveCurrentTab": {
        const active = await getActiveTabInfo();
        const url = active.url || "https://files.vidstack.io/sprite-fight/720p.mp4";
        const resolved = await resolveVideoUrl(url);
        const rec = upsertMediaRecord(userStore, { ...resolved, title: active.title || resolved.title });
        const user = getActiveUser(userStore);
        if (!user.watchLater.includes(rec.key)) user.watchLater.unshift(rec.key);
        await persistUserStore();
        return { ok: true, data: { item: hydrateItemForUser(userStore, rec.key), ...buildUserStudioPayload() } };
      }

      case "social:toggleFavorite": {
        const res = toggleFavorite(userStore, payload.item || payload.key || payload.id);
        await persistUserStore();
        return { ok: true, data: { ...res, ...buildUserStudioPayload() } };
      }

      case "social:toggleWatchLater": {
        const res = toggleWatchLater(userStore, payload.item || payload.key || payload.id);
        await persistUserStore();
        return { ok: true, data: { ...res, ...buildUserStudioPayload() } };
      }

      case "social:updateItem": {
        const key = payload.key || payload.id;
        const rec = userStore.mediaItems?.[key] || Object.values(userStore.mediaItems || {}).find((m) => m.id === key);
        if (!rec) return { ok: false, error: { message: "Item not found" } };
        const user = getActiveUser(userStore);
        const patch = payload.patch || {};
        if (typeof patch.favorite === "boolean") {
          const hasFav = user.favorites.includes(rec.key);
          if (patch.favorite && !hasFav) user.favorites.unshift(rec.key);
          else if (!patch.favorite && hasFav) user.favorites = user.favorites.filter((k) => k !== rec.key);
        }
        if (typeof patch.watchLater === "boolean") {
          const hasWl = user.watchLater.includes(rec.key);
          if (patch.watchLater && !hasWl) user.watchLater.unshift(rec.key);
          else if (!patch.watchLater && hasWl) user.watchLater = user.watchLater.filter((k) => k !== rec.key);
        }
        if (typeof patch.notes === "string") {
          user.notes[rec.key] = patch.notes;
        }
        await persistUserStore();
        return { ok: true, data: { item: hydrateItemForUser(userStore, rec.key), ...buildUserStudioPayload() } };
      }

      case "social:removeItem": {
        const key = payload.key || payload.id;
        const rec = userStore.mediaItems?.[key] || Object.values(userStore.mediaItems || {}).find((m) => m.id === key);
        if (rec) {
          const user = getActiveUser(userStore);
          user.favorites = user.favorites.filter((k) => k !== rec.key);
          user.watchLater = user.watchLater.filter((k) => k !== rec.key);
          for (const pl of user.playlists) pl.items = pl.items.filter((k) => k !== rec.key);
          delete userStore.mediaItems[rec.key];
          await persistUserStore();
        }
        return { ok: true, data: buildUserStudioPayload() };
      }

      case "social:addBookmark": {
        const key = payload.key || payload.id;
        const rec = userStore.mediaItems?.[key] || Object.values(userStore.mediaItems || {}).find((m) => m.id === key);
        if (!rec) return { ok: false, error: { message: "Item not found" } };
        const user = getActiveUser(userStore);
        const list = user.bookmarks[rec.key] || [];
        const bm = {
          id: `bm-${Date.now()}`,
          time: Math.max(0, Math.floor(Number(payload.time) || 0)),
          label: String(payload.label || "").trim() || "Bookmark",
        };
        user.bookmarks[rec.key] = [...list, bm].sort((a, b) => a.time - b.time);
        await persistUserStore();
        return { ok: true, data: { item: hydrateItemForUser(userStore, rec.key), ...buildUserStudioPayload() } };
      }

      case "social:removeBookmark": {
        const key = payload.key || payload.id;
        const rec = userStore.mediaItems?.[key] || Object.values(userStore.mediaItems || {}).find((m) => m.id === key);
        if (!rec) return { ok: false, error: { message: "Item not found" } };
        const user = getActiveUser(userStore);
        user.bookmarks[rec.key] = (user.bookmarks[rec.key] || []).filter((b) => b.id !== payload.bookmarkId);
        await persistUserStore();
        return { ok: true, data: { item: hydrateItemForUser(userStore, rec.key), ...buildUserStudioPayload() } };
      }

      /* ---------- Multi-Playlists ---------- */
      case "social:playlists":
        return { ok: true, data: { playlists: getPlaylistsWithMeta(userStore) } };

      case "social:playlistSave": {
        let playlist;
        if (payload.playlistId) {
          playlist = renamePlaylist(userStore, payload.playlistId, payload.name);
        } else {
          playlist = createPlaylist(userStore, payload.name);
        }
        await persistUserStore();
        return { ok: true, data: { playlist, ...buildUserStudioPayload() } };
      }

      case "social:playlistDelete":
        deletePlaylist(userStore, payload.playlistId);
        await persistUserStore();
        return { ok: true, data: buildUserStudioPayload() };

      case "social:playlistAssign": {
        if (payload.remove) {
          const targetKey = payload.key || makeMediaKey(payload.item || { id: payload.id });
          removeVideoFromPlaylist(userStore, payload.playlistId, targetKey);
        } else {
          addVideoToPlaylist(userStore, payload.playlistId, payload.item || payload.key || payload.id);
        }
        await persistUserStore();
        return { ok: true, data: buildUserStudioPayload() };
      }

      case "social:playlistReorder":
        reorderPlaylistItems(userStore, payload.playlistId, payload.mediaKey, payload.toIndex);
        await persistUserStore();
        return { ok: true, data: buildUserStudioPayload() };

      /* ---------- Watch History ---------- */
      case "social:history":
        return { ok: true, data: { history: getHistoryItems(userStore) } };

      case "social:historyProgress": {
        const res = recordPlaybackProgress(userStore, payload);
        if (res.recorded) await persistUserStore();
        return { ok: true, data: { ...res, history: getHistoryItems(userStore) } };
      }

      case "social:historyDelete":
        deleteHistoryItem(userStore, payload.mediaKey);
        await persistUserStore();
        return { ok: true, data: buildUserStudioPayload() };

      case "social:historyClear":
        clearHistory(userStore);
        await persistUserStore();
        return { ok: true, data: buildUserStudioPayload() };

      /* ---------- Multi-User Profiles ---------- */
      case "social:users":
        return { ok: true, data: { profiles: listUserProfiles(userStore), activeUserId: userStore.activeUserId } };

      case "social:switchUser":
        switchUserProfile(userStore, payload.userId);
        await persistUserStore();
        return { ok: true, data: buildUserStudioPayload() };

      case "social:createUser":
        createUserProfile(userStore, payload.name);
        await persistUserStore();
        return { ok: true, data: buildUserStudioPayload() };

      case "social:renameUser":
        renameUserProfile(userStore, payload.userId || userStore.activeUserId, payload.name);
        await persistUserStore();
        return { ok: true, data: buildUserStudioPayload() };

      /* ---------- Health & Invidious ---------- */
      case "social:health": {
        const adapters = defaultRegistry.list(settings.sourceConfigs);
        const hmSnapshot = healthMonitor.snapshot(adapters.map((a) => a.id));
        const byKey = new Map(hmSnapshot.map((h) => [h.key, h]));
        const sources = adapters.map((ad) => {
          const cfg = (settings.sourceConfigs || []).find((c) => c.id === ad.id) || {};
          const rec = byKey.get(ad.id) || {};
          return {
            id: ad.id,
            name: ad.name,
            hosts: ad.hosts,
            enabled: cfg.enabled !== false,
            priority: cfg.priority ?? 99,
            status: rec.status || "healthy",
            latencyMs: rec.latencyMs || 0,
            lastError: rec.lastError || "",
            lastCheckedAt: rec.lastCheckedAt || 0,
          };
        });
        return { ok: true, data: { sources, invidious: normalizeInvidiousInstances(settings.invidiousInstances) } };
      }

      case "social:probeSource": {
        const adapter = defaultRegistry.get(payload.sourceId);
        if (!adapter) return { ok: false, error: { message: "Unknown source" } };
        const probe = await adapter.checkHealth(buildAdapterContext());
        if (probe.status === "healthy") healthMonitor.recordSuccess(adapter.id, probe.latencyMs);
        else healthMonitor.recordFailure(adapter.id, new Error(probe.detail || "Unhealthy"), probe.latencyMs);
        return { ok: true, data: probe };
      }

      case "social:invidiousSave": {
        let next = normalizeInvidiousInstances(settings.invidiousInstances);
        if (payload.action === "add") next = addInvidiousInstance(next, payload.url, payload.label, payload.isDefault);
        else if (payload.action === "remove") next = removeInvidiousInstance(next, payload.url);
        else if (payload.action === "setDefault") next = setDefaultInvidiousInstance(next, payload.url);
        else if (payload.action === "reorder") next = reorderInvidiousInstance(next, payload.url, payload.direction);
        settings = { ...settings, invidiousInstances: next };
        await persistSettings();
        return { ok: true, data: { invidiousInstances: next } };
      }

      case "social:invidiousProbe": {
        const instances = payload.url
          ? [{ url: payload.url }]
          : normalizeInvidiousInstances(settings.invidiousInstances);
        const ctx = buildAdapterContext();
        const probes = await Promise.all(instances.map((i) => probeInvidiousInstance(i.url, ctx)));
        return { ok: true, data: { probes } };
      }

      case "social:openStudio": {
        let studioUrl = browser.runtime.getURL("src/studio/index.html");
        if (payload.url) {
          const qs = new URLSearchParams({ url: payload.url });
          if (payload.title) qs.set("title", payload.title);
          studioUrl += `?${qs.toString()}`;
        }
        await browser.tabs.create({ url: studioUrl });
        return { ok: true, data: { opened: true, url: studioUrl } };
      }

      default:
        return { ok: false, error: { message: `Unknown message: ${type}` } };
    }
  } catch (err) {
    return { ok: false, error: { message: err?.message || String(err) } };
  }
});
