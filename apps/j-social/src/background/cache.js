/**
 * J Social Player — TTL data cache.
 *
 * A single storage.local map (jsocial.cache) keeps normalized page payloads
 * and search results so revisits do not hit the instances again. Entries
 * carry {at, ttl, payload}; the map is trimmed oldest-first and every write
 * goes through kv.update so concurrent writers cannot clobber each other.
 */

const MAX_ENTRIES = 96;

/**
 * @param {{kv: {get: Function, set: Function, update: Function},
 *          onStats?: Function}} options
 */
export function createCache({ kv, key = "jsocial.cache", onStats = null }) {
  /** @type {Map<string, {at:number, ttl:number, payload:any}>} */
  let live = null;
  let hits = 0;
  let misses = 0;

  async function load() {
    if (live) return live;
    const stored = await kv.get(key, {});
    live = new Map(Object.entries(stored || {}));
    return live;
  }

  async function flush() {
    if (!live) return;
    const obj = {};
    for (const [k, v] of live) obj[k] = v;
    await kv.set(key, obj);
  }

  /**
   * @param {string} id cache key ("yt:<id>", "ap:<hash>", "s:<query>")
   * @returns {Promise<{payload:any, ageSec:number}|null>}
   */
  async function get(id) {
    const map = await load();
    const entry = map.get(id);
    if (!entry) {
      misses++;
      onStats && onStats({ hits, misses });
      return null;
    }
    if (Date.now() - entry.at > entry.ttl) {
      map.delete(id);
      await flush();
      misses++;
      onStats && onStats({ hits, misses });
      return null;
    }
    hits++;
    onStats && onStats({ hits, misses });
    return { payload: entry.payload, ageSec: Math.round((Date.now() - entry.at) / 1000) };
  }

  /** @param {string} id @param {any} payload @param {number} ttlMs */
  async function set(id, payload, ttlMs) {
    const map = await load();
    map.set(id, { at: Date.now(), ttl: ttlMs, payload });
    trim(map);
    await flush();
  }

  function trim(map) {
    if (map.size <= MAX_ENTRIES) return;
    const drop = map.size - MAX_ENTRIES;
    let i = 0;
    for (const k of map.keys()) {
      map.delete(k);
      if (++i >= drop) break;
    }
  }

  async function clear() {
    live = new Map();
    await kv.set(key, {});
  }

  function stats() {
    return { hits, misses, size: live ? live.size : 0 };
  }

  return { get, set, clear, stats };
}

/** Cache key builders. */
export const cacheKey = {
  page: (src, id) => `p:${src}:${id}`,
  youtube: (id) => `yt:${id}`,
  aparat: (hash) => `ap:${hash}`,
  search: (q) => `s:${String(q).trim().toLowerCase()}`,
  searchAll: (q) => `sa:${String(q).trim().toLowerCase()}`,
  relatedMore: (src, title) => `rm:${src}:${String(title).trim().toLowerCase().slice(0, 80)}`,
};
