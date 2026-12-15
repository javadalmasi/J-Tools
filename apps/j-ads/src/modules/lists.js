/**
 * J ADS Blocker — filter list service.
 *
 * Bundled lists ship inside the XPI (AdGuard defaults). Additional lists are
 * fetched on user action (or the daily alarm) and cached in storage.local.
 * Trusted sources (bundled AdGuard lists, user's own rules) may run
 * scriptlets; arbitrary URL subscriptions cannot (AdGuard parity).
 */
import { parseFilterList } from "./engine/parse.js";
import { createNetworkEngine } from "./engine/matcher.js";
import { createCosmeticEngine } from "./engine/cosmetic.js";
import { BUNDLED_LISTS, FILTER_CATALOG } from "./catalog.js";

export const KEYS = {
  settings: "ja.settings",
  listPrefix: "ja.list.",
};

export const DEFAULT_SETTINGS = {
  enabled: true,
  showBadgeCount: true,
  keepLog: true,
  autoUpdate: true,
  lists: {}, // id -> {enabled, updatedAt, ruleCount, name}
  customLists: [], // {id, name, url, enabled}
  customRules: "",
  allowlist: [],
  lang: "fa",
  theme: "system",
};

/**
 * @param {ReturnType<import('../../core/storage/kv.js').createKV>} kv
 * @param {typeof fetch} fetchImpl
 * @param {() => string} getURL browser.runtime.getURL
 */
export function createFilterService(kv, fetchImpl, getURL) {
  let networkEngine = null;
  let cosmeticEngine = null;
  let building = null;
  let lastStats = null;

  async function loadSettings() {
    const stored = await kv.get(KEYS.settings, {});
    const settings = { ...DEFAULT_SETTINGS, ...stored };
    if (!stored.lists) {
      // First run: enable the AdGuard default set.
      settings.lists = {};
      for (const bundled of BUNDLED_LISTS) {
        settings.lists[bundled.id] = { enabled: !!bundled.defaultEnabled };
      }
    }
    return settings;
  }

  async function saveSettings(patch) {
    const current = await loadSettings();
    const next = { ...current, ...patch };
    await kv.set(KEYS.settings, next);
    return next;
  }

  /** Text of a list: an updated stored copy wins over the bundled file. */
  async function listText(id) {
    const rec = await kv.get(KEYS.listPrefix + id, null);
    if (rec?.text) return rec.text;
    const bundled = BUNDLED_LISTS.find((b) => b.id === id);
    if (bundled) {
      const res = await fetchImpl(getURL(bundled.file), { cache: "no-store" });
      if (!res.ok) throw new Error(`فهرست داخلی «${id}» خوانده نشد.`);
      return res.text();
    }
    return "";
  }

  /** Is a list trusted (allowed to run scriptlets)? */
  function isTrusted(id, settings) {
    if (BUNDLED_LISTS.some((b) => b.id === id)) return true;
    const entry = FILTER_CATALOG.find((c) => c.id === id);
    if (entry?.trust === "full") return true;
    void settings;
    return false;
  }

  /**
   * Parse every enabled list and (re)build the engines.
   * @returns {Promise<any>} stats
   */
  function buildEngine() {
    if (building) return building;
    building = (async () => {
      try {
        const settings = await loadSettings();
        const parsed = {
          network: [],
          exceptions: [],
          cosmetic: [],
          cssInject: [],
          scriptlets: [],
          html: [],
          unsupported: 0,
        };
        const activeLists = [];
        const steps = [];
        for (const [id, meta] of Object.entries(settings.lists || {})) {
          if (meta?.enabled === false) continue;
          const t0 = Date.now();
          try {
            const text = await listText(id);
            if (!text) continue;
            const one = parseFilterList(text, { trusted: isTrusted(id, settings) });
            for (const key of ["network", "exceptions", "cosmetic", "cssInject", "scriptlets", "html"]) {
              for (const rule of one[key]) parsed[key].push(rule);
            }
            parsed.unsupported += one.unsupported;
            const count = one.network.length + one.exceptions.length + one.cosmetic.length;
            activeLists.push({ id, ruleCount: count });
            steps.push({ id, ms: Date.now() - t0, rules: count });
          } catch (err) {
            steps.push({ id, ms: Date.now() - t0, error: String(err?.message || err) });
          }
        }
        for (const custom of settings.customLists || []) {
          if (!custom?.enabled) continue;
          try {
            const rec = await kv.get(KEYS.listPrefix + custom.id, null);
            const text = rec?.text || "";
            if (!text) continue;
            const one = parseFilterList(text, { trusted: false });
            for (const key of ["network", "exceptions", "cosmetic", "cssInject", "scriptlets", "html"]) {
              for (const rule of one[key]) parsed[key].push(rule);
            }
          } catch {
            /* skip */
          }
        }
        if (settings.customRules) {
          const one = parseFilterList(settings.customRules, { trusted: true });
          for (const key of ["network", "exceptions", "cosmetic", "cssInject", "scriptlets", "html"]) {
            for (const rule of one[key]) parsed[key].push(rule);
          }
        }

        const buildStartedAt = Date.now();
        networkEngine = createNetworkEngine(parsed, { allowlist: settings.allowlist || [] });
        cosmeticEngine = createCosmeticEngine(parsed);
        lastStats = {
          at: new Date().toISOString(),
          buildMs: Date.now() - buildStartedAt,
          steps,
          lists: activeLists,
          network: networkEngine.stats(),
          cosmetic: cosmeticEngine.stats(),
          unsupported: parsed.unsupported,
        };
        return lastStats;
      } finally {
        building = null;
      }
    })();
    return building;
  }

  /**
   * Fetch a subscription and cache it (user action or alarm).
   * @param {{id: string, name: string, url: string}} sub
   */
  async function updateSubscription(sub) {
    if (!/^https:\/\//i.test(sub.url)) throw new Error("Subscription URL must start with https://.");
    const res = await fetchImpl(sub.url, { cache: "no-store", signal: AbortSignal.timeout(60000) });
    if (!res.ok) throw new Error(`Failed to fetch filter list (HTTP ${res.status}).`);
    const text = await res.text();
    if (!/[#$!|]/.test(text.slice(0, 4000)) || text.length < 100) {
      throw new Error("Downloaded content does not look like a filter list.");
    }
    const parsed = parseFilterList(text, { trusted: false });
    const ruleCount = parsed.network.length + parsed.exceptions.length + parsed.cosmetic.length;
    const fetchedAt = new Date().toISOString();
    await kv.set(KEYS.listPrefix + sub.id, {
      text,
      fetchedAt,
      ruleCount,
    });
    const current = await loadSettings();
    const lists = { ...(current.lists || {}) };
    if (lists[sub.id]) {
      lists[sub.id] = { ...lists[sub.id], ruleCount, updatedAt: fetchedAt };
      await saveSettings({ lists });
    }
    return { id: sub.id, fetchedAt, ruleCount };
  }

  /** Update all enabled remote subscriptions (daily alarm or manual refresh). */
  async function updateAllRemote() {
    const settings = await loadSettings();
    const results = [];
    const jobs = [];
    for (const entry of FILTER_CATALOG) {
      const meta = settings.lists?.[entry.id];
      if (!meta?.enabled || !entry.url) continue;
      jobs.push({ id: entry.id, name: entry.name, url: entry.url });
    }
    for (const custom of settings.customLists || []) {
      if (custom?.enabled && custom.url) jobs.push(custom);
    }
    for (const job of jobs) {
      try {
        const result = await updateSubscription(job);
        results.push({ ...result, ok: true });
      } catch (err) {
        results.push({ id: job.id, ok: false, error: err.message });
      }
    }
    if (results.some((r) => r.ok)) await buildEngine();
    return results;
  }

  function getNetworkEngine() {
    return networkEngine;
  }

  function getCosmeticEngine() {
    return cosmeticEngine;
  }

  function stats() {
    return lastStats;
  }

  return {
    loadSettings,
    saveSettings,
    listText,
    buildEngine,
    updateSubscription,
    updateAllRemote,
    getNetworkEngine,
    getCosmeticEngine,
    stats,
  };
}
