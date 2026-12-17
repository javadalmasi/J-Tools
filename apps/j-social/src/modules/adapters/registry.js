/**
 * J Social Source Adapter Registry:
 * Single extensible registry allowing dynamic source enable/disable, priority ordering,
 * URL matching, and adding future adapters without changing core search/playback logic.
 */
import { youtubeAdapter } from "./youtube.js";
import { vimeoAdapter } from "./vimeo.js";
import { aparatAdapter } from "./aparat.js";
import { namashaAdapter } from "./namasha.js";
import { ifiloAdapter } from "./ifilo.js";
import { tamashaAdapter } from "./tamasha.js";
import { jabehAdapter } from "./jabeh.js";
import { cafevdoAdapter } from "./cafevdo.js";
import { varzesh3Adapter } from "./varzesh3.js";
import { directAdapter } from "./direct.js";

export const DEFAULT_ADAPTERS = [
  youtubeAdapter,
  aparatAdapter,
  vimeoAdapter,
  ifiloAdapter,
  namashaAdapter,
  tamashaAdapter,
  jabehAdapter,
  cafevdoAdapter,
  varzesh3Adapter,
  directAdapter,
];

export const DEFAULT_SOURCE_CONFIGS = [
  { id: "youtube", name: "YouTube", enabled: true, priority: 1, searchSupported: true },
  { id: "aparat", name: "Aparat", enabled: true, priority: 2, searchSupported: true },
  { id: "vimeo", name: "Vimeo", enabled: true, priority: 3, searchSupported: true },
  { id: "ifilo", name: "iFilo", enabled: true, priority: 4, searchSupported: true },
  { id: "namasha", name: "Namasha", enabled: true, priority: 5, searchSupported: true },
  { id: "tamasha", name: "Tamasha", enabled: true, priority: 6, searchSupported: true },
  { id: "jabeh", name: "Jabeh", enabled: true, priority: 7, searchSupported: true },
  { id: "cafevideo", name: "CafeVDO (Zarebin)", enabled: true, priority: 8, searchSupported: true },
  { id: "varzesh3video", name: "Varzesh3 Video", enabled: true, priority: 9, searchSupported: true },
  { id: "direct", name: "Direct MP4 / HLS / DASH", enabled: true, priority: 10, searchSupported: false },
];

export class SourceRegistry {
  constructor(adapters = DEFAULT_ADAPTERS) {
    this.adapters = new Map();
    for (const ad of adapters) this.register(ad);
  }

  register(adapter) {
    if (!adapter || !adapter.id) throw new Error("Adapter must define an id");
    this.adapters.set(adapter.id, adapter);
    return this;
  }

  get(id) {
    if (!id) return null;
    if (this.adapters.has(id)) return this.adapters.get(id);
    for (const ad of this.adapters.values()) {
      if (Array.isArray(ad.aliases) && ad.aliases.includes(id)) return ad;
    }
    return null;
  }

  list(sourceConfigs = null) {
    const all = Array.from(this.adapters.values());
    if (!Array.isArray(sourceConfigs) || sourceConfigs.length === 0) return all;
    const rank = new Map(sourceConfigs.map((c, idx) => [c.id, { enabled: c.enabled !== false, priority: Number(c.priority ?? idx + 1) }]));
    return [...all].sort((a, b) => {
      const ra = rank.get(a.id)?.priority ?? 999;
      const rb = rank.get(b.id)?.priority ?? 999;
      return ra - rb;
    });
  }

  getEnabled(sourceConfigs = null, { searchableOnly = false } = {}) {
    const rank = Array.isArray(sourceConfigs)
      ? new Map(sourceConfigs.map((c) => [c.id, c.enabled !== false]))
      : null;

    return this.list(sourceConfigs).filter((ad) => {
      if (rank && rank.has(ad.id) && rank.get(ad.id) === false) return false;
      if (searchableOnly && !ad.searchSupported) return false;
      return true;
    });
  }

  matchUrl(rawUrl) {
    for (const ad of this.adapters.values()) {
      if (ad.id === "direct") continue;
      if (ad.matchUrl?.(rawUrl)) return ad;
    }
    if (directAdapter.matchUrl(rawUrl)) return directAdapter;
    return null;
  }
}

export const defaultRegistry = new SourceRegistry(DEFAULT_ADAPTERS);
