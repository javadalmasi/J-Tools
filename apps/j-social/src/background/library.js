/**
 * J Social Player — user library: favorites ("لیست دلخواه"), custom
 * playlists and watch history. All local, per browser profile, stored in
 * one storage.local record through the shared KV core.
 */
import { KEYS } from "../constants.js";

const HISTORY_CAP = 500;
const FAVORITES_CAP = 1000;

export function createLibrary({ kv, now = () => Date.now(), newId = () => Math.random().toString(36).slice(2, 10) }) {
  let cache = null;

  async function load() {
    if (cache) return cache;
    const stored = await kv.get(KEYS.library, null);
    cache = normalize(stored);
    return cache;
  }

  async function persist() {
    if (!cache) return;
    await kv.set(KEYS.library, cache);
  }

  /** Snapshot of one video for storage (compact, view-layer independent). */
  function snapshot({ src, id, title, poster, duration, author }) {
    return {
      src,
      id,
      title: String(title || "").slice(0, 240),
      poster: poster || "",
      duration: Number(duration) || 0,
      author: author?.name || "",
      at: now(),
    };
  }

  function sameItem(a, b) {
    return a && b && a.src === b.src && a.id === b.id;
  }

  return {
    async all() {
      return load();
    },

    async favorites() {
      const lib = await load();
      return lib.favorites;
    },

    async isFavorite(item) {
      const lib = await load();
      return lib.favorites.some((f) => sameItem(f, item));
    },

    async toggleFavorite(item) {
      const lib = await load();
      const idx = lib.favorites.findIndex((f) => sameItem(f, item));
      let added;
      if (idx >= 0) {
        lib.favorites.splice(idx, 1);
        added = false;
      } else {
        lib.favorites.unshift(snapshot(item));
        lib.favorites.length = Math.min(lib.favorites.length, FAVORITES_CAP);
        added = true;
      }
      await persist();
      return { added, favorites: lib.favorites };
    },

    async playlists() {
      const lib = await load();
      return lib.playlists;
    },

    async playlistCreate(name) {
      const lib = await load();
      const clean = String(name || "").trim().slice(0, 80);
      if (!clean) throw new Error("empty playlist name");
      const playlist = { id: newId(), name: clean, createdAt: now(), items: [] };
      lib.playlists.push(playlist);
      await persist();
      return playlist;
    },

    async playlistRename(id, name) {
      const lib = await load();
      const pl = lib.playlists.find((p) => p.id === id);
      if (!pl) throw new Error("playlist not found");
      const clean = String(name || "").trim().slice(0, 80);
      if (!clean) throw new Error("empty playlist name");
      pl.name = clean;
      await persist();
      return pl;
    },

    async playlistDelete(id) {
      const lib = await load();
      lib.playlists = lib.playlists.filter((p) => p.id !== id);
      await persist();
      return lib.playlists;
    },

    async playlistAdd(id, item) {
      const lib = await load();
      const pl = lib.playlists.find((p) => p.id === id);
      if (!pl) throw new Error("playlist not found");
      if (!pl.items.some((x) => sameItem(x, item))) {
        pl.items.unshift(snapshot(item));
      }
      await persist();
      return pl;
    },

    async playlistRemove(id, item) {
      const lib = await load();
      const pl = lib.playlists.find((p) => p.id === id);
      if (!pl) throw new Error("playlist not found");
      pl.items = pl.items.filter((x) => !sameItem(x, item));
      await persist();
      return pl;
    },

    async history() {
      const lib = await load();
      return lib.history;
    },

    /** Record a watch (dedupe → most-recent-first, capped). */
    async recordWatch(item, { progress = 0 } = {}) {
      const lib = await load();
      const snap = snapshot(item);
      const prev = lib.history.find((h) => sameItem(h, { src: item.src, id: item.id }));
      lib.history = lib.history.filter((h) => !sameItem(h, { src: item.src, id: item.id }));
      lib.history.unshift({ ...snap, progress: progress || prev?.progress || 0 });
      if (lib.history.length > HISTORY_CAP) lib.history.length = HISTORY_CAP;
      await persist();
      return lib.history;
    },

    async setProgress(src, id, progress) {
      const lib = await load();
      const h = lib.history.find((x) => x.src === src && x.id === id);
      if (h) {
        h.progress = Math.max(0, Math.round(Number(progress) || 0));
        await persist();
      }
    },

    async clearHistory() {
      const lib = await load();
      lib.history = [];
      await persist();
      return lib.history;
    },

    async clearAll() {
      cache = normalize(null);
      await persist();
      return cache;
    },
  };
}

/** Repair/normalize any stored library shape. */
export function normalize(stored) {
  const lib = stored && typeof stored === "object" ? stored : {};
  return {
    favorites: Array.isArray(lib.favorites) ? lib.favorites.filter((f) => f && f.src && f.id).slice(0, FAVORITES_CAP) : [],
    playlists: Array.isArray(lib.playlists)
      ? lib.playlists
          .filter((p) => p && p.id && p.name)
          .map((p) => ({ id: p.id, name: String(p.name).slice(0, 80), createdAt: Number(p.createdAt) || 0, items: Array.isArray(p.items) ? p.items.filter((i) => i && i.src && i.id) : [] }))
      : [],
    history: Array.isArray(lib.history) ? lib.history.filter((h) => h && h.src && h.id).slice(0, HISTORY_CAP) : [],
  };
}
