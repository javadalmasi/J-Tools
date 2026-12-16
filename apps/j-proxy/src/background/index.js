/**
 * J Proxy background script (Firefox MV3).
 * Registers `browser.proxy.onRequest` and manages proxy profiles, smart domain rules,
 * bypass lists, and per-tab toolbar badges.
 */
import { createKV } from "../core/storage/kv.js";
import { normalizeHostname } from "../core/utils/domain.js";
import { DEFAULT_PROXY_SETTINGS, resolveProxyForUrl } from "../modules/router.js";

const kv = createKV(browser.storage.local);
const SETTINGS_KEY = "jproxy.settings";

let settings = structuredClone(DEFAULT_PROXY_SETTINGS);

async function load() {
  const saved = await kv.get(SETTINGS_KEY, null);
  if (saved && typeof saved === "object") {
    settings = {
      ...structuredClone(DEFAULT_PROXY_SETTINGS),
      ...saved,
      profiles: Array.isArray(saved.profiles) && saved.profiles.length ? saved.profiles : structuredClone(DEFAULT_PROXY_SETTINGS.profiles),
      rules: Array.isArray(saved.rules) ? saved.rules : [],
      bypassList: Array.isArray(saved.bypassList) ? saved.bypassList : [...DEFAULT_PROXY_SETTINGS.bypassList],
    };
  }
  await updateGlobalBadge();
}

const ready = load();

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
      const decision = resolveProxyForUrl(details.url, settings);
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
      settings = { ...settings, ...(payload || {}) };
      await kv.set(SETTINGS_KEY, settings);
      await updateGlobalBadge();
      return structuredClone(settings);
    }
    case "proxy:state": {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      let host = "";
      let decision = { proxyInfo: { type: "direct" }, matchedRule: null, profile: null, reason: "no-site" };
      if (tab?.url && /^https?:\/\//i.test(tab.url)) {
        host = normalizeHostname(tab.url);
        decision = resolveProxyForUrl(tab.url, settings);
      }
      return { host, decision, settings: structuredClone(settings) };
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
