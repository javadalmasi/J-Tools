/**
 * J Social Per-User Isolated Store:
 *  - Separates user profiles (`activeUserId`, `users[userId]`) cleanly so Favorites,
 *    Multi-Playlists, Watch History, Watch Later, Bookmarks, and Notes NEVER mix across users.
 *  - Normalized media dictionary (`mediaItems`) keyed by canonical `mediaKey` (`${sourceId}:${videoId}`)
 *    so one video can belong to N playlists, favorites, and watch history without duplication.
 *  - Watch History strictly records ONLY after playback genuinely starts (`playbackStarted === true`),
 *    with automatic completion status (`>= 90%` or `ended`) and resume position tracking.
 */

export const DEFAULT_USER_ID = "user-default";

export function makeMediaKey(item) {
  if (!item) return "";
  const sourceId = item.sourceId || item.platform || "direct";
  const vid = item.videoId ? String(item.videoId).trim() : "";
  if (vid) return `${sourceId}:${vid}`;
  const raw = String(item.sourceUrl || item.src || item.id || "").trim();
  if (!raw) return "";
  // Deterministic compact hash for direct URLs without videoId
  let h = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${sourceId}:u${(h >>> 0).toString(36)}`;
}

export function createEmptyUserBucket(id = DEFAULT_USER_ID, name = "Default Profile") {
  return {
    id,
    name,
    createdAt: Date.now(),
    favorites: [], // array of mediaKeys (newest first)
    watchLater: [], // array of mediaKeys
    playlists: [
      {
        id: "pl-study",
        name: "Saved Clips",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        items: [], // ordered array of mediaKeys
      },
    ],
    history: [], // array of { mediaKey, lastPositionSec, durationSec, completed, watchedAt } (newest first)
    bookmarks: {}, // mediaKey -> [{ id, time, label }]
    notes: {}, // mediaKey -> string
  };
}

export function normalizeMediaRecord(item = {}) {
  const key = makeMediaKey(item);
  if (!key) return null;
  return {
    key,
    id: item.id || key,
    sourceId: item.sourceId || item.platform || "direct",
    platform: item.platform || item.sourceId || "direct",
    videoId: item.videoId || "",
    title: String(item.title || "Untitled Video"),
    creator: String(item.creator || ""),
    sourceUrl: String(item.sourceUrl || item.src || ""),
    src: String(item.src || item.sourceUrl || ""),
    embedUrl: String(item.embedUrl || ""),
    poster: String(item.poster || ""),
    posterFallback: String(item.posterFallback || ""),
    durationSec: Math.max(0, Number(item.durationSec) || 0),
    savedAt: Number(item.savedAt) || Date.now(),
  };
}

export function createUserStoreState(seedLibrary = []) {
  const state = {
    version: 2,
    activeUserId: DEFAULT_USER_ID,
    mediaItems: {},
    users: {
      [DEFAULT_USER_ID]: createEmptyUserBucket(DEFAULT_USER_ID, "Default Profile"),
    },
  };

  const user = state.users[DEFAULT_USER_ID];
  for (const raw of seedLibrary) {
    const rec = normalizeMediaRecord(raw);
    if (!rec) continue;
    state.mediaItems[rec.key] = rec;
    if (raw.favorite) user.favorites.push(rec.key);
    if (raw.watchLater) user.watchLater.push(rec.key);
    if (Array.isArray(raw.bookmarks) && raw.bookmarks.length > 0) {
      user.bookmarks[rec.key] = raw.bookmarks.map((b) => ({ ...b }));
    }
    if (raw.notes) {
      user.notes[rec.key] = String(raw.notes);
    }
  }
  return state;
}

export function ensureStoreState(rawState, seedLibrary = []) {
  if (!rawState || typeof rawState !== "object" || !rawState.users) {
    return createUserStoreState(seedLibrary);
  }
  const activeUserId = rawState.activeUserId && rawState.users[rawState.activeUserId]
    ? rawState.activeUserId
    : Object.keys(rawState.users)[0] || DEFAULT_USER_ID;

  if (!rawState.users[activeUserId]) {
    rawState.users[activeUserId] = createEmptyUserBucket(activeUserId, "Default Profile");
  }
  if (!rawState.mediaItems || typeof rawState.mediaItems !== "object") {
    rawState.mediaItems = {};
  }
  return { ...rawState, version: 2, activeUserId };
}

export function getActiveUser(store) {
  const id = store.activeUserId || DEFAULT_USER_ID;
  if (!store.users[id]) {
    store.users[id] = createEmptyUserBucket(id, "Default Profile");
  }
  return store.users[id];
}

export function upsertMediaRecord(store, item) {
  const rec = normalizeMediaRecord(item);
  if (!rec) return null;
  const prev = store.mediaItems[rec.key] || {};
  store.mediaItems[rec.key] = {
    ...prev,
    ...rec,
    title: rec.title && !rec.title.startsWith("Untitled") ? rec.title : (prev.title || rec.title),
    poster: rec.poster || prev.poster || "",
    posterFallback: rec.posterFallback || prev.posterFallback || "",
    durationSec: rec.durationSec || prev.durationSec || 0,
  };
  return store.mediaItems[rec.key];
}

/* ---------- User Profiles ---------- */

export function listUserProfiles(store) {
  return Object.values(store.users || {}).map((u) => ({
    id: u.id,
    name: u.name,
    active: u.id === store.activeUserId,
    favoritesCount: (u.favorites || []).length,
    playlistsCount: (u.playlists || []).length,
    historyCount: (u.history || []).length,
  }));
}

export function createUserProfile(store, name) {
  const clean = String(name || "").trim();
  if (!clean) throw new Error("Profile name is required");
  const id = `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  store.users[id] = createEmptyUserBucket(id, clean.slice(0, 48));
  store.activeUserId = id;
  return store.users[id];
}

export function switchUserProfile(store, userId) {
  if (!store.users?.[userId]) throw new Error("User profile not found");
  store.activeUserId = userId;
  return store.users[userId];
}

export function renameUserProfile(store, userId, name) {
  const clean = String(name || "").trim();
  if (!clean) throw new Error("Profile name is required");
  if (!store.users?.[userId]) throw new Error("User profile not found");
  store.users[userId].name = clean.slice(0, 48);
  return store.users[userId];
}

/* ---------- Favorites ---------- */

export function toggleFavorite(store, itemOrKey) {
  const user = getActiveUser(store);
  let key = typeof itemOrKey === "string" ? itemOrKey : "";
  if (!key) {
    const rec = upsertMediaRecord(store, itemOrKey);
    key = rec?.key || "";
  }
  if (!key) throw new Error("Invalid media item");

  const idx = user.favorites.indexOf(key);
  let isFavorite;
  if (idx >= 0) {
    user.favorites.splice(idx, 1);
    isFavorite = false;
  } else {
    user.favorites.unshift(key);
    isFavorite = true;
  }
  return { mediaKey: key, favorite: isFavorite, favorites: [...user.favorites] };
}

export function toggleWatchLater(store, itemOrKey) {
  const user = getActiveUser(store);
  let key = typeof itemOrKey === "string" ? itemOrKey : "";
  if (!key) {
    const rec = upsertMediaRecord(store, itemOrKey);
    key = rec?.key || "";
  }
  if (!key) throw new Error("Invalid media item");

  const idx = user.watchLater.indexOf(key);
  let watchLater;
  if (idx >= 0) {
    user.watchLater.splice(idx, 1);
    watchLater = false;
  } else {
    user.watchLater.unshift(key);
    watchLater = true;
  }
  return { mediaKey: key, watchLater, watchLaterList: [...user.watchLater] };
}

/* ---------- Multi-Playlists ---------- */

export function createPlaylist(store, name) {
  const clean = String(name || "").trim();
  if (!clean) throw new Error("Playlist name is required");
  const user = getActiveUser(store);
  const pl = {
    id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: clean.slice(0, 64),
    createdAt: Date.now(),
    updatedAt: Date.now(),
    items: [],
  };
  user.playlists.push(pl);
  return pl;
}

export function renamePlaylist(store, playlistId, name) {
  const clean = String(name || "").trim();
  if (!clean) throw new Error("Playlist name is required");
  const user = getActiveUser(store);
  const pl = user.playlists.find((p) => p.id === playlistId);
  if (!pl) throw new Error("Playlist not found");
  pl.name = clean.slice(0, 64);
  pl.updatedAt = Date.now();
  return pl;
}

export function deletePlaylist(store, playlistId) {
  const user = getActiveUser(store);
  const before = user.playlists.length;
  user.playlists = user.playlists.filter((p) => p.id !== playlistId);
  return user.playlists.length < before;
}

export function addVideoToPlaylist(store, playlistId, itemOrKey) {
  const user = getActiveUser(store);
  const pl = user.playlists.find((p) => p.id === playlistId);
  if (!pl) throw new Error("Playlist not found");
  let key = typeof itemOrKey === "string" ? itemOrKey : "";
  if (!key) {
    const rec = upsertMediaRecord(store, itemOrKey);
    key = rec?.key || "";
  }
  if (!key) throw new Error("Invalid media item");
  if (!pl.items.includes(key)) {
    pl.items.push(key);
    pl.updatedAt = Date.now();
  }
  return pl;
}

export function removeVideoFromPlaylist(store, playlistId, mediaKey) {
  const user = getActiveUser(store);
  const pl = user.playlists.find((p) => p.id === playlistId);
  if (!pl) throw new Error("Playlist not found");
  pl.items = pl.items.filter((k) => k !== mediaKey);
  pl.updatedAt = Date.now();
  return pl;
}

export function reorderPlaylistItems(store, playlistId, mediaKey, toIndex) {
  const user = getActiveUser(store);
  const pl = user.playlists.find((p) => p.id === playlistId);
  if (!pl) throw new Error("Playlist not found");
  const fromIdx = pl.items.indexOf(mediaKey);
  if (fromIdx < 0) return pl;
  const boundedTo = Math.max(0, Math.min(pl.items.length - 1, Number(toIndex)));
  pl.items.splice(fromIdx, 1);
  pl.items.splice(boundedTo, 0, mediaKey);
  pl.updatedAt = Date.now();
  return pl;
}

export function getPlaylistsWithMeta(store) {
  const user = getActiveUser(store);
  return (user.playlists || []).map((pl) => ({
    ...pl,
    count: pl.items.length,
    resolvedItems: pl.items.map((k) => hydrateItemForUser(store, k)).filter(Boolean),
  }));
}

/* ---------- Watch History & Resume ---------- */

/**
 * Record watch history strictly when genuine playback has started (`playbackStarted === true`).
 * Returns { recorded, entry } without altering history on mere URL load/preview.
 */
export function recordPlaybackProgress(
  store,
  { item, positionSec = 0, durationSec = 0, playbackStarted = false, ended = false, now = Date.now() },
) {
  if (!playbackStarted) {
    return { recorded: false, entry: null };
  }
  const user = getActiveUser(store);
  const rec = upsertMediaRecord(store, item);
  if (!rec) return { recorded: false, entry: null };

  const dur = Math.max(0, Number(durationSec) || Number(rec.durationSec) || 0);
  if (dur > 0 && !rec.durationSec) rec.durationSec = dur;
  const pos = Math.max(0, Math.floor(Number(positionSec) || 0));
  const completed = Boolean(ended || (dur > 0 && pos / dur >= 0.9));

  const idx = user.history.findIndex((h) => h.mediaKey === rec.key);
  const entry = {
    mediaKey: rec.key,
    lastPositionSec: completed && dur > 0 ? 0 : pos,
    progressSec: pos,
    durationSec: dur,
    completed,
    watchedAt: now,
  };

  if (idx >= 0) user.history.splice(idx, 1);
  user.history.unshift(entry);
  if (user.history.length > 200) user.history.length = 200;

  return { recorded: true, entry };
}

export function deleteHistoryItem(store, mediaKey) {
  const user = getActiveUser(store);
  const before = user.history.length;
  user.history = user.history.filter((h) => h.mediaKey !== mediaKey);
  return user.history.length < before;
}

export function clearHistory(store) {
  const user = getActiveUser(store);
  user.history = [];
}

export function getResumePosition(store, itemOrKey) {
  const user = getActiveUser(store);
  const key = typeof itemOrKey === "string" ? itemOrKey : makeMediaKey(itemOrKey);
  if (!key) return 0;
  const entry = user.history.find((h) => h.mediaKey === key);
  if (!entry || entry.completed) return 0;
  return Number(entry.lastPositionSec) || 0;
}

export function getHistoryItems(store) {
  const user = getActiveUser(store);
  return [...(user.history || [])]
    .sort((a, b) => (b.watchedAt || 0) - (a.watchedAt || 0))
    .map((h) => {
      const hydrated = hydrateItemForUser(store, h.mediaKey);
      if (!hydrated) return null;
      return {
        ...hydrated,
        lastPositionSec: h.lastPositionSec || 0,
        progressSec: h.progressSec || 0,
        completed: Boolean(h.completed),
        watchedAt: h.watchedAt || 0,
      };
    })
    .filter(Boolean);
}

/* ---------- Hydration for UI ---------- */

export function hydrateItemForUser(store, mediaKey) {
  const rec = store.mediaItems?.[mediaKey];
  if (!rec) return null;
  const user = getActiveUser(store);
  const playlists = (user.playlists || []).filter((p) => p.items.includes(mediaKey)).map((p) => p.id);
  const hist = (user.history || []).find((h) => h.mediaKey === mediaKey);
  return {
    ...rec,
    favorite: (user.favorites || []).includes(mediaKey),
    watchLater: (user.watchLater || []).includes(mediaKey),
    playlistIds: playlists,
    bookmarks: user.bookmarks?.[mediaKey] || [],
    notes: user.notes?.[mediaKey] || "",
    lastPositionSec: hist && !hist.completed ? hist.lastPositionSec || 0 : 0,
    completed: Boolean(hist?.completed),
    watchedAt: hist?.watchedAt || 0,
  };
}

export function listLibraryItemsForUser(store) {
  const user = getActiveUser(store);
  return Object.keys(store.mediaItems || {})
    .map((k) => hydrateItemForUser(store, k))
    .filter(Boolean)
    .sort((a, b) => {
      // Keep items relevant to the active user first, sorted by newest saved/watched
      const aMine = a.favorite || a.watchLater || a.playlistIds.length > 0 || a.watchedAt > 0 ? 1 : 0;
      const bMine = b.favorite || b.watchLater || b.playlistIds.length > 0 || b.watchedAt > 0 ? 1 : 0;
      if (aMine !== bMine) return bMine - aMine;
      return (b.savedAt || 0) - (a.savedAt || 0);
    });
}
