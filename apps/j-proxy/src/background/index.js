/**
 * J Proxy background script (Firefox MV3).
 * Registers `browser.proxy.onRequest` and manages proxy profiles, smart domain rules,
 * country/geo-location rules, split DNS configuration, bypass lists, and toolbar badges.
 */
import { createKV } from "../core/storage/kv.js";
import { normalizeHostname } from "../core/utils/domain.js";
import {
  DEFAULT_DNS_SETTINGS,
  DEFAULT_PROXY_SETTINGS,
  inferCountryFromHost,
  resolveActiveDnsConfig,
  resolveProxyForUrl,
} from "../modules/router.js";

const kv = createKV(browser.storage.local);
const SETTINGS_KEY = "jproxy.settings";

let settings = structuredClone(DEFAULT_PROXY_SETTINGS);
const geoCache = new Map();

async function load() {
  const saved = await kv.get(SETTINGS_KEY, null);
  if (saved && typeof saved === "object") {
    settings = {
      ...structuredClone(DEFAULT_PROXY_SETTINGS),
      ...saved,
      dnsSettings: {
        ...DEFAULT_DNS_SETTINGS,
        ...(saved.dnsSettings || {}),
      },
      profiles: Array.isArray(saved.profiles) && saved.profiles.length ? saved.profiles : structuredClone(DEFAULT_PROXY_SETTINGS.profiles),
      rules: Array.isArray(saved.rules) ? saved.rules : [],
      countryRules: Array.isArray(saved.countryRules) ? saved.countryRules : structuredClone(DEFAULT_PROXY_SETTINGS.countryRules),
      bypassList: Array.isArray(saved.bypassList) ? saved.bypassList : [...DEFAULT_PROXY_SETTINGS.bypassList],
    };
  }
  await updateGlobalBadge();
}

const ready = load();

async function lookupCountryCode(host) {
  const clean = normalizeHostname(host);
  if (!clean) return "";
  if (geoCache.has(clean)) return geoCache.get(clean);

  const inferred = inferCountryFromHost(clean);
  if (inferred) {
    geoCache.set(clean, inferred);
    return inferred;
  }

  // Optional DNS + ipwho.is enrichment when running inside Firefox with host permissions
  try {
    if (browser.dns?.resolve) {
      const rec = await browser.dns.resolve(clean, []);
      const ip = rec?.addresses?.[0];
      if (ip) {
        const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=country_code`);
        if (res.ok) {
          const json = await res.json();
          const cc = String(json?.country_code || "").toUpperCase();
          if (cc) {
            geoCache.set(clean, cc);
            return cc;
          }
        }
      }
    }
  } catch {
    // Offline fallback cleanly ignores remote geo lookup
  }

  geoCache.set(clean, "");
  return "";
}

async function updateGlobalBadge() {
  try {
    const text = settings.mode === "global" ? "ALL" : settings.mode === "smart" ? "SM" : "";
    const color = settings.mode === "global" ? "#0060df" : "#592acb";
    await browser.action.setBadgeText({ text });
    if (text) await browser.action.setBadgeBackgroundColor({ color });
  } catch {
    // Ignore badge errors
  }
}

if (browser.proxy?.onRequest) {
  browser.proxy.onRequest.addListener(
    (details) => {
      const host = normalizeHostname(details.url || "");
      const cachedCountry = host ? geoCache.get(host) || inferCountryFromHost(host) : "";
      const decision = resolveProxyForUrl(details.url, settings, { countryCode: cachedCountry });
      return decision.proxyInfo;
    },
    { urls: ["<all_urls>"] },
  );
}

async function handle(type, payload = {}) {
  await ready;
  switch (type) {
    case "settings:get":
      return structuredClone(settings);
    case "settings:set": {
      settings = {
        ...settings,
        ...(payload || {}),
        dnsSettings: payload?.dnsSettings
          ? { ...DEFAULT_DNS_SETTINGS, ...settings.dnsSettings, ...payload.dnsSettings }
          : settings.dnsSettings,
      };
      await kv.set(SETTINGS_KEY, settings);
      await updateGlobalBadge();
      return structuredClone(settings);
    }
    case "proxy:saveDns": {
      settings = {
        ...settings,
        dnsSettings: { ...DEFAULT_DNS_SETTINGS, ...settings.dnsSettings, ...(payload || {}) },
      };
      await kv.set(SETTINGS_KEY, settings);
      return structuredClone(settings);
    }
    case "proxy:state": {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      let host = "";
      let countryCode = "";
      let decision = {
        proxyInfo: { type: "direct" },
        matchedRule: null,
        matchedCountryRule: null,
        countryCode: "",
        profile: null,
        dnsConfig: resolveActiveDnsConfig(false, settings),
        reason: "no-site",
      };
      if (tab?.url && /^https?:\/\//i.test(tab.url)) {
        host = normalizeHostname(tab.url);
        countryCode = await lookupCountryCode(host);
        decision = resolveProxyForUrl(tab.url, settings, { countryCode });
      }
      return { host, countryCode, decision, settings: structuredClone(settings) };
    }
    case "proxy:toggleSite": {
      const host = normalizeHostname(payload.host || "");
      if (!host) throw new Error("Invalid domain.");
      const rules = [...settings.rules];
      const idx = rules.findIndex((r) => r.host === host);
      if (idx >= 0) {
        rules.splice(idx, 1);
      } else {
        rules.unshift({
          id: `jp-${Date.now()}`,
          host,
          mode: "subdomains",
          profileId: settings.activeProfileId || settings.profiles[0]?.id,
          enabled: true,
        });
        if (settings.mode === "direct") settings.mode = "smart";
      }
      settings = { ...settings, rules };
      await kv.set(SETTINGS_KEY, settings);
      await updateGlobalBadge();
      return structuredClone(settings);
    }
    case "proxy:saveProfile": {
      const profiles = [...settings.profiles];
      if (payload._delete) {
        settings.profiles = profiles.filter((p) => p.id !== payload.id);
        if (!settings.profiles.length) settings.profiles = structuredClone(DEFAULT_PROXY_SETTINGS.profiles);
        if (settings.activeProfileId === payload.id) settings.activeProfileId = settings.profiles[0].id;
      } else {
        const clean = {
          id: payload.id || `prof-${Date.now()}`,
          name: String(payload.name || "Proxy").trim(),
          type: payload.type || "socks",
          host: String(payload.host || "127.0.0.1").trim(),
          port: Math.max(1, Math.min(65535, Number(payload.port) || 1080)),
          proxyDNS: payload.proxyDNS !== false,
          username: String(payload.username || ""),
          password: String(payload.password || ""),
        };
        const idx = profiles.findIndex((p) => p.id === clean.id);
        if (idx >= 0) profiles[idx] = clean;
        else profiles.push(clean);
        settings.profiles = profiles;
      }
      await kv.set(SETTINGS_KEY, settings);
      return structuredClone(settings);
    }
    case "proxy:setRule": {
      const host = normalizeHostname(payload.host || "");
      if (!host) throw new Error("Invalid domain.");
      const rules = [...settings.rules];
      const idx = rules.findIndex((r) => r.host === host);
      const next = {
        id: idx >= 0 ? rules[idx].id : `jp-${Date.now()}`,
        host,
        mode: payload.mode === "exact" ? "exact" : "subdomains",
        profileId: payload.profileId || settings.activeProfileId,
        enabled: payload.enabled !== false,
      };
      if (idx >= 0) rules[idx] = next;
      else rules.unshift(next);
      settings = { ...settings, rules };
      await kv.set(SETTINGS_KEY, settings);
      return structuredClone(settings);
    }
    case "proxy:toggleRule": {
      const host = normalizeHostname(payload.host || "");
      settings.rules = settings.rules.map((r) => (r.host === host ? { ...r, enabled: r.enabled === false } : r));
      await kv.set(SETTINGS_KEY, settings);
      return structuredClone(settings);
    }
    case "proxy:removeRule": {
      const host = normalizeHostname(payload.host || "");
      settings.rules = settings.rules.filter((r) => r.host !== host);
      await kv.set(SETTINGS_KEY, settings);
      return structuredClone(settings);
    }
    case "proxy:setCountryRule": {
      const cc = String(payload.countryCode || "").trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
      if (cc.length !== 2) throw new Error("Invalid 2-letter country code.");
      const list = [...(settings.countryRules || [])];
      const idx = list.findIndex((r) => r.countryCode === cc);
      const next = {
        id: idx >= 0 ? list[idx].id : `geo-${cc.toLowerCase()}-${Date.now()}`,
        countryCode: cc,
        profileId: payload.profileId || "direct",
        enabled: payload.enabled !== false,
      };
      if (idx >= 0) list[idx] = next;
      else list.unshift(next);
      settings = { ...settings, countryRules: list };
      await kv.set(SETTINGS_KEY, settings);
      return structuredClone(settings);
    }
    case "proxy:toggleCountryRule": {
      const cc = String(payload.countryCode || "").trim().toUpperCase();
      settings.countryRules = (settings.countryRules || []).map((r) =>
        r.countryCode === cc ? { ...r, enabled: r.enabled === false } : r,
      );
      await kv.set(SETTINGS_KEY, settings);
      return structuredClone(settings);
    }
    case "proxy:removeCountryRule": {
      const cc = String(payload.countryCode || "").trim().toUpperCase();
      settings.countryRules = (settings.countryRules || []).filter((r) => r.countryCode !== cc);
      await kv.set(SETTINGS_KEY, settings);
      return structuredClone(settings);
    }
    default:
      throw new Error(`Unknown message type: ${type}`);
  }
}

browser.runtime.onMessage.addListener((message) => {
  if (!message || typeof message.type !== "string") return undefined;
  return handle(message.type, message.payload)
    .then((data) => ({ ok: true, data }))
    .catch((err) => ({ ok: false, error: { message: err?.message || String(err) } }));
});
